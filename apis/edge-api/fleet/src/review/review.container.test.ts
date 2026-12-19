import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { REVIEW_POINTS_TARGET, REVIEW_SETS, reviewAccount, type ReviewSlot } from "@effy/shared-types";

/**
 * 129 against real Postgres on the real migrations: demo work for a review driver (built, kept open, handed a delivery
 * round once picked up, ended and rebuilt), kept from real planning; a review customer's points, address and prepared
 * history; a review order that finalizes with no package and is cancelled with its points returned. Amendment B: two
 * review sets that never meet - each driver's work is at its own set's shop, owned by its own set's customer, and one set
 * switched off stops only its own work.
 */
const holder = vi.hoisted(() => ({ pool: null as Pool | null }));

vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  const transact = async (fn: (c: unknown) => unknown) => {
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
  };
  return {
    ...actual,
    query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
    pooled: { query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]) },
    withTransaction: transact,
  };
});

import { orderStages } from "@effy/edge-shared";
import { LISTED_POSTCODE_FIXTURE_SQL, migrationSql } from "@effy/edge-shared/testing";
import {
  ensureHistory, ensureReviewShop, mark, notDemoWorkSql, realOrderSql, realPackageSql, setAccessOff, setAccessOn, topUpReviewPoints,
} from "@effy/edge-shared/review";
import { createRefundRepository, createRefundService, finalizeSucceeded, type PaymentGateway } from "@effy/edge-shared/payments";
import { hold as holdPoints } from "@effy/edge-shared/points";

import { demoPass } from "./parts";

const RUN = process.env.CONTAINER_TESTS === "1";
const DEMO_POSTCODE = "3999";

const q = (sql: string, params: unknown[] = []) => holder.pool!.query(sql, params as never[]);
async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await holder.pool!.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

/** No card is ever touched: a review order is points only. */
const noCard: PaymentGateway = new Proxy({} as PaymentGateway, {
  get: () => () => {
    throw new Error("the card provider was called for a points-only order");
  },
});

describe.runIf(RUN)("store reviewer access (129, amendment B)", () => {
  let container: StartedPostgreSqlContainer;
  let customerId: string;
  let driverId: string;
  let googleCustomerId: string;
  let googleDriverId: string;
  const shopOf = async (set: "apple" | "google") => (await q(`SELECT id::text AS id FROM public.shop WHERE review_set = $1`, [set])).rows[0].id as string;
  const addCustomer = async (slot: ReviewSlot) => {
    const a = reviewAccount(slot)!;
    return (await q(`INSERT INTO public.customer (cognito_sub, email, given_name, family_name) VALUES ($1, $2, $3, $4) RETURNING id::text AS id`,
      [`sub-${slot}`, a.address, a.givenName, a.familyName])).rows[0].id as string;
  };
  const addDriver = async (slot: ReviewSlot) => {
    const a = reviewAccount(slot)!;
    return (await q(`INSERT INTO public.driver (cognito_sub, name, work_email, status) VALUES ($1, $2, $3, 'active') RETURNING id::text AS id`,
      [`sub-${slot}`, `${a.givenName} ${a.familyName}`, a.address])).rows[0].id as string;
  };
  const refunds = () =>
    createRefundService({ repo: createRefundRepository(holder.pool!, (fn) => tx(fn as never) as never), gateway: noCard, namespace: () => "Test" });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    holder.pool = new Pool({ connectionString: container.getConnectionUri() });
    await holder.pool.query(migrationSql());
    // The seed's two rows (db/seeds/129_review_demo.sql).
    await q(LISTED_POSTCODE_FIXTURE_SQL, [DEMO_POSTCODE]);
    await q(`UPDATE public.delivery_zone_postcode SET review_only = true WHERE postcode = $1`, [DEMO_POSTCODE]);
    // 134: no place data for the review postcode (as in dev) - a demo warehouse then takes Effy's pricing point.
    await q(`INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.826, 144.925, 'test') ON CONFLICT (id) DO NOTHING`);
    await tx(async (c) => {
      await ensureReviewShop(c, "apple");
      await ensureReviewShop(c, "google");
    });
    customerId = await addCustomer("apple-customer");
    driverId = await addDriver("apple-driver-1");
    googleCustomerId = await addCustomer("google-customer");
    googleDriverId = await addDriver("google-driver-1");
    await tx(async (c) => {
      for (const slot of ["apple-customer", "apple-driver-1", "google-customer", "google-driver-1"] as const) await mark(c, slot, "admin-sub");
      const ends = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      await setAccessOn(c, "apple", ends, "admin-sub");
      await setAccessOn(c, "google", ends, "admin-sub");
    });
  }, 300_000);

  afterAll(async () => {
    await holder.pool?.end();
    await container?.stop();
  });

  it("makes each set's demo shop from REVIEW_SETS, once", async () => {
    const shops = (await q(`SELECT review_set, code, name, suburb, is_demo FROM public.shop WHERE review_set IS NOT NULL ORDER BY review_set`)).rows;
    expect(shops).toEqual([
      { review_set: "apple", code: REVIEW_SETS.apple.shop.code, name: REVIEW_SETS.apple.shop.name, suburb: "Kingsmere", is_demo: true },
      { review_set: "google", code: REVIEW_SETS.google.shop.code, name: REVIEW_SETS.google.shop.name, suburb: "Kingsmere", is_demo: true },
    ]);
    expect((await tx((c) => ensureReviewShop(c, "apple")))?.made).toBe(false);
  });

  it("134: a demo warehouse on a postcode with no place data is active at Effy's pricing point", async () => {
    const rows = (await q(
      `SELECT s.status, s.latitude::text AS lat, s.longitude::text AS lng, d.pricing_latitude::text AS plat, d.pricing_longitude::text AS plng
         FROM public.shop s CROSS JOIN public.delivery_settings d WHERE s.review_set IS NOT NULL ORDER BY s.review_set`,
    )).rows;
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ status: "active", lat: r.plat, lng: r.plng });
  });

  it("coverage: the demo postcode is Effy's for a review customer only", async () => {
    expect((await q(`SELECT kind FROM public.coverage_for_postcode($1)`, [DEMO_POSTCODE])).rows[0].kind).toBe("none");
    expect((await q(`SELECT kind FROM public.coverage_for_postcode($1, true)`, [DEMO_POSTCODE])).rows[0].kind).toBe("effy");
  });

  it("135: a review driver without a van gets no demo route; with one, a demo route at their own set's warehouse", async () => {
    expect(await demoPass()).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.route`)).rows[0].n).toBe(0);
    for (const [d, set] of [[driverId, "apple"], [googleDriverId, "google"]] as const) {
      const van = (await q(`INSERT INTO public.vehicle (registration_plate, make, model, body_type, payload_kg, review_set) VALUES ($1, 'Toyota', 'HiAce', 'van', 800, $2) RETURNING id::text`, [`RV-${set}`, set])).rows[0].id;
      await q(`INSERT INTO public.vehicle_holding (vehicle_id, driver_id) VALUES ($1, $2)`, [van, d]);
    }
    expect(await demoPass()).toBe(2);
    const routes = (await q(
      `SELECT r.review_set, r.run_id, d.id::text AS driver, (SELECT s.shop_id::text FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'pickup') AS shop,
              (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop') AS drops
         FROM public.route r JOIN public.driver d ON d.id = r.driver_id ORDER BY r.review_set`,
    )).rows;
    expect(routes).toEqual([
      { review_set: "apple", run_id: null, driver: driverId, shop: await shopOf("apple"), drops: 3 },
      { review_set: "google", run_id: null, driver: googleDriverId, shop: await shopOf("google"), drops: 3 },
    ]);
    // Each drop is the set's own review customer's demo work; nothing reaches a real reader.
    const owners = (await q(
      `SELECT DISTINCT o.customer_id::text AS c, o.review FROM public.route_stop s JOIN public."order" o ON o.id = s.order_id
        JOIN public.route r ON r.id = s.route_id WHERE r.review_set = 'apple'`,
    )).rows;
    expect(owners).toEqual([{ c: customerId, review: "demo_work" }]);
    // A second pass builds nothing more while the route is live.
    expect(await demoPass()).toBe(0);
  });

  it("the two sets never meet: each its own demo shop and accounts; one switched off leaves the other on", async () => {
    expect(await shopOf("apple")).not.toBe(await shopOf("google"));
    const ids = async (set: string) => (await q(
      `SELECT coalesce(driver_id, customer_id)::text AS id FROM public.review_account WHERE slot LIKE $1 || '-%' ORDER BY 1`, [set])).rows.map((r) => r.id);
    expect(await ids("apple")).toEqual([customerId, driverId].sort());
    expect(await ids("google")).toEqual([googleCustomerId, googleDriverId].sort());
    await tx((c) => setAccessOff(c, "google", "admin-sub"));
    const on = async (set: string) => (await q(`SELECT public.review_access_on($1) AS on`, [set])).rows[0].on;
    expect([await on("apple"), await on("google")]).toEqual([true, false]);
  });

  it("tops up points, saves the demo address, and prepares the three orders the customer can see", async () => {
    const now = new Date();
    const { toCancel } = await tx(async (c) => {
      await topUpReviewPoints(c, customerId, now);
      return ensureHistory(c, customerId, now);
    });
    expect(toCancel).toHaveLength(1);
    await refunds().cancel({ orderId: toCancel[0]!, customerId: null, actorKind: "system", actorSub: null });

    const usable = (await q(`SELECT public.points_usable($1, now()) AS n`, [customerId])).rows[0].n;
    expect(Number(usable)).toBe(REVIEW_POINTS_TARGET);
    const saved = (await q(`SELECT label, line1, city FROM public.customer_address WHERE customer_id = $1 AND postal_code = $2`, [customerId, DEMO_POSTCODE])).rows;
    expect(saved).toEqual([{ label: "Home", line1: REVIEW_SETS.apple.customerLine1, city: "Kingsmere" }]);
    const history = (await q(`SELECT id::text AS id, status FROM public."order" WHERE customer_id = $1 AND review = 'history'`, [customerId])).rows;
    expect(history).toHaveLength(3);
    const stages = await orderStages(holder.pool!, history.filter((h) => h.status === "paid").map((h) => h.id));
    expect([...stages.values()].sort()).toEqual(["delivered", "scheduled"]);
    expect(history.filter((h) => h.status === "canceled")).toHaveLength(1);
    // Done twice, nothing doubles.
    const again = await tx((c) => ensureHistory(c, customerId, new Date()));
    expect(again.made).toBe(0);
    // Prepared history is never a real order, and never counts toward a delivery day.
    expect((await q(`SELECT count(*)::int AS n FROM public."order" o WHERE ${realOrderSql("o")}`)).rows[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public."order" o WHERE o.customer_id = $1 AND ${notDemoWorkSql("o")}`, [customerId])).rows[0].n).toBe(3);
    expect((await q(`SELECT count(*)::int AS n FROM public.shop_fulfillment sf WHERE ${realPackageSql("sf.shop_id")}`)).rows[0].n).toBe(0);
  });

  it("a review order finalizes with no package, spends its points, and is cancelled with them returned", async () => {
    const orderId = (await q(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address,
                                   delivery_type, delivery_date, delivery_choice, points_used, points_cents_per_point,
                                   points_value_amount, review)
       VALUES ($1, 'EFY-RVW001', 'pending_payment', 12, 12, '{}'::jsonb, 'effy', current_date + 1, 'next', 1200, 1, 12, 'order')
       RETURNING id::text AS id`, [customerId])).rows[0].id;
    const before = Number((await q(`SELECT public.points_usable($1, now()) AS n`, [customerId])).rows[0].n);
    await tx(async (c) => {
      await holdPoints(c, { customerId, orderId, points: 1200, now: new Date() });
      const out = await finalizeSucceeded(c, orderId);
      expect(out.applied).toBe(true);
      expect(out.shopIds).toEqual([]);
    });
    expect((await q(`SELECT count(*)::int AS n FROM public.shop_fulfillment WHERE order_id = $1`, [orderId])).rows[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.stock_movement WHERE order_id = $1`, [orderId])).rows[0].n).toBe(0);
    expect(Number((await q(`SELECT public.points_usable($1, now()) AS n`, [customerId])).rows[0].n)).toBe(before - 1200);
    expect([...(await orderStages(holder.pool!, [orderId])).values()]).toEqual(["confirmed"]);

    await refunds().cancel({ orderId, customerId: null, actorKind: "system", actorSub: null });
    expect((await q(`SELECT status FROM public."order" WHERE id = $1`, [orderId])).rows[0].status).toBe("canceled");
    expect(Number((await q(`SELECT public.points_usable($1, now()) AS n`, [customerId])).rows[0].n)).toBe(before);
  });
});
