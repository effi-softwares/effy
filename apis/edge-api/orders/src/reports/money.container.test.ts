import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrationSql } from "@effy/edge-shared/testing";

import { moneyReportCsv, parsePeriod } from "./money";

/** Pilot fix 28: the money exports against the real schema. */
const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;
const db = () => ({ query: (t: string, p?: unknown[]) => pool.query(t, p as never[]) }) as never;
const period = { from: "2026-11-01", to: "2026-11-30" };

d("pilot fix 28 - money exports", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
    const c = (await pool.query<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ('mx', 'mx@example.com') RETURNING id`)).rows[0]!.id;
    const a = (await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ('MXA', 'Alpha Grocer') RETURNING id`)).rows[0]!.id;
    const b = (await pool.query<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ('MXB', 'Beta Bakery') RETURNING id`)).rows[0]!.id;
    const o = (await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, discount_amount, delivery_fee_amount, grand_total_amount,
                                   points_used, points_value_amount, delivery_address, placed_at, delivery_type, delivery_type_reason)
       VALUES ($1, 'EFY-MX1', 'paid', 30, 2, 6, 34, 400, 4, '{}'::jsonb, '2026-11-10T02:00:00Z', 'effy', 'in_coverage') RETURNING id`, [c],
    )).rows[0]!.id;
    const cat = (await pool.query<{ id: string }>(`INSERT INTO public.category (key, name) VALUES ('mx', 'Mx') RETURNING id`)).rows[0]!.id;
    const product = async (shop: string) => (await pool.query<{ id: string }>(
      `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by) VALUES ($1, $2, 'ambient', 'gst_free', false, 'X', 'x', 't') RETURNING *),
            pv AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount) SELECT p.id, p.shop_id, 4, 5 FROM p RETURNING id)
       SELECT id FROM p`, [shop, cat])).rows[0]!.id;
    const line = async (shop: string, qty: number) => (await pool.query<{ id: string }>(
      `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, shop_unit_price_amount, shop_line_subtotal_amount)
       SELECT $1, p.id, (SELECT v.id FROM public.product_variant v WHERE v.product_id = p.id LIMIT 1), $2, 'X', 5, $3::int, 5 * $3::int, 4, 4 * $3::int FROM public.product p WHERE p.id = $4 RETURNING id`,
      [o, shop, qty, await product(shop)])).rows[0]!.id;
    const milk = await line(a, 3);
    await line(b, 2);
    const fa = (await pool.query<{ id: string }>(`INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 3, 12, 'delivered') RETURNING id`, [o, a])).rows[0]!.id;
    await pool.query(`INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status, unfulfillable_reason) VALUES ($1, $2, 2, 8, 'unfulfillable', 'Closed')`, [o, b]);
    await pool.query(`INSERT INTO public.fulfillment_item (shop_fulfillment_id, order_item_id, ordered_quantity, unavailable_quantity) VALUES ($1, $2, 3, 1)`, [fa, milk]);
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("sales by day: one row per Effy day, to the cent, card and points apart", async () => {
    const { csv } = await moneyReportCsv(db(), "sales", period);
    expect(csv.split("\r\n")).toEqual([
      "Day,Orders,Items,Discounts,Delivery fees,Total,Paid by points,Paid by card",
      "2026-11-10,1,30.00,2.00,6.00,34.00,4.00,30.00",
      "",
    ]);
  });

  it("what each shop is owed: at shop prices, less what it was short of; a part it couldn't supply is owed nothing", async () => {
    const { csv, rows } = await moneyReportCsv(db(), "shops", period);
    expect(rows).toBe(1);
    expect(csv.split("\r\n")[1]).toBe("Alpha Grocer,1,12.00,4.00,8.00");
  });

  it("refunds and the points ledger have their headers even when empty", async () => {
    expect((await moneyReportCsv(db(), "refunds", period)).csv.split("\r\n")[0]).toBe("Day,Order,Kind,Reason,Amount,To card,Points returned,Status,Provider reference");
    expect((await moneyReportCsv(db(), "points", period)).rows).toBe(0);
  });

  it("a period is dates, forwards, at most 92 days", () => {
    expect(() => parsePeriod("2026-11-30", "2026-11-01")).toThrow(/after/);
    expect(() => parsePeriod("2026-01-01", "2026-06-01")).toThrow(/92/);
    expect(() => parsePeriod("yesterday", "2026-11-01")).toThrow(/dates/);
  });
});
