import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrationSql } from "@effy/edge-shared/testing";

import { createOrdersRepository } from "./repository";

/**
 * Pilot fix 15 - what the customer is told was not supplied. A part packed short lists what it lacked, and keeps listing
 * it once delivered; a part the shop could not supply at all lists every item it held.
 */

const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;
const one = async <T,>(sql: string, p: unknown[] = []) => (await pool.query(sql, p as never[])).rows[0] as T;

d("pilot fix 15 - items the customer did not get", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  async function product(shopId: string, name: string): Promise<string> {
    return (await one<{ id: string }>(
      `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by, status, approved_at) VALUES ($1, (SELECT id FROM public.category LIMIT 1), 'ambient', 'gst_free', false, $2, 'A thing', 'test', 'active', now()) RETURNING *),
     pv AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount) SELECT p.id, p.shop_id, 4.50, 4.50 FROM p RETURNING id)
SELECT id FROM p`, [shopId, name])).id;
  }

  async function line(orderId: string, shopId: string, productId: string, name: string, quantity: number): Promise<string> {
    return (await one<{ id: string }>(
      `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, shop_unit_price_amount, shop_line_subtotal_amount)
       VALUES ($1, $2, (SELECT v.id FROM public.product_variant v WHERE v.product_id = ($2)::uuid ORDER BY v.position LIMIT 1), $3, $4, 4.50, $5::int, 4.50 * $5::int, 4.50, 4.50 * $5::int) RETURNING id`,
      [orderId, productId, shopId, name, quantity])).id;
  }

  it("lists a short part's missing items through delivery, and every item of a part that could not be supplied", async () => {
    const a = await one<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ('SFA', 'Shop A') RETURNING id`);
    const b = await one<{ id: string }>(`INSERT INTO public.shop (code, name) VALUES ('SFB', 'Shop B') RETURNING id`);
    const me = await one<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ('sf', 'sf@effyshopping.com') RETURNING id`);
    const order = await one<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, item_subtotal_amount, grand_total_amount, delivery_address, status, placed_at, delivery_type, delivery_date, delivery_choice)
       VALUES ($1, 'EFY-SF0001', 9, 11, '{}'::jsonb, 'paid', now(), 'effy', current_date + 1, 'next') RETURNING id`, [me.id]);

    const milk = await line(order.id, a.id, await product(a.id, "Milk"), "Milk", 3);
    await line(order.id, b.id, await product(b.id, "Bread"), "Bread", 2);
    await line(order.id, b.id, await product(b.id, "Eggs"), "Eggs", 1);

    const partA = await one<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 3, 13.5, 'picking') RETURNING id`,
      [order.id, a.id]);
    const partB = await one<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 3, 13.5, 'picking') RETURNING id`,
      [order.id, b.id]);
    await pool.query(
      `INSERT INTO public.fulfillment_item (shop_fulfillment_id, order_item_id, ordered_quantity, unavailable_quantity) VALUES ($1, $2, 3, 1)`,
      [partA.id, milk]);

    const repo = createOrdersRepository({ query: (t: string, p?: unknown[]) => pool.query(t, p as never[]) } as never);
    const said = async () => (await repo.shortfalls(order.id)).map((r) => [r.shop_fulfillment_id, r.product_name, r.quantity]);

    // Still picking: nothing is said yet, so a flag later undone never shows.
    expect(await said()).toEqual([]);

    await pool.query(`UPDATE public.shop_fulfillment SET status = 'ready_for_pickup' WHERE id = $1`, [partA.id]);
    expect(await said()).toEqual([[partA.id, "Milk", 1]]);

    // Delivered: still said (it used to vanish here).
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'delivered' WHERE id = $1`, [partA.id]);
    expect(await said()).toEqual([[partA.id, "Milk", 1]]);

    // The other shop cannot supply its part: all of it, in full.
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'unfulfillable', unfulfillable_reason = 'Closed' WHERE id = $1`, [partB.id]);
    expect(await said()).toEqual([[partB.id, "Bread", 2], [partB.id, "Eggs", 1], [partA.id, "Milk", 1]]);
  });
});
