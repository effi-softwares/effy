import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationSql } from "@effy/edge-shared/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Today's SQL against the real migrations: a join one row too many produces a plausible wrong number. */

const holder: { pool: Pool | null } = { pool: null };
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return { ...actual, query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]) };
});

import { readBacklog, readClock, readRhythm, readStockAttention, readTodayEvents, readYesterday } from "./repository";

const RUN = process.env.CONTAINER_TESTS === "1";

const CUST = "11111111-1111-4111-8111-111111111111";
const SHOP = "33333333-3333-4333-8333-333333333333";
const OTHER_SHOP = "33333333-3333-4333-8333-000000000000";

describe.skipIf(!RUN)("Today's reads — real PostgreSQL, real migrations", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;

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
    await pool.query(
      `TRUNCATE public.customer, public.shop, public.category RESTART IDENTITY CASCADE`,
    );
    await pool.query(`INSERT INTO public.customer (id, cognito_sub, email) VALUES ($1,'sub-c','a@b.c')`, [CUST]);
    await pool.query(
      `INSERT INTO public.shop (id, code, name) VALUES ($1,'S1','Shop One'), ($2,'S2','Shop Two')`,
      [SHOP, OTHER_SHOP],
    );
    await pool.query(`INSERT INTO public.category (key, name) VALUES ('dairy','Dairy')`);
  });

  async function product(opts: {
    name: string;
    shop?: string;
    onHand?: number | null;
    threshold?: number | null;
    tracked?: boolean;
    status?: string;
  }): Promise<string> {
    const res = await pool.query<{ id: string }>(
      `WITH p AS (INSERT INTO public.product (shop_id, primary_category_id, storage, gst_status, age_restricted, name, short_description, created_by, status, approved_at) SELECT $1, c.id, 'ambient', 'gst_free', false, $2, 'x', 'seed', $3, now() FROM (SELECT id FROM public.category ORDER BY created_at, id LIMIT 1) c RETURNING *),
     pv AS (INSERT INTO public.product_variant (product_id, shop_id, shop_price_amount, price_amount, stock_tracked, stock_on_hand, low_stock_threshold) SELECT p.id, p.shop_id, COALESCE(10, 10)::numeric, (10)::numeric, $4, $5, $6 FROM p RETURNING id)
SELECT id FROM p`,
      [
        opts.shop ?? SHOP,
        opts.name,
        opts.status ?? "active",
        opts.tracked ?? true,
        opts.onHand ?? 0,
        opts.threshold ?? null,
      ],
    );
    return res.rows[0]!.id;
  }

  async function paidOrder(opts: {
    number: string;
    shop?: string;
    status?: string;
    minutesAgo?: number;
    qty?: number;
    total?: number;
    productId?: string;
  }): Promise<{ orderId: string; fulfillmentId: string }> {
    const shop = opts.shop ?? SHOP;
    const qty = opts.qty ?? 3;
    const total = opts.total ?? 30;
    const o = await pool.query<{ id: string }>(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount,
         delivery_fee_amount, grand_total_amount, delivery_address, placed_at, delivery_type, delivery_date, delivery_choice)
       VALUES ($1,$2,'paid',$3,0,$4,'{"recipientName":"Ada Lovelace"}'::jsonb,
               now() - make_interval(mins => $5), 'effy', current_date + 1, 'next') RETURNING id`,
      [CUST, opts.number, total, total, opts.minutesAgo ?? 10],
    );
    const orderId = o.rows[0]!.id;
    const productId = opts.productId ?? (await product({ name: `P-${opts.number}`, shop }));
    await pool.query(
      `INSERT INTO public.order_item (order_id, product_id, variant_id, shop_id, product_name, unit_price_amount, quantity, line_subtotal_amount, shop_unit_price_amount, shop_line_subtotal_amount) VALUES ($1, $2, (SELECT v.id FROM public.product_variant v WHERE v.product_id = ($2)::uuid ORDER BY v.position LIMIT 1), $3, 'Milk', 10, $4, $5, 10, $5)`,
      [orderId, productId, shop, qty, qty * 10],
    );
    const f = await pool.query<{ id: string }>(
      `INSERT INTO public.shop_fulfillment (order_id, shop_id, status, item_count, subtotal_amount)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [orderId, shop, opts.status ?? "received", qty, qty * 10],
    );
    return { orderId, fulfillmentId: f.rows[0]!.id };
  }

  describe("the backlog (FR-006 — the one value everything else quotes)", () => {
    it("counts awaiting-pick portions and THIS shop's units on them", async () => {
      await paidOrder({ number: "EFY-1", status: "pending", qty: 4 });
      await paidOrder({ number: "EFY-2", status: "received", qty: 7 });
      await paidOrder({ number: "EFY-3", status: "picking", qty: 5 });
      await paidOrder({ number: "EFY-4", status: "ready_for_pickup", qty: 2 });

      const backlog = await readBacklog(SHOP);
      expect(backlog.awaitingPick.orders).toBe(2);
      expect(backlog.awaitingPick.units).toBe(11);
      expect(backlog.readyForPickup).toBe(1);
    });

    it("⚠ never counts another shop's portion or another shop's lines", async () => {
      await paidOrder({ number: "EFY-5", status: "received", qty: 3 });
      await paidOrder({ number: "EFY-6", status: "received", qty: 9, shop: OTHER_SHOP });

      const mine = await readBacklog(SHOP);
      const theirs = await readBacklog(OTHER_SHOP);
      expect(mine.awaitingPick).toMatchObject({ orders: 1, units: 3 });
      expect(theirs.awaitingPick).toMatchObject({ orders: 1, units: 9 });
    });

    it("reports the oldest waiting order as an instant, and null when nothing waits", async () => {
      const empty = await readBacklog(SHOP);
      expect(empty.awaitingPick.oldestPaidAt).toBeNull();

      await paidOrder({ number: "EFY-7", status: "received", minutesAgo: 192 });
      await paidOrder({ number: "EFY-8", status: "received", minutesAgo: 5 });
      const backlog = await readBacklog(SHOP);
      const ageMinutes = (Date.now() - backlog.awaitingPick.oldestPaidAt!.getTime()) / 60_000;
      expect(ageMinutes).toBeGreaterThan(190);
      expect(ageMinutes).toBeLessThan(195);
    });

    it("counts low stock with the SHARED rule: zero always, threshold when one is set", async () => {
      await product({ name: "Empty", onHand: 0 });
      await product({ name: "Thin", onHand: 3, threshold: 5 });
      await product({ name: "Fine", onHand: 40, threshold: 5 });
      await product({ name: "No opinion", onHand: 2 });
      await product({ name: "Untracked", onHand: 0, tracked: false });
      await product({ name: "Archived", onHand: 0, status: "archived" });

      const backlog = await readBacklog(SHOP);
      expect(backlog.lowStock).toEqual({ skus: 2, outOfStock: 1 });
    });
  });

  describe("stock attention", () => {
    it("carries real demand and derives cover from it", async () => {
      const id = await product({ name: "Stoneware mug", onHand: 3, threshold: 5 });
      await pool.query(
        `INSERT INTO public.stock_movement (product_id, variant_id, shop_id, quantity_delta, quantity_before,
           quantity_after, reason, actor_kind)
         VALUES ($1,(SELECT id FROM public.product_variant WHERE product_id = $1),$2,-7,10,3,'order_paid','system')`,
        [id, SHOP],
      );

      const [row] = await readStockAttention(SHOP, 8);
      expect(row).toMatchObject({ name: "Stoneware mug", onHand: 3, soldLast7Days: 7, severity: "low" });
      // 7 units in 7 days = 1/day against 3 on hand.
      expect(row!.daysOfCover).toBe(3);
    });

    it("⚠ leaves cover NULL when nothing sold — zero would read as 'act now'", async () => {
      await product({ name: "Slow mover", onHand: 2, threshold: 5 });
      const [row] = await readStockAttention(SHOP, 8);
      expect(row!.soldLast7Days).toBe(0);
      expect(row!.daysOfCover).toBeNull();
    });

    it("ignores movements that are not sales, and sales older than a week", async () => {
      const id = await product({ name: "Wrap set", onHand: 0 });
      await pool.query(
        `INSERT INTO public.stock_movement (product_id, variant_id, shop_id, quantity_delta, quantity_before,
           quantity_after, reason, actor_kind, created_at) VALUES
          ($1,(SELECT id FROM public.product_variant WHERE product_id = $1),$2,-4,10,6,'damage','shop', now()),
          ($1,(SELECT id FROM public.product_variant WHERE product_id = $1),$2,-9,6,0,'order_paid','system', now() - interval '20 days'),
          ($1,(SELECT id FROM public.product_variant WHERE product_id = $1),$2,-2,2,0,'order_paid','system', now() - interval '2 days')`,
        [id, SHOP],
      );
      const [row] = await readStockAttention(SHOP, 8);
      // A write-off is not demand, and last month's sales are not this week's.
      expect(row!.soldLast7Days).toBe(2);
    });

    it("puts empty shelves above thin ones", async () => {
      await product({ name: "Thin", onHand: 2, threshold: 9 });
      await product({ name: "Empty", onHand: 0 });
      const rows = await readStockAttention(SHOP, 8);
      expect(rows.map((r) => r.name)).toEqual(["Empty", "Thin"]);
    });
  });

  describe("today's events", () => {
    const kinds = async () => (await readTodayEvents(SHOP)).map((e) => e.kind);

    it("says what came in, newest first, with this shop's units and who takes it", async () => {
      await paidOrder({ number: "EFY-OLD", minutesAgo: 1, qty: 2 });
      await paidOrder({ number: "EFY-NEW", minutesAgo: 0, qty: 6 });
      const [first, second] = await readTodayEvents(SHOP);
      expect(first).toMatchObject({ kind: "came_in", orderNumber: "EFY-NEW", itemCount: 6 });
      expect(second).toMatchObject({ kind: "came_in", orderNumber: "EFY-OLD" });
    });

    it("reads the shop's own steps, and a reopened pick is not a new start", async () => {
      const { fulfillmentId } = await paidOrder({ number: "EFY-STEP", minutesAgo: 1 });
      await pool.query(
        `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, from_status, to_status, occurred_at) VALUES
           ($1,'state_changed','received','picking', now()),
           ($1,'state_changed','picking','ready_for_pickup', now() + interval '1 second'),
           ($1,'state_changed','ready_for_pickup','picking', now() + interval '2 seconds'),
           ($1,'item_gathered',NULL,NULL, now() + interval '3 seconds')`,
        [fulfillmentId],
      );
      expect(await kinds()).toEqual(["ready", "picking", "came_in"]);
    });

    it("⚠ reads a driver's collection from the hand-over: one event per hand-over, not per bag or order", async () => {
      const a = await paidOrder({ number: "EFY-A", minutesAgo: 1 });
      const b = await paidOrder({ number: "EFY-B", minutesAgo: 1 });
      const c = await paidOrder({ number: "EFY-C", minutesAgo: 1 });
      const hand = (change: string, id: string, n: number) =>
        pool.query(
          `WITH bag AS (
             INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone)
             VALUES ($2, public.new_package_code(), $3, 'ambient') RETURNING id)
           INSERT INTO public.package_handover (shop_fulfillment_id, step, handover_method, change_id, parcel_id, actor_kind, admin_sub)
           SELECT $2, 'courier_handover', 'manual', $1, bag.id, 'admin_staff', 'sub-admin' FROM bag`,
          [change, id, n],
        );
      const one = "11111111-aaaa-4aaa-8aaa-111111111111";
      const two = "22222222-bbbb-4bbb-8bbb-222222222222";
      await hand(one, a.fulfillmentId, 1);
      await hand(one, a.fulfillmentId, 2);
      await hand(one, b.fulfillmentId, 1);
      await hand(two, c.fulfillmentId, 1);
      const handed = (await readTodayEvents(SHOP)).filter((e) => e.kind === "collected");
      expect(handed.map((e) => (e.kind === "collected" ? [e.orders, e.orderNumber] : null)).sort()).toEqual([[1, "EFY-C"], [2, null]].sort());
    });

    it("says when a size sold out or came back, and not for every sale", async () => {
      const id = await product({ name: "Rice", onHand: 0 });
      const move = (before: number, after: number) =>
        pool.query(
          `INSERT INTO public.stock_movement (product_id, variant_id, shop_id, quantity_delta, quantity_before, quantity_after, reason, actor_kind)
           SELECT v.product_id, v.id, v.shop_id, $2::int - $1::int, $1, $2, 'correction', 'shop' FROM public.product_variant v WHERE v.product_id = $3`,
          [before, after, id],
        );
      await move(5, 3);
      await move(3, 0);
      await move(0, 8);
      const events = await readTodayEvents(SHOP);
      expect(events.map((e) => e.kind).sort()).toEqual(["restocked", "sold_out"]);
      expect(events[0]).toMatchObject({ name: "Rice" });
    });

    it("never shows an unpaid order, another shop's, or yesterday's", async () => {
      await pool.query(
        `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount,
           delivery_fee_amount, grand_total_amount, delivery_address, delivery_type, delivery_date, delivery_choice)
         VALUES ($1,'EFY-UNPAID','pending_payment',10,0,10,'{"recipientName":"X"}'::jsonb, 'effy', current_date + 1, 'next')`,
        [CUST],
      );
      await paidOrder({ number: "EFY-THEIRS", shop: OTHER_SHOP, minutesAgo: 0 });
      await paidOrder({ number: "EFY-AGO", minutesAgo: 60 * 30 });
      expect(await readTodayEvents(SHOP)).toEqual([]);
    });

    it("stops at the limit", async () => {
      for (let i = 0; i < 3; i++) await paidOrder({ number: `EFY-${i}`, minutesAgo: 0 });
      expect(await readTodayEvents(SHOP, 2)).toHaveLength(2);
    });
  });

  describe("yesterday and the usual rhythm, from the rollup", () => {
    const hour = (shop: string, daysAgo: number, orders: number, gross = 100, refunds = 0) =>
      pool.query(
        `INSERT INTO public.shop_sales_hour (shop_id, bucket_start, gross_goods, refunds, orders)
         VALUES ($1, date_trunc('day', now() AT TIME ZONE 'Australia/Melbourne') AT TIME ZONE 'Australia/Melbourne'
                     - make_interval(days => $2) + interval '11 hours', $3, $4, $5)`,
        [shop, daysAgo, gross, refunds, orders],
      );

    it("closes yesterday as goods less refunds, for this shop only", async () => {
      await hour(SHOP, 1, 5, 200, 30);
      await hour(SHOP, 2, 9, 900);
      await hour(OTHER_SHOP, 1, 7, 700);
      expect(await readYesterday(SHOP)).toEqual({ orders: 5, revenue: "170.00" });
    });

    it("is null when yesterday sold nothing", async () => {
      await hour(SHOP, 2, 9);
      expect(await readYesterday(SHOP)).toBeNull();
    });

    it("reads only this weekday, from past weeks, and counts the days behind it", async () => {
      await hour(SHOP, 7, 4);
      await hour(SHOP, 14, 6);
      await hour(SHOP, 3, 50); // another weekday
      await hour(SHOP, 35, 50); // too long ago
      expect(await readRhythm(SHOP)).toMatchObject({ days: 2 });
      expect((await readRhythm(SHOP)).hours.reduce((n, h) => n + h.orders, 0)).toBe(10);
    });
  });

  describe("the shop's clock", () => {
    it("returns the shop's zone, and refuses an unrecognised one rather than shifting the day", async () => {
      const ok = await readClock(SHOP);
      expect(ok.timezone).toBe("Australia/Melbourne");

      await pool.query(`UPDATE public.shop SET timezone = 'Mars/Olympus' WHERE id = $1`, [SHOP]);
      const bad = await readClock(SHOP);
      expect(bad.timezone).toBeNull();
      expect(bad.rawTimezone).toBe("Mars/Olympus");
    });
  });
});
