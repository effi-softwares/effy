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
    await pool.query(`
      INSERT INTO public.delivery_zone (id, code, name, status, updated_by) VALUES ('00000000-0000-0000-0000-0000000000e1', 'DD-Z1', 'Zone', 'active', 'test');
      INSERT INTO public.delivery_zone_postcode (zone_id, postcode, distance_km, distance_source, added_by) VALUES ('00000000-0000-0000-0000-0000000000e1', '3121', 3.40, 'manual', 'test');`);
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public."order", public.customer, public.shop CASCADE`);
  });

  async function anOrder(status = "paid", type: "effy" | "courier" = "effy") {
    n += 1;
    const c = (await pool.query<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id`, [`dd-${n}`, `dd${n}@example.com`])).rows[0]!;
    const o = (await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at, delivery_type, delivery_type_reason, courier_estimate)
       VALUES ($1, $2, $3, 10, 10, $4::jsonb, now(), $5, 'in_coverage', CASE WHEN $5 = 'courier' THEN '2 to 4 business days' END) RETURNING id`,
      [c.id, `EFY-DD${n}`, status, JSON.stringify({ ...ADDRESS, line1: "41 Lydiard St", country: "AU" }), type],
    )).rows[0]!;
    const s = (await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ($1, 'Shop') RETURNING id`, [`DD${n}`])).rows[0]!;
    const f = (await pool.query<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status, delivery_method) VALUES ($1, $2, 1, 10, 'collected', 'same_day') RETURNING id`,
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

  it("refuses an order not paid, and one already out for delivery or with the courier - nothing changes", async () => {
    const unpaid = await anOrder("pending_payment");
    expect(await refusal(changeDeliveryDetails(unpaid.orderId, body(), "s"))).toBe("not_paid");

    const out = await anOrder();
    const d = (await pool.query<{ id: string }>(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Sam', $2) RETURNING id`, [`drv-${n}`, `sam${n}@effyshopping.com`])).rows[0]!;
    const w = (await pool.query<{ id: string }>(`INSERT INTO public.dispatch_wave (kind, planned_for, trigger) VALUES ('delivery', now(), 'schedule') RETURNING id`)).rows[0]!;
    const r = (await pool.query<{ id: string }>(`INSERT INTO public.driver_round (wave_id, driver_id, kind, deadline_at) VALUES ($1, $2, 'delivery', now() + interval '2 hours') RETURNING id`, [w.id, d.id])).rows[0]!;
    await pool.query(`INSERT INTO public.round_stop (round_id, kind, order_id, status) VALUES ($1, 'customer_drop', $2, 'out_for_delivery')`, [r.id, out.orderId]);
    expect(await refusal(changeDeliveryDetails(out.orderId, body(), "s"))).toBe("out_for_delivery");

    const handed = await anOrder("paid", "courier");
    await pool.query(`INSERT INTO public.carrier_handoff (shop_fulfillment_id, carrier_name, recorded_by_sub) VALUES ($1, 'Courier', 'staff')`, [handed.sfId]);
    expect(await refusal(changeDeliveryDetails(handed.orderId, body(), "s"))).toBe("out_for_delivery");
    expect((await pool.query(`SELECT count(*)::int AS n FROM public.order_delivery_details_change`)).rows[0].n).toBe(0);
  });

  it("pilot fix 32 - each failed attempt, and what was decided, is in the order's activity", async () => {
    const { orderId } = await anOrder();
    const drv = (await pool.query<{ id: string }>(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Ari', $2) RETURNING id`, [`af-${n}`, `ari${n}@effyshopping.com`])).rows[0]!;
    const w = (await pool.query<{ id: string }>(`INSERT INTO public.dispatch_wave (kind, planned_for, trigger) VALUES ('delivery', now(), 'schedule') RETURNING id`)).rows[0]!;
    const r = (await pool.query<{ id: string }>(`INSERT INTO public.driver_round (wave_id, driver_id, kind, deadline_at) VALUES ($1, $2, 'delivery', now() + interval '2 hours') RETURNING id`, [w.id, drv.id])).rows[0]!;
    const s = (await pool.query<{ id: string }>(`INSERT INTO public.round_stop (round_id, kind, order_id, status) VALUES ($1, 'customer_drop', $2, 'skipped') RETURNING id`, [r.id, orderId])).rows[0]!;
    await pool.query(
      `INSERT INTO public.delivery_attempt_failure (stop_id, reason, driver_id, failed_at, change_id, called_customer, resolved_at, resolution_outcome, resolution_note)
       VALUES ($1, 'nobody_home', $2, now() - interval '1 hour', gen_random_uuid(), true, now(), 'courier', 'Sent with the courier')`,
      [s.id, drv.id],
    );
    const entries = await activityEntries(pool, orderActivitySource(orderId));
    expect(entries.find((e) => e.title === "Delivery attempt 1 failed")?.detail).toBe("nobody home · the driver called the customer");
    expect(entries.find((e) => e.title === "Failed delivery decided")?.detail).toBe("send by courier - Sent with the courier");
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
