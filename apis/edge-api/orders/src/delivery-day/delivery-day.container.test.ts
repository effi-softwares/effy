import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { addDays, melbourneDate } from "@effy/shared-types";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { activityEntries, insertTestProduct, migrationSql, routeFixture } from "@effy/edge-shared/testing";

import { orderActivitySource } from "../activity/order";
import { changeOrderDay, dayOptions, DeliveryDayError, DeliveryDayInputError } from "./service";

/** 133 (US10): staff move a paid Effy order to another day - every refusal, the limit ignored, and what is written. */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let shopId: string;
let productId: string;
let seq = 0;

const today = () => melbourneDate(new Date());
const one = async <T,>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T;

async function anOrder(over: { status?: string; type?: "effy" | "courier"; day?: string } = {}): Promise<string> {
  seq += 1;
  const c = await one<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ($1, $2) RETURNING id::text AS id`, [`dd-${seq}`, `dd${seq}@example.test`]);
  const type = over.type ?? "effy";
  const day = type === "effy" ? over.day ?? addDays(today(), 2) : null;
  const o = await one<{ id: string }>(
    `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at,
                                 delivery_type, delivery_date, delivery_choice, courier_estimate)
     VALUES ($1, $2, $3, 10, 10, '{}', now(), $4, $5::date, CASE WHEN $5::date IS NULL THEN NULL ELSE 'next' END,
             CASE WHEN $4 = 'courier' THEN 'usually 3-5 business days' END) RETURNING id::text AS id`,
    [c.id, `EFY-DD${seq}`, over.status ?? "paid", type, day],
  );
  const p = { id: productId };
  await pool.query(
    `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, shop_unit_price_amount, shop_line_subtotal_amount)
     SELECT $1, $2, v.id, $3, 'Milk', 10, 1, 10, 9, 9 FROM public.product_variant v WHERE v.product_id = $2 LIMIT 1`,
    [o.id, p.id, shopId],
  );
  return o.id;
}

const move = (orderId: string, day: string, expectedDay: string, reason = "Customer asked") =>
  changeOrderDay(orderId, { day, expectedDay, reason }, "staff-1", { db: pool });
const refusal = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  if (err instanceof DeliveryDayError) return err.code;
  if (err instanceof DeliveryDayInputError) return err.fields.map((f) => f.field).join(",");
  throw err ?? new Error("expected a refusal");
};
const dayOf = async (orderId: string) => (await one<{ d: string | null }>(`SELECT delivery_date::text AS d FROM public."order" WHERE id = $1`, [orderId])).d;

d("133 - staff change an order's delivery day", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
    shopId = (await one<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('DDW', 'Warehouse', -37.8136, 144.9631) RETURNING id::text AS id`)).id;
    await pool.query(`INSERT INTO public.category (key, name) VALUES ('dd-cat', 'Cat')`);
    const primaryCategoryId = (await one<{ id: string }>(`SELECT id::text AS id FROM public.category WHERE key = 'dd-cat'`)).id;
    productId = (await insertTestProduct(pool, { shopId, primaryCategoryId, name: "Milk", price: "10.00" })).productId;
    await pool.query(`INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.81, 144.96, 'test') ON CONFLICT (id) DO NOTHING`);
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`UPDATE public.delivery_settings SET cutoff_time = '23:59', closed_weekdays = '{}', daily_order_limit = 1 WHERE id = 1`);
    await pool.query(`DELETE FROM public.delivery_closed_date; DELETE FROM public.shop_closed_day;`);
  });

  it("moves the day - the limit ignored - records it once, tells the customer, and shows it in the activity", async () => {
    const full = addDays(today(), 4);
    await anOrder({ day: full }); // the one place on that day is taken
    const o = await anOrder();
    const was = (await dayOf(o))!;
    await move(o, full, was, "  Customer   asked ");
    expect(await dayOf(o)).toBe(full);
    expect(await one(`SELECT from_date::text AS f, to_date::text AS t, actor_kind AS k, actor_sub AS s, reason AS r FROM public.order_delivery_day_change WHERE order_id = $1`, [o]))
      .toEqual({ f: was, t: full, k: "staff", s: "staff-1", r: "Customer asked" });
    expect((await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.notification n JOIN public.order_delivery_day_change c ON c.id::text = n.entity_id
        WHERE c.order_id = $1 AND n.type = 'order_delivery_changed' AND n.title = 'Your delivery day changed'`, [o])).n).toBe(1);
    const entries = await activityEntries(pool, orderActivitySource(o));
    expect(entries.some((e: { title: string }) => /Delivery day changed/.test(e.title))).toBe(true);
  });

  it("refuses, writing nothing: a stale page, the same day, a closed day, a day out of range", async () => {
    const o = await anOrder();
    const was = (await dayOf(o))!;
    expect(await refusal(move(o, addDays(was, 1), addDays(was, -1)))).toBe("delivery_day_stale");
    expect(await refusal(move(o, was, was))).toBe("already_that_day");
    await pool.query(`INSERT INTO public.delivery_closed_date (day, created_by) VALUES ($1::date, 'test')`, [addDays(was, 1)]);
    expect(await refusal(move(o, addDays(was, 1), was))).toBe("day_closed");
    await pool.query(`INSERT INTO public.shop_closed_day (shop_id, day, created_by, created_by_kind) VALUES ($1, $2::date, 'test', 'effy')`, [shopId, addDays(was, 2)]);
    expect(await refusal(move(o, addDays(was, 2), was))).toBe("day_closed");
    expect(await refusal(move(o, addDays(today(), 31), was))).toBe("day_out_of_range");
    expect(await refusal(move(o, addDays(today(), -1), was))).toBe("day_out_of_range");
    expect(await refusal(move(o, "19/12", was, ""))).toBe("day,reason");
    expect(await dayOf(o)).toBe(was);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM public.order_delivery_day_change WHERE order_id = $1`, [o])).n).toBe(0);
  });

  it("refuses a courier order, an unpaid one, and one already with a driver", async () => {
    const courier = await anOrder({ type: "courier" });
    expect(await refusal(move(courier, addDays(today(), 3), addDays(today(), 2)))).toBe("day_change_not_allowed");
    const unpaid = await anOrder({ status: "pending_payment" });
    expect(await refusal(move(unpaid, addDays(today(), 3), addDays(today(), 2)))).toBe("day_change_not_allowed");
    expect(await refusal(changeOrderDay("not-an-id", {}, "s", { db: pool }))).toBe("not_found");
  });

  /** 135 R7: staff can't move the day under a driver; a planned drop comes off its route when the day moves. */
  it("refuses while a package is with a driver; releases a planned drop when the day moves", async () => {
    // Far days, so the picker's own day counts below are untouched.
    const held = await anOrder({ day: addDays(today(), 20) });
    await pool.query(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 10, 'with_driver')`,
      [held, shopId],
    );
    const heldDay = (await dayOf(held))!;
    expect(await refusal(move(held, addDays(heldDay, 1), heldDay))).toBe("order_with_driver");

    const planned = await anOrder({ day: addDays(today(), 22) });
    await pool.query(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 10, 'ready_for_pickup')`,
      [planned, shopId],
    );
    const driver = await one<{ id: string }>(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, 'Ari', $2) RETURNING id::text AS id`, [`dd-drv-${seq}`, `ari${seq}@effyshopping.com`],
    );
    const { routeId } = await routeFixture(pool, driver.id, { status: "planned" });
    await pool.query(`INSERT INTO public.route_stop (route_id, seq, kind, shop_id) VALUES ($1, 1, 'pickup', $2)`, [routeId, shopId]);
    await pool.query(`INSERT INTO public.route_stop (route_id, seq, kind, order_id) VALUES ($1, 2, 'drop', $2)`, [routeId, planned]);
    const was = (await dayOf(planned))!;
    await move(planned, addDays(was, 1), was);
    // Its only drop gone, the not-started route is withdrawn.
    expect((await pool.query(`SELECT 1 FROM public.route WHERE id = $1`, [routeId])).rowCount).toBe(0);
    expect((await pool.query(`SELECT type FROM public.notification WHERE type = 'route_withdrawn'`)).rowCount).toBe(1);
  });

  it("the picker lists each day, whether it can be chosen, and whether it is over the limit (information only)", async () => {
    const o = await anOrder();
    const full = addDays(today(), 5);
    await anOrder({ day: full });
    await pool.query(`INSERT INTO public.delivery_closed_date (day, created_by) VALUES ($1::date, 'test')`, [addDays(today(), 6)]);
    const { days } = await dayOptions(o, today(), addDays(today(), 7), { db: pool });
    expect(days).toHaveLength(8);
    const at = (day: string) => days.find((x) => x.day === day)!;
    expect(at(full)).toEqual({ day: full, open: true, full: true });
    expect(at(addDays(today(), 6))).toMatchObject({ open: false });
    expect(at(addDays(today(), 3))).toEqual({ day: addDays(today(), 3), open: true, full: false });
  });
});
