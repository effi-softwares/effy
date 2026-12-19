import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationSql, seedRoutingSettings } from "@effy/edge-shared/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 134 (B-09, B-12, SC-008): courier "send by hand" and returned bags against the real migrations - the states, the one
 * hand-over and read writers, the customer told once, and bags taken back only by the warehouse that packed them.
 */

const holder: { pool: Pool | null } = { pool: null };
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  const query = (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]);
  return {
    ...actual,
    query,
    pooled: { query },
    withTransaction: async (fn: (c: unknown) => unknown) => {
      const client = await holder.pool!.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
  };
});
vi.mock("@effy/edge-shared/live", () => ({ announce: vi.fn(), announceMoves: vi.fn(), announceOrder: vi.fn(), announceDispatch: vi.fn() }));

import { readCourier, markSent } from "./service";
import { list as listReturns, scan } from "../returns/service";

const RUN = process.env.CONTAINER_TESTS === "1";

const CUST = "11111111-1111-4111-8111-111111111111";
const SHOP = "33333333-3333-4333-8333-333333333333";
const OTHER_SHOP = "33333333-3333-4333-8333-000000000000";
const STAFF = "77777777-7777-4777-8777-777777777777";
const OTHER_STAFF = "77777777-7777-4777-8777-000000000000";

describe.skipIf(!RUN)("134 courier and returns - real PostgreSQL, real migrations", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    // 135: a bag back at its warehouse decides whether the order is tried again, against the delivery settings.
    await seedRoutingSettings(pool);
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public.customer, public.shop RESTART IDENTITY CASCADE`);
    await pool.query(`INSERT INTO public.customer (id, cognito_sub, email) VALUES ($1,'sub-c','a@b.c')`, [CUST]);
    await pool.query(
      `INSERT INTO public.shop (id, code, name, latitude, longitude) VALUES ($1,'S1','North', -37.8, 144.9), ($2,'S2','South', -37.9, 145.0)`,
      [SHOP, OTHER_SHOP],
    );
    await pool.query(
      `INSERT INTO public.shop_staff (id, cognito_sub, name, shop_id, status) VALUES ($1,'sub-a','Maya',$2,'active'), ($3,'sub-b','Ravi',$4,'active')`,
      [STAFF, SHOP, OTHER_STAFF, OTHER_SHOP],
    );
  });

  let seq = 0;
  /** A paid order with one package per warehouse in `status`, each with `bags` live bags. */
  async function order(opts: { type: "effy" | "courier"; shops?: string[]; status?: string; bags?: number }) {
    seq += 1;
    const o = await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, delivery_fee_amount, grand_total_amount,
         delivery_address, placed_at, delivery_type, delivery_date, delivery_choice, courier_estimate)
       VALUES ($1, $2, 'paid', 10, 0, 10, '{"recipientName":"Rosa","line1":"1 St","city":"Hobart","postalCode":"7000","country":"AU"}'::jsonb,
               now(), $3, $4, $5, $6) RETURNING id`,
      [CUST, `EFY-C${String(seq).padStart(4, "0")}`, opts.type, opts.type === "effy" ? new Date() : null,
        opts.type === "effy" ? "next" : null, opts.type === "courier" ? "usually 3-5 business days" : null],
    );
    const orderId = o.rows[0]!.id;
    const parts: { id: string; codes: string[] }[] = [];
    for (const shop of opts.shops ?? [SHOP]) {
      const f = await pool.query<{ id: string }>(
        `INSERT INTO public.shop_fulfillment (order_id, shop_id, status, item_count, subtotal_amount) VALUES ($1, $2, $3, 1, 10) RETURNING id`,
        [orderId, shop, opts.status ?? "ready_for_pickup"],
      );
      const codes: string[] = [];
      for (let b = 1; b <= (opts.bags ?? 1); b += 1) {
        const p = await pool.query<{ parcel_code: string }>(
          `INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone) VALUES ($1, public.new_package_code(), $2, 'ambient') RETURNING parcel_code`,
          [f.rows[0]!.id, b],
        );
        codes.push(p.rows[0]!.parcel_code);
      }
      parts.push({ id: f.rows[0]!.id, codes });
    }
    return { orderId, parts };
  }

  const actor = { shopId: SHOP, staffId: STAFF };
  const statusOf = async (id: string) =>
    (await pool.query<{ status: string }>(`SELECT status FROM public.shop_fulfillment WHERE id = $1`, [id])).rows[0]!.status;
  const sentNotices = async (orderId: string) =>
    Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM public.notification WHERE type = 'order_sent_by_courier' AND entity_id = $1`, [orderId])).rows[0]!.n);

  describe("courier: send by hand (B-09)", () => {
    it("lists Ready courier packages with the address, and marks one sent with a hand-over per bag", async () => {
      const { orderId, parts } = await order({ type: "courier", bags: 2 });
      const before = await readCourier(SHOP);
      expect(before.toSend).toHaveLength(1);
      expect(before.toSend[0]).toMatchObject({ bagCount: 2, recipientName: "Rosa", address: { city: "Hobart" } });

      await markSent(actor, parts[0]!.id, { trackingUrl: "https://auspost.com.au/t/1" });
      expect(await statusOf(parts[0]!.id)).toBe("sent_by_courier");
      expect(Number((await pool.query(`SELECT count(*) AS n FROM public.package_handover WHERE shop_fulfillment_id = $1 AND step = 'courier_handover'`, [parts[0]!.id])).rows[0]!.n)).toBe(2);
      const after = await readCourier(SHOP);
      expect(after.toSend).toEqual([]);
      expect(after.sent[0]).toMatchObject({ trackingUrl: "https://auspost.com.au/t/1", sentBy: "Maya" });
      expect(await sentNotices(orderId)).toBe(1);
    });

    it("refuses an Effy order, a package not yet Ready, and a link that is not https", async () => {
      const effy = await order({ type: "effy" });
      await expect(markSent(actor, effy.parts[0]!.id, {})).rejects.toMatchObject({ code: "not_courier" });
      const packing = await order({ type: "courier", status: "picking" });
      await expect(markSent(actor, packing.parts[0]!.id, {})).rejects.toMatchObject({ code: "not_ready" });
      const ready = await order({ type: "courier" });
      await expect(markSent(actor, ready.parts[0]!.id, { trackingUrl: "http://x.com/1" })).rejects.toMatchObject({ code: "tracking_url_invalid" });
    });

    it("tells the customer once, when the last of two warehouses sends - and a corrected link tells no one", async () => {
      const { orderId, parts } = await order({ type: "courier", shops: [SHOP, OTHER_SHOP] });
      await markSent(actor, parts[0]!.id, { trackingUrl: "https://auspost.com.au/t/a" });
      expect(await sentNotices(orderId)).toBe(0);
      await markSent({ shopId: OTHER_SHOP, staffId: OTHER_STAFF }, parts[1]!.id, {});
      expect(await sentNotices(orderId)).toBe(1);
      await markSent(actor, parts[0]!.id, { trackingUrl: "https://auspost.com.au/t/fixed" });
      expect(await sentNotices(orderId)).toBe(1);
      expect((await pool.query(`SELECT courier_tracking_url AS u FROM public.shop_fulfillment WHERE id = $1`, [parts[0]!.id])).rows[0]!.u)
        .toBe("https://auspost.com.au/t/fixed");
    });

    it("another warehouse's package is not found", async () => {
      const theirs = await order({ type: "courier", shops: [OTHER_SHOP] });
      await expect(markSent(actor, theirs.parts[0]!.id, {})).rejects.toMatchObject({ kind: "not_found" });
    });
  });

  describe("returned bags (B-12, SC-008)", () => {
    const read = (raw: string, n: number) => ({ clientReadId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`, raw, method: "scan" as const });
    let r = 0;

    it("takes a bag back only at its own warehouse, counts a repeat once, and returns the package when every bag is in", async () => {
      const { parts } = await order({ type: "effy", status: "returning", bags: 2 });
      const [a, b] = parts[0]!.codes as [string, string];

      const wrong = await scan({ shopId: OTHER_SHOP, staffId: OTHER_STAFF }, { reads: [read(a, ++r)] });
      expect(wrong.reads[0]!.outcome).toBe("belongs_elsewhere");

      const first = await scan(actor, { reads: [read(a, ++r)] });
      expect(first.reads[0]).toMatchObject({ outcome: "accepted", packageComplete: false });
      const repeat = await scan(actor, { reads: [read(a, ++r)] });
      expect(repeat.reads[0]!.outcome).toBe("already_counted");
      expect(await statusOf(parts[0]!.id)).toBe("returning");

      const last = await scan(actor, { reads: [read(b, ++r)] });
      expect(last.reads[0]).toMatchObject({ outcome: "accepted", packageComplete: true });
      expect(await statusOf(parts[0]!.id)).toBe("returned");
      expect(Number((await pool.query(`SELECT count(*) AS n FROM public.package_handover WHERE shop_fulfillment_id = $1 AND step = 'return'`, [parts[0]!.id])).rows[0]!.n)).toBe(2);
    });

    it("refuses a bag that is not on its way back, and a code that is no bag", async () => {
      const { parts } = await order({ type: "effy", status: "ready_for_pickup" });
      const out = await scan(actor, { reads: [read(parts[0]!.codes[0]!, ++r), read("ZZZZZZ", ++r)] });
      expect(out.reads.map((x) => x.outcome)).toEqual(["not_on_this_work", "not_found"]);
    });

    it("lists bags coming back and the packages returned recently", async () => {
      const coming = await order({ type: "effy", status: "returning", bags: 2 });
      await pool.query(
        `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, from_status, to_status) VALUES ($1, 'state_changed', 'with_driver', 'returning')`,
        [coming.parts[0]!.id],
      );
      const list = await listReturns(SHOP);
      // 135: the attempt is the order's failed drops; none recorded here (a route that was ended brings bags back too).
      expect(list.coming).toEqual([{ fulfillmentId: coming.parts[0]!.id, orderNumber: expect.any(String), attempt: 0, bagsExpected: 2, bagsIn: 0 }]);
    });
  });
});
