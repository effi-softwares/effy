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

import { GATHER_COLLECTION } from "../planner/sql";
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
  let realDriverId: string;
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
    await q(LISTED_POSTCODE_FIXTURE_SQL, [null, DEMO_POSTCODE]);
    await q(`UPDATE public.delivery_zone_postcode SET review_only = true WHERE postcode = $1`, [DEMO_POSTCODE]);
    await tx(async (c) => {
      await ensureReviewShop(c, "apple");
      await ensureReviewShop(c, "google");
    });
    customerId = await addCustomer("apple-customer");
    driverId = await addDriver("apple-driver-1");
    googleCustomerId = await addCustomer("google-customer");
    googleDriverId = await addDriver("google-driver-1");
    // A real driver cleared everywhere and on duty: must never see demo work.
    realDriverId = (await q(`INSERT INTO public.driver (cognito_sub, name, work_email, status) VALUES ('real-sub', 'Real', 'real@example.test', 'active') RETURNING id::text AS id`)).rows[0].id;
    await q(`INSERT INTO public.driver_duty_session (driver_id) VALUES ($1)`, [realDriverId]);
    await q(`INSERT INTO public.driver_zone_capability (driver_id, function, zone_id) VALUES ($1, 'collection', NULL), ($1, 'delivery', NULL)`, [realDriverId]);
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

  it("coverage: the demo postcode is Effy's for a review customer only", async () => {
    expect((await q(`SELECT kind FROM public.coverage_for_postcode($1)`, [DEMO_POSTCODE])).rows[0].kind).toBe("none");
    expect((await q(`SELECT kind FROM public.coverage_for_postcode($1, true)`, [DEMO_POSTCODE])).rows[0].kind).toBe("effy");
  });

  it("builds demo work: three orders at the set's own demo shop, a chilled one, one in two bags, a collection round open now", async () => {
    expect(await demoPass(new Date())).toBeGreaterThan(0);
    const appleShop = await shopOf("apple");
    const set = (await q(`SELECT * FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0];
    expect(set).toBeTruthy();
    const round = (await q(
      `SELECT dr.driver_id::text AS driver, dr.kind, public.round_opens_at(dr.kind, dr.deadline_at, dr.window_start_at) <= now() AS open
         FROM public.driver_round dr WHERE dr.id = $1`, [set.collection_round_id])).rows[0];
    expect(round).toMatchObject({ driver: driverId, kind: "collection", open: true });
    const pkgs = (await q(
      `SELECT sf.id, o.review, o.customer_id::text AS customer, sf.shop_id::text AS shop,
              (SELECT count(*) FROM public.package_parcel p WHERE p.shop_fulfillment_id = sf.id AND p.voided_at IS NULL)::int AS bags,
              EXISTS (SELECT 1 FROM public.order_item oi WHERE oi.order_id = o.id AND oi.storage_class = 'chilled') AS chilled
         FROM public.round_package rp JOIN public.round_stop rs ON rs.id = rp.stop_id
         JOIN public.shop_fulfillment sf ON sf.id = rp.shop_fulfillment_id JOIN public."order" o ON o.id = sf.order_id
        WHERE rs.round_id = $1`, [set.collection_round_id])).rows;
    expect(pkgs).toHaveLength(3);
    expect(pkgs.every((p) => p.review === "demo_work" && p.customer === customerId && p.shop === appleShop)).toBe(true);
    expect(pkgs.some((p) => p.chilled)).toBe(true);
    expect(pkgs.some((p) => p.bags === 2)).toBe(true);
    // No slot booking, no receipt: no window's room taken, nothing sent to the customer.
    expect((await q(`SELECT count(*)::int AS n FROM public.delivery_slot_booking`)).rows[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.receipt_dispatch`)).rows[0].n).toBe(0);
  });

  it("never mixes the two sets: the other set's driver works at its own shop, for its own customer, to its own people", async () => {
    const googleShop = await shopOf("google");
    const rows = (await q(
      `SELECT ra.set_key, sf.shop_id::text AS shop, o.customer_id::text AS customer, o.delivery_address->>'recipientName' AS recipient
         FROM public.review_demo_set s
         JOIN public.review_account ra ON ra.driver_id = s.driver_id
         JOIN public.round_stop rs ON rs.round_id = s.collection_round_id
         JOIN public.round_package rp ON rp.stop_id = rs.id
         JOIN public.shop_fulfillment sf ON sf.id = rp.shop_fulfillment_id
         JOIN public."order" o ON o.id = sf.order_id
        WHERE s.ended_at IS NULL`)).rows;
    const google = rows.filter((r) => r.set_key === "google");
    expect(google).toHaveLength(3);
    expect(google.every((r) => r.shop === googleShop && r.customer === googleCustomerId)).toBe(true);
    expect(google.map((r) => r.recipient).sort()).toEqual(REVIEW_SETS.google.recipients.map((r) => r.name).sort());
    const apple = rows.filter((r) => r.set_key === "apple");
    expect(apple.every((r) => r.shop !== googleShop && r.customer === customerId)).toBe(true);
    expect(apple.map((r) => r.recipient).sort()).toEqual(REVIEW_SETS.apple.recipients.map((r) => r.name).sort());
    // Each driver's round is theirs alone.
    expect((await q(`SELECT DISTINCT driver_id::text AS d FROM public.driver_round WHERE status IN ('planned', 'in_progress') ORDER BY 1`)).rows.map((r) => r.d).sort())
      .toEqual([driverId, googleDriverId].sort());
  });

  it("one set switched off makes nothing new for it, and leaves the other set alone", async () => {
    await tx((c) => setAccessOff(c, "google", "admin-sub"));
    const open = (await q(`SELECT id::text AS id FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [googleDriverId])).rows[0];
    await q(`UPDATE public.driver_round SET status = 'cancelled' WHERE id = (SELECT collection_round_id FROM public.review_demo_set WHERE id = $1)`, [open.id]);
    await q(`UPDATE public.review_demo_set SET ended_at = now(), end_reason = 'reset' WHERE id = $1`, [open.id]);
    await demoPass(new Date());
    expect((await q(`SELECT count(*)::int AS n FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [googleDriverId])).rows[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0].n).toBe(1);
  });

  it("keeps demo work from every real reader: planning, the review customer's own orders", async () => {
    const gathered = (await q(GATHER_COLLECTION, [null])).rows.map((r) => r.package_id);
    const demo = (await q(`SELECT sf.id FROM public.shop_fulfillment sf JOIN public.shop s ON s.id = sf.shop_id WHERE s.is_demo`)).rows.map((r) => r.id);
    expect(gathered.filter((id) => demo.includes(id))).toEqual([]);
    const realOnes = (await q(`SELECT count(*)::int AS n FROM public."order" o WHERE ${realOrderSql("o")}`)).rows[0].n;
    expect(realOnes).toBe(0);
    const shownToCustomer = (await q(`SELECT count(*)::int AS n FROM public."order" o WHERE o.customer_id = $1 AND ${notDemoWorkSql("o")}`, [customerId])).rows[0].n;
    expect(shownToCustomer).toBe(0);
    const realPackages = (await q(`SELECT count(*)::int AS n FROM public.shop_fulfillment sf WHERE ${realPackageSql("sf.shop_id")}`)).rows[0].n;
    expect(realPackages).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.driver_round WHERE driver_id = $1`, [realDriverId])).rows[0].n).toBe(0);
  });

  it("once every parcel is picked up, the same driver gets the delivery round, open now", async () => {
    const set = (await q(`SELECT * FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0];
    await q(`UPDATE public.round_package rp SET state = 'picked_up' FROM public.round_stop rs
              WHERE rs.id = rp.stop_id AND rs.round_id = $1 AND rs.kind = 'shop_pickup'`, [set.collection_round_id]);
    await demoPass(new Date());
    const after = (await q(`SELECT * FROM public.review_demo_set WHERE id = $1`, [set.id])).rows[0];
    expect(after.delivery_round_id).toBeTruthy();
    const round = (await q(
      `SELECT dr.driver_id::text AS driver, public.round_opens_at(dr.kind, dr.deadline_at, dr.window_start_at) <= now() AS open,
              (SELECT count(*)::int FROM public.round_stop rs WHERE rs.round_id = dr.id AND rs.kind = 'customer_drop') AS drops
         FROM public.driver_round dr WHERE dr.id = $1`, [after.delivery_round_id])).rows[0];
    expect(round).toEqual({ driver: driverId, open: true, drops: 3 });
  });

  it("keeps a demo round's due time ahead, and replaces an idle set", async () => {
    const set = (await q(`SELECT * FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0];
    await q(`UPDATE public.driver_round SET deadline_at = now() - interval '1 hour' WHERE id = $1`, [set.delivery_round_id]);
    await demoPass(new Date());
    expect((await q(`SELECT deadline_at > now() AS ahead FROM public.driver_round WHERE id = $1`, [set.delivery_round_id])).rows[0].ahead).toBe(true);
    await q(`UPDATE public.driver_round SET updated_at = now() - interval '13 hours' WHERE id IN ($1, $2)`, [set.collection_round_id, set.delivery_round_id]);
    await q(`UPDATE public.review_demo_set SET last_touched_at = now() - interval '13 hours', created_at = now() - interval '13 hours' WHERE id = $1`, [set.id]);
    await demoPass(new Date());
    const old = (await q(`SELECT end_reason FROM public.review_demo_set WHERE id = $1`, [set.id])).rows[0];
    expect(old.end_reason).toBe("idle");
    expect((await q(`SELECT status FROM public.driver_round WHERE id = $1`, [set.delivery_round_id])).rows[0].status).toBe("cancelled");
    expect((await q(`SELECT count(*)::int AS n FROM public.review_demo_set WHERE driver_id = $1 AND ended_at IS NULL`, [driverId])).rows[0].n).toBe(1);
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
  });

  it("a review order finalizes with no package, spends its points, and is cancelled with them returned", async () => {
    const orderId = (await q(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address,
                                   delivery_type, delivery_type_reason, delivery_promise, points_used, points_cents_per_point,
                                   points_value_amount, review)
       VALUES ($1, 'EFY-RVW001', 'pending_payment', 12, 12, '{}'::jsonb, 'effy', 'in_coverage', 'day', 1200, 1, 12, 'order')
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
