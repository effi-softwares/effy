import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationSql } from "@effy/edge-shared/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 134 (B-05/B-06/B-07, SC-001/SC-002): the warehouse's day against the real migrations - which packages a batch holds
 * before and after the cut-off, what the buy list adds up to, and pack sheets that page through a whole day.
 */

const holder: { pool: Pool | null } = { pool: null };
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  const db = { query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]) };
  return { ...actual, query: db.query, pooled: db };
});

import { addDays, melbourneDate } from "@effy/shared-types";
import { instantAtLocalTime } from "@effy/edge-shared";

import { readPackSheets } from "../pick-lists/repository";
import { readBatch, readBuyList } from "./service";

const RUN = process.env.CONTAINER_TESTS === "1";

const CUST = "11111111-1111-4111-8111-111111111111";
const SHOP = "33333333-3333-4333-8333-333333333333";
const OTHER_SHOP = "33333333-3333-4333-8333-000000000000";

/** 10:00 and 12:00 on a date, Effy's clock (cut-off 11:00, the launch value). */
const at = (day: string, hour: number) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return instantAtLocalTime(y, m, d, hour, 0);
};

describe.skipIf(!RUN)("134 the warehouse's day - real PostgreSQL, real migrations", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  const today = melbourneDate(new Date());

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public.customer, public.shop, public.category RESTART IDENTITY CASCADE`);
    await pool.query(
      `INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.81, 144.96, 'test')
       ON CONFLICT (id) DO UPDATE SET cutoff_time = '11:00', days_ahead = 7`,
    );
    await pool.query(`INSERT INTO public.customer (id, cognito_sub, email) VALUES ($1,'sub-c','a@b.c')`, [CUST]);
    await pool.query(
      `INSERT INTO public.shop (id, code, name, latitude, longitude) VALUES ($1,'S1','North', -37.8, 144.9), ($2,'S2','South', -37.9, 145.0)`,
      [SHOP, OTHER_SHOP],
    );
    await pool.query(`INSERT INTO public.category (key, name) VALUES ('dairy','Dairy')`);
  });

  let seq = 0;
  /** A paid order with one package per warehouse; Effy orders on `day`, courier ones paid at `paidAt`. */
  async function order(opts: {
    type?: "effy" | "courier";
    day?: string;
    paidAt?: Date;
    shops?: string[];
    qty?: number;
    toBuy?: number | null;
    status?: string;
  }): Promise<{ orderId: string; parts: string[] }> {
    seq += 1;
    const type = opts.type ?? "effy";
    const o = await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, delivery_fee_amount, grand_total_amount,
         delivery_address, placed_at, delivery_type, delivery_date, delivery_choice, courier_estimate)
       VALUES ($1, $2, 'paid', 10, 0, 10, '{"recipientName":"R","line1":"1 St"}'::jsonb, $3, $4, $5, $6, $7) RETURNING id`,
      [CUST, `EFY-B${String(seq).padStart(4, "0")}`, opts.paidAt ?? at(today, 9), type,
        type === "effy" ? (opts.day ?? today) : null, type === "effy" ? "next" : null, type === "courier" ? "usually 3-5 business days" : null],
    );
    const orderId = o.rows[0]!.id;
    const parts: string[] = [];
    for (const shop of opts.shops ?? [SHOP]) {
      const p = await pool.query<{ id: string; v: string }>(
        `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by)
                    SELECT $1, c.id, 'ambient', 'gst_free', false, 'Rice', 'x', 'seed' FROM public.category c LIMIT 1 RETURNING *),
              v AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount) SELECT p.id, p.shop_id, 10, 10 FROM p RETURNING id, product_id)
         SELECT product_id AS id, id AS v FROM v`,
        [shop],
      );
      await pool.query(
        `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount,
           shop_unit_price_amount, shop_line_subtotal_amount, to_buy_quantity)
         VALUES ($1, $2, $3, $4, 'Rice', 10, $5, 10, 10, 10, $6)`,
        [orderId, p.rows[0]!.id, p.rows[0]!.v, shop, opts.qty ?? 1, opts.toBuy === undefined ? 0 : opts.toBuy],
      );
      const f = await pool.query<{ id: string }>(
        `INSERT INTO public.shop_fulfillment (order_id, shop_id, status, item_count, subtotal_amount) VALUES ($1, $2, $3, 1, 10) RETURNING id`,
        [orderId, shop, opts.status ?? "pending"],
      );
      parts.push(f.rows[0]!.id);
    }
    return { orderId, parts };
  }

  describe("the batch (B-05)", () => {
    it("is a preview before the cut-off and fixed at it, with only this warehouse's packages", async () => {
      await order({ day: today });
      await order({ day: today, shops: [OTHER_SHOP] });
      await order({ day: addDays(today, 1) });

      const before = await readBatch(SHOP, today, at(today, 10));
      expect(before.state).toBe("preview");
      expect(before.fixedAt).toBeNull();
      expect(before.packages).toHaveLength(1);

      const after = await readBatch(SHOP, today, at(today, 12));
      expect(after.state).toBe("fixed");
      expect(after.fixedAt).toBe(at(today, 11).toISOString());
      expect(after.counts.total).toBe(1);
    });

    it("puts a courier order on the batch of the first cut-off after payment", async () => {
      await order({ type: "courier", paidAt: at(today, 10) });
      await order({ type: "courier", paidAt: at(today, 12) });
      expect((await readBatch(SHOP, today, at(today, 13))).counts.courier).toBe(1);
      expect((await readBatch(SHOP, addDays(today, 1), at(today, 13))).counts.courier).toBe(1);
    });

    it("shows a late confirmation as added after the cut-off, and a cancelled package as cancelled", async () => {
      await order({ day: today, paidAt: at(today, 11) });
      const { parts } = await order({ day: today, paidAt: at(today, 9), status: "withdrawn" });
      const b = await readBatch(SHOP, today, at(today, 12));
      expect(b.packages.map((p) => p.change?.kind).sort()).toEqual(["added_after_cutoff", "cancelled"]);
      expect(b.packages.find((p) => p.fulfillmentId === parts[0])!.status.word).toBe("Cancelled");
    });

    it("shows an order staff moved away after the cut-off, and says it is waiting for the rest", async () => {
      const moved = await order({ day: addDays(today, 2), paidAt: at(today, 9) });
      await pool.query(
        `INSERT INTO public.order_delivery_day_change (order_id, from_date, to_date, actor_kind, actor_sub, reason, created_at)
         VALUES ($1, $2, $3, 'staff', 'sub-admin', 'away', $4)`,
        [moved.orderId, today, addDays(today, 2), new Date(at(today, 11).getTime() + 30 * 60_000)],
      );
      const split = await order({ day: today, shops: [SHOP, OTHER_SHOP] });
      await pool.query(`UPDATE public.shop_fulfillment SET status = 'ready_for_pickup' WHERE id = $1`, [split.parts[0]]);

      const b = await readBatch(SHOP, today, at(today, 12));
      expect(b.packages.find((p) => p.change?.kind === "moved_away")).toMatchObject({ change: { kind: "moved_away", toDate: addDays(today, 2) } });
      expect(b.packages.find((p) => p.fulfillmentId === split.parts[0])!.waitingForRest).toBe(true);
      expect(b.counts.waitingForRest).toBe(1);
    });

    it("refuses a day beyond the days a customer may choose", async () => {
      await expect(readBatch(SHOP, addDays(today, 30), new Date())).rejects.toThrow(/a day from/);
    });
  });

  describe("the buy list (B-06, SC-001)", () => {
    it("adds up quantities and what to buy, leaves out cancelled packages, and counts unknown shelves apart", async () => {
      await order({ day: today, qty: 4, toBuy: 3 });
      await order({ day: today, qty: 2, toBuy: 0 });
      await order({ day: today, qty: 5, toBuy: null });
      await order({ day: today, qty: 9, toBuy: 9, status: "withdrawn" });
      const list = await readBuyList(SHOP, today, false, at(today, 12));
      const sum = list.rows.reduce((a, r) => ({ q: a.q + r.quantity, b: a.b + r.toBuy, u: a.u + r.unknownLines }), { q: 0, b: 0, u: 0 });
      expect(sum).toEqual({ q: 11, b: 3, u: 1 });

      const toBuy = await readBuyList(SHOP, today, true, at(today, 12));
      expect(toBuy.rows.every((r) => r.toBuy > 0 || r.unknownLines > 0)).toBe(true);
      expect(toBuy.rows).toHaveLength(2);
    });
  });

  describe("pack sheets (B-07, SC-002)", () => {
    it("pages through a 1,000-package batch with every package exactly once, and marks what is not on the shelf", async () => {
      await pool.query(
        `WITH o AS (
           INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, delivery_fee_amount, grand_total_amount,
              delivery_address, placed_at, delivery_type, delivery_date, delivery_choice)
           SELECT $1, 'EFY-K' || lpad(g::text, 5, '0'), 'paid', 10, 0, 10, '{"recipientName":"R"}'::jsonb, now(), 'effy', $3::date, 'next'
             FROM generate_series(1, 1000) g RETURNING id)
         INSERT INTO public.shop_fulfillment (order_id, shop_id, status, item_count, subtotal_amount) SELECT id, $2, 'pending', 1, 10 FROM o`,
        [CUST, SHOP, today],
      );
      const seen = new Set<string>();
      let after: string | null = null;
      let pages = 0;
      do {
        const page = await readPackSheets(SHOP, { date: today }, after);
        for (const l of page.lists) seen.add(l.fulfillmentId);
        after = page.next;
        pages += 1;
      } while (after !== null && pages < 20);
      expect(seen.size).toBe(1000);
      expect(pages).toBe(4);

      const { parts } = await order({ day: today, qty: 3, toBuy: 2 });
      const one = await readPackSheets(SHOP, { fulfillmentId: parts[0]! }, null);
      expect(one.lists[0]!.lines[0]).toMatchObject({ quantity: 3, toBuy: 2 });
    });
  });
});
