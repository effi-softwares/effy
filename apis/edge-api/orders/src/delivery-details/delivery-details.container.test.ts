import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Pilot fix 25: staff correct a paid order's address, phone and instructions - against the real schema. */

const holder = vi.hoisted(() => ({ pool: null as Pool | null }));
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return {
    ...actual,
    query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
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
vi.mock("@effy/edge-shared/live", () => ({ announce: vi.fn(), announceMoves: vi.fn(), announceOrder: vi.fn() }));

import { activityEntries, migrationSql } from "@effy/edge-shared/testing";

import { orderActivitySource } from "../activity/order";
import { changeDeliveryDetails, DeliveryDetailsError, DeliveryDetailsInputError } from "./service";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;
let n = 0;

const ADDRESS = { recipientName: "Amelia Thompson", line1: "14 Lydiard St", line2: null, city: "Richmond", region: "VIC", postalCode: "3121", phone: "0412 345 678" };
const body = (over: Record<string, unknown> = {}) => ({ address: ADDRESS, instructions: { handover: "leave_at_door", note: "Side gate" }, reason: "Customer rang: wrong street number", ...over });

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "none";
  } catch (e) {
    if (e instanceof DeliveryDetailsError) return e.code;
    if (e instanceof DeliveryDetailsInputError) return `fields:${e.fields.map((f) => f.field).join(",")}`;
    throw e;
  }
}

d("pilot fix 25 - correcting a paid order's delivery details", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    await pool.query(`INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES ('3121', 3.40, 'manual', 'test')`);
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public."order", public.customer, public.shop, public.route, public.delivery_run, public.vehicle, public.driver CASCADE`);
  });

  async function anOrder(status = "paid", type: "effy" | "courier" = "effy") {
    n += 1;
    const c = (await pool.query<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id`, [`dd-${n}`, `dd${n}@example.com`])).rows[0]!;
    const o = (await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at, delivery_type, delivery_date, delivery_choice, courier_estimate)
       VALUES ($1, $2, $3, 10, 10, $4::jsonb, now(), $5::text, CASE WHEN $5::text = 'effy' THEN current_date + 1 END, CASE WHEN $5::text = 'effy' THEN 'next' END, CASE WHEN $5::text = 'courier' THEN '2 to 4 business days' END) RETURNING id`,
      [c.id, `EFY-DD${n}`, status, JSON.stringify({ ...ADDRESS, line1: "41 Lydiard St", country: "AU" }), type],
    )).rows[0]!;
    const s = (await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ($1, 'Shop', -37.8136, 144.9631) RETURNING id`, [`DD${n}`])).rows[0]!;
    const f = (await pool.query<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 10, 'ready_for_pickup') RETURNING id`,
      [o.id, s.id],
    )).rows[0]!;
    return { orderId: o.id, sfId: f.id };
  }

  it("changes the order, keeps the country, and keeps the before, the after and why - shown in the activity drawer", async () => {
    const { orderId } = await anOrder();
    await changeDeliveryDetails(orderId, body(), "staff-sub");
    const o = (await pool.query(`SELECT delivery_address, delivery_handover, delivery_note FROM public."order" WHERE id = $1`, [orderId])).rows[0];
    expect(o.delivery_address).toMatchObject({ line1: "14 Lydiard St", country: "AU", phone: "0412 345 678" });
    expect(o.delivery_address).not.toHaveProperty("line2");
    expect(o).toMatchObject({ delivery_handover: "leave_at_door", delivery_note: "Side gate" });
    const kept = (await pool.query(`SELECT reason, before, after FROM public.order_delivery_details_change WHERE order_id = $1`, [orderId])).rows;
    expect(kept).toHaveLength(1);
    expect(kept[0].before.address.line1).toBe("41 Lydiard St");
    expect(kept[0].after.address.line1).toBe("14 Lydiard St");
    const entry = (await activityEntries(pool, orderActivitySource(orderId))).find((e) => e.title === "Delivery details corrected");
    expect(entry?.detail).toBe("41 Lydiard St, Richmond → 14 Lydiard St, Richmond - Customer rang: wrong street number");
  });

  it("refuses an order not paid, and one already out for delivery - nothing changes", async () => {
    const unpaid = await anOrder("pending_payment");
    expect(await refusal(changeDeliveryDetails(unpaid.orderId, body(), "s"))).toBe("not_paid");

    const out = await anOrder();
    // 135: with a driver (the package's own state) is too late.
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'with_driver' WHERE id = $1`, [out.sfId]);
    expect(await refusal(changeDeliveryDetails(out.orderId, body(), "s"))).toBe("out_for_delivery");

    expect((await pool.query(`SELECT count(*)::int AS n FROM public.order_delivery_details_change`)).rows[0].n).toBe(0);
  });

  it("135 - a route it was planned on, each failed attempt and the retry day are in the order's activity", async () => {
    const { orderId } = await anOrder();
    const drv = (await pool.query<{ id: string }>(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Ari', $2) RETURNING id`, [`af-${n}`, `ari${n}@effyshopping.com`])).rows[0]!;
    const van = (await pool.query<{ id: string }>(`INSERT INTO public.vehicle (registration_plate, make, model, body_type) VALUES ($1, 'Toyota', 'HiAce', 'van') RETURNING id`, [`AF${n}`])).rows[0]!;
    const run = (await pool.query<{ id: string }>(`INSERT INTO public.delivery_run (run_date, run_time, status, planned_at) VALUES (current_date, '13:00', 'planned', now()) ON CONFLICT (run_date, run_time) DO UPDATE SET status = 'planned' RETURNING id`)).rows[0]!;
    const r = (await pool.query<{ id: string }>(
      `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, status, start_kind, start_latitude, start_longitude, length_km, minutes, grams, started_at)
       VALUES ($1, (SELECT coalesce(max(number), 0) + 1 FROM public.route WHERE run_id = $1), $2, $3, 'started', 'quarters', -37.8, 144.9, 5, 30, 100, now()) RETURNING id`,
      [run.id, drv.id, van.id],
    )).rows[0]!;
    const s = (await pool.query<{ id: string }>(`INSERT INTO public.route_stop (route_id, seq, kind, order_id, status, finished_at) VALUES ($1, 1, 'drop', $2, 'failed', now()) RETURNING id`, [r.id, orderId])).rows[0]!;
    await pool.query(
      `INSERT INTO public.delivery_attempt (order_id, stop_id, reason, driver_id, failed_at, change_id, photo_key)
       VALUES ($1, $2, 'nobody_home', $3, now() - interval '1 hour', gen_random_uuid(), 'proof/x/door.jpg')`,
      [orderId, s.id, drv.id],
    );
    await pool.query(
      `INSERT INTO public.order_delivery_day_change (order_id, from_date, to_date, actor_kind) VALUES ($1, current_date + 1, current_date + 2, 'retry')`,
      [orderId],
    );
    const entries = await activityEntries(pool, orderActivitySource(orderId));
    expect(entries.find((e) => e.title === "Delivery attempt 1 failed")?.detail).toBe("nobody home");
    expect(entries.find((e) => e.title === "Planned on route 1")?.detail).toBe("run 13:00 · Ari");
    expect(entries.find((e) => e.title.startsWith("Delivery day changed"))?.detail).toBe("Tried again on the next delivery day after a failed delivery");
  });

  it("re-checks coverage: an Effy order can't move off Effy's list", async () => {
    const { orderId } = await anOrder();
    expect(await refusal(changeDeliveryDetails(orderId, body({ address: { ...ADDRESS, postalCode: "7000" } }), "s"))).toBe("coverage_changed");
  });

  it("names every bad field at once: the phone a driver must be able to call, the postcode, the reason", async () => {
    const { orderId } = await anOrder();
    expect(await refusal(changeDeliveryDetails(orderId, body({ address: { ...ADDRESS, phone: "", postalCode: "31" }, reason: " " }), "s")))
      .toBe("fields:address.postalCode,address.phone,reason");
  });
});
