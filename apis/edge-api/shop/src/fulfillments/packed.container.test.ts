import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationSql } from "@effy/edge-shared/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pilot fix 13 - "Your order is packed" once per ORDER, when its last part finishes packing. Sent per part, a two-shop
 * order said it twice and told the customer that more than one supplier filled it.
 */

const holder: { pool: Pool | null } = { pool: null };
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
// The ready gate (bags printed) is proven in parcels.container.test.ts; here, only who is told.
vi.mock("../parcels/repository", () => ({ assertReadyForPickup: vi.fn(async () => undefined) }));

import { enqueueOrderDeliveredIfComplete } from "@effy/edge-shared";

import { transition } from "./repository";

const RUN = process.env.CONTAINER_TESTS === "1";
const CUST = "11111111-1111-4111-8111-111111111111";
const SHOP_A = "33333333-3333-4333-8333-333333333331";
const SHOP_B = "33333333-3333-4333-8333-333333333332";

describe.skipIf(!RUN)("pilot fix 13 - one 'packed' message per order", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let n = 0;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 6 });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public.customer, public.shop, public.notification RESTART IDENTITY CASCADE`);
    await pool.query(`INSERT INTO public.customer (id, cognito_sub, email) VALUES ($1,'sub-c','a@b.c')`, [CUST]);
    await pool.query(`INSERT INTO public.shop (id, code, name) VALUES ($1,'SA','Shop A'), ($2,'SB','Shop B')`, [SHOP_A, SHOP_B]);
  });

  /** A paid order with one part per shop given, each `picking`. Returns the order and its parts. */
  async function order(shops: string[]): Promise<{ orderId: string; parts: string[] }> {
    n += 1;
    const o = await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at, delivery_type, delivery_type_reason)
       VALUES ($1, $2, 'paid', 10, 10, '{}'::jsonb, now(), 'effy', 'in_coverage') RETURNING id`,
      [CUST, `EFY-K${String(n).padStart(4, "0")}`],
    );
    const parts: string[] = [];
    for (const shop of shops) {
      const f = await pool.query<{ id: string }>(
        `INSERT INTO public.shop_fulfillment (order_id, shop_id, status, item_count, subtotal_amount, delivery_method)
         VALUES ($1, $2, 'picking', 1, 5, 'same_day') RETURNING id`,
        [o.rows[0]!.id, shop],
      );
      parts.push(f.rows[0]!.id);
    }
    return { orderId: o.rows[0]!.id, parts };
  }

  const told = async (orderId: string) =>
    (
      await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.notification WHERE type = 'order_ready' AND recipient_sub = 'sub-c' AND entity_id = $1`,
        [orderId],
      )
    ).rows[0]!.n;
  const packed = (part: string, shop: string) => transition(part, shop, "picking", "ready_for_pickup", null);
  const cannotFill = (part: string, shop: string) => transition(part, shop, "picking", "unfulfillable", null, "Out of stock");

  it("a one-shop order is told when its part is packed", async () => {
    const { orderId, parts } = await order([SHOP_A]);
    await packed(parts[0]!, SHOP_A);
    expect(await told(orderId)).toBe(1);
  });

  it("a two-shop order is told once, when the second shop packs - never when the first does", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await packed(parts[0]!, SHOP_A);
    expect(await told(orderId)).toBe(0);
    await packed(parts[1]!, SHOP_B);
    expect(await told(orderId)).toBe(1);
  });

  it("a part already collected counts as packed", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await packed(parts[0]!, SHOP_A);
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'collected' WHERE id = $1`, [parts[0]]);
    await packed(parts[1]!, SHOP_B);
    expect(await told(orderId)).toBe(1);
  });

  it("two shops packing at the same moment tell the customer exactly once", async () => {
    for (let i = 0; i < 5; i += 1) {
      const { orderId, parts } = await order([SHOP_A, SHOP_B]);
      await Promise.all([packed(parts[0]!, SHOP_A), packed(parts[1]!, SHOP_B)]);
      expect(await told(orderId)).toBe(1);
    }
  });

  it("when the last part cannot be filled, the packed part is the order: told then", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await packed(parts[0]!, SHOP_A);
    expect(await told(orderId)).toBe(0);
    await cannotFill(parts[1]!, SHOP_B);
    expect(await told(orderId)).toBe(1);
  });

  it("nothing packed is never 'packed'", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await cannotFill(parts[0]!, SHOP_A);
    await cannotFill(parts[1]!, SHOP_B);
    expect(await told(orderId)).toBe(0);
  });

  // Pilot fix 15: a part that is not coming no longer holds "delivered" back.
  const delivered = async (orderId: string) =>
    (
      await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.notification WHERE type = 'order_delivered' AND entity_id = $1`,
        [orderId],
      )
    ).rows[0]!.n;
  const arrive = async (part: string) => {
    await pool.query(`UPDATE public.shop_fulfillment SET status = 'delivered' WHERE id = $1`, [part]);
    await pool.query(`INSERT INTO public.package_arrival (shop_fulfillment_id, source) VALUES ($1, 'driver_proof')`, [part]);
  };
  const completeNow = async (orderId: string) => {
    const client = await pool.connect();
    try {
      return await enqueueOrderDeliveredIfComplete(client, orderId);
    } finally {
      client.release();
    }
  };

  it("pilot fix 15 - the last part arriving delivers the order, past a part the shop could not supply", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await cannotFill(parts[1]!, SHOP_B);
    expect(await delivered(orderId)).toBe(0);
    await arrive(parts[0]!);
    expect(await completeNow(orderId)).toBe(true);
    expect(await delivered(orderId)).toBe(1);
  });

  it("pilot fix 15 - a part given up on after the rest arrived delivers the order then", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await arrive(parts[0]!);
    expect(await completeNow(orderId)).toBe(false);
    await cannotFill(parts[1]!, SHOP_B);
    expect(await delivered(orderId)).toBe(1);
  });

  it("pilot fix 15 - an order of which nothing arrived is never 'delivered'", async () => {
    const { orderId, parts } = await order([SHOP_A, SHOP_B]);
    await cannotFill(parts[0]!, SHOP_A);
    await cannotFill(parts[1]!, SHOP_B);
    expect(await completeNow(orderId)).toBe(false);
    expect(await delivered(orderId)).toBe(0);
  });

  it("a part sent back to picking and packed again does not tell the customer twice", async () => {
    const { orderId, parts } = await order([SHOP_A]);
    await packed(parts[0]!, SHOP_A);
    await transition(parts[0]!, SHOP_A, "ready_for_pickup", "picking", null);
    await packed(parts[0]!, SHOP_A);
    expect(await told(orderId)).toBe(1);
  });
});
