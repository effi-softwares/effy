import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 135 US2-US4 against real Postgres: a driver works a planned route - every bag scanned at each pickup (or reported
 * missing, which takes its order off), drops delivered with proof (bags handed over once, SC-006), a drop failed (an
 * attempt, the bags back on a return stop, the customer told; at the limit the order is marked could-not-deliver, SC-008);
 * repeats change nothing; duty can't end with bags on board; location is kept on duty only.
 */
vi.mock("@effy/edge-shared/live", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared/live")),
  announce: async () => undefined,
  announceDispatch: async () => undefined,
}));

import { melbourneDate } from "@effy/shared-types";
import { endDuty, RouteUnfinishedError, transactorFor, type Transactor } from "@effy/edge-shared";
import { ParcelsUnaccounted } from "@effy/edge-shared/labels";
import { arrive, deliver, ensureRuns, fail, pickup, planRun, recordLocation, StepRefusal } from "@effy/edge-shared/routing";
import {
  effyInstant, migrationSql, seedDriver, seedOrder, seedPlace, seedRoutingSettings, seedWarehouse,
  type SeededDriver, type SeededOrder,
} from "@effy/edge-shared/testing";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
const today = melbourneDate(new Date());
const q = async <T = any>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];
const uuid = () => crypto.randomUUID();
const read = (code: string) => ({ clientReadId: uuid(), raw: `EFY1:${code}`, method: "scan", outcome: "accepted", deviceAt: new Date().toISOString() });
const refusal = async (p: Promise<unknown>) => {
  const e = await p.then((r) => (r as { unaccounted?: unknown } | null)?.unaccounted ?? null, (x: unknown) => x);
  if (e instanceof StepRefusal) return e.code;
  if (e instanceof ParcelsUnaccounted) return "parcels_unaccounted";
  if (e instanceof RouteUnfinishedError) return "route_unfinished";
  throw e ?? new Error("expected a refusal");
};

let north: string;
let south: string;
let drv: SeededDriver;

async function planToday(): Promise<{ routeId: string; stops: Array<{ id: string; kind: string; shop_id: string | null; order_id: string | null }> }> {
  const run = await transact(async (tx) => {
    await ensureRuns(tx, today, ["13:00"]);
    const id = (await tx.query<{ id: string }>(`SELECT id::text FROM public.delivery_run WHERE run_date = $1 AND run_time = '13:00'`, [today])).rows[0]!.id;
    await planRun(tx, id, effyInstant(today, "13:00"), null);
    return id;
  });
  void run;
  const [route] = await q<{ id: string }>(`SELECT id::text FROM public.route WHERE driver_id = $1`, [drv.id]);
  const stops = await q(`SELECT id::text, kind, shop_id::text, order_id::text FROM public.route_stop WHERE route_id = $1 ORDER BY seq`, [route!.id]);
  return { routeId: route!.id, stops };
}

const pickupStop = (stops: Array<{ id: string; kind: string; shop_id: string | null }>, shop: string) => stops.find((s) => s.kind === "pickup" && s.shop_id === shop)!.id;
const dropStop = (stops: Array<{ id: string; kind: string; order_id: string | null }>, order: SeededOrder) => stops.find((s) => s.kind === "drop" && s.order_id === order.orderId)!.id;
const statusOf = async (pkgId: string) => (await q(`SELECT status FROM public.shop_fulfillment WHERE id = $1`, [pkgId]))[0].status;
const photo = (stopId: string) => `proof/${stopId}/${"a".repeat(32)}.jpg`;

d("135 - a driver works a route", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    await pool.query(migrationSql());
    transact = transactorFor(pool);
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE public.notification_delivery, public.notification, public.delivery_attempt, public.delivery_proof,
                        public.package_handover, public.label_read, public.route_stop, public.route, public.delivery_run_waiting,
                        public.delivery_run, public.driver_location, public.vehicle_holding, public.vehicle, public.driver_duty_session,
                        public.driver, public.package_parcel, public.fulfillment_event, public.shop_fulfillment, public.shop_staff,
                        public.order_delivery_day_change, public."order", public.customer, public.shop, public.locality,
                        public.delivery_settings CASCADE`);
    await seedRoutingSettings(pool);
    north = await seedWarehouse(pool, "Effy Warehouse North", -37.78, 144.96);
    south = await seedWarehouse(pool, "Effy Warehouse South", -37.86, 144.98);
    await seedPlace(pool, "3121", -37.82, 145.0);
    await seedPlace(pool, "3141", -37.84, 144.99);
    drv = await seedDriver(pool, { name: "Ari" });
  });

  it("picks up every bag, then delivers with proof: hand-overs once, packages With driver then Delivered (SC-006)", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north, bags: 2 }, { shopId: south }] });
    const { stops, routeId } = await planToday();
    const [n, s] = [o.packages.find((p) => p.shopId === north)!, o.packages.find((p) => p.shopId === south)!];

    // Deliver before the pickups: refused.
    const drop = dropStop(stops, o);
    expect(await refusal(transact((tx) => deliver(tx, { driverId: drv.id, stopId: drop, changeId: uuid(), proof: { method: "contactless" } })))).toBe("pickups_first");

    await transact((tx) => arrive(tx, { driverId: drv.id, stopId: pickupStop(stops, north) }));
    expect((await q(`SELECT status FROM public.route WHERE id = $1`, [routeId]))[0].status).toBe("started");
    // One bag scanned, one unaccounted: refused, the read kept.
    expect(await refusal(transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, north), changeId: uuid(), reads: [read(n.bags[0]!.code)], missing: [] })))).toBe("parcels_unaccounted");
    // A bag of the other warehouse is not this stop's.
    const changeId = uuid();
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, north), changeId, reads: [read(n.bags[1]!.code), read(s.bags[0]!.code)], missing: [] }));
    expect((await q(`SELECT server_outcome FROM public.label_read WHERE raw = $1`, [`EFY1:${s.bags[0]!.code}`]))[0].server_outcome).toBe("belongs_elsewhere");
    expect(await statusOf(n.id)).toBe("with_driver");
    // A repeat of the same step changes nothing.
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, north), changeId, reads: [], missing: [] }));
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, south), changeId: uuid(), reads: [read(s.bags[0]!.code)], missing: [] }));
    expect(await statusOf(s.id)).toBe("with_driver");
    expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = $1`, [o.customerSub])).toEqual([{ type: "order_out_for_delivery" }]);

    const deliverId = uuid();
    await transact((tx) => deliver(tx, { driverId: drv.id, stopId: drop, changeId: deliverId, proof: { method: "photo", mediaKey: photo(drop) } }));
    await transact((tx) => deliver(tx, { driverId: drv.id, stopId: drop, changeId: deliverId, proof: { method: "photo", mediaKey: photo(drop) } }));
    expect(await statusOf(n.id)).toBe("delivered");
    expect(await statusOf(s.id)).toBe("delivered");
    const handovers = await q<{ step: string; n: number }>(`SELECT step, count(*)::int AS n FROM public.package_handover GROUP BY step ORDER BY step`);
    expect(handovers).toEqual([{ step: "deliver", n: 3 }, { step: "pickup", n: 3 }]);
    expect(await q(`SELECT method FROM public.delivery_proof`)).toEqual([{ method: "photo" }]);
    expect((await q(`SELECT status FROM public.route WHERE id = $1`, [routeId]))[0].status).toBe("finished");
  });

  it("a bag missing at pickup takes its order off: earlier bags go back on a return stop, the warehouse is told", async () => {
    const staff = (await q(`INSERT INTO public.shop_staff (shop_id, cognito_sub, email) VALUES ($1, 'staff-s', 's@effyshopping.com') RETURNING id`, [south]))[0];
    void staff;
    const mixed = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }, { shopId: south }] });
    const other = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: north }] });
    const { stops, routeId } = await planToday();
    const order = stops.filter((s) => s.kind === "pickup").map((s) => s.shop_id);
    const [first, second] = order[0] === north ? [north, south] : [south, north];
    const pkgAt = (o: SeededOrder, shop: string) => o.packages.find((p) => p.shopId === shop);
    // Pick up everything at the first warehouse.
    const firstBags = [mixed, other].flatMap((o) => pkgAt(o, first)?.bags ?? []);
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, first), changeId: uuid(), reads: firstBags.map((b) => read(b.code)), missing: [] }));
    // At the second, the mixed order's bag is not there.
    const missingBag = pkgAt(mixed, second)!.bags[0]!;
    const secondBags = [other].flatMap((o) => pkgAt(o, second)?.bags ?? []);
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, second), changeId: uuid(), reads: secondBags.map((b) => read(b.code)), missing: [{ parcelId: missingBag.id, reason: "not_found" }] }));
    expect(await statusOf(pkgAt(mixed, second)!.id)).toBe("picking");
    expect(await statusOf(pkgAt(mixed, first)!.id)).toBe("returning");
    expect((await q(`SELECT status, removed_reason FROM public.route_stop WHERE route_id = $1 AND order_id = $2`, [routeId, mixed.orderId]))[0])
      .toEqual({ status: "removed", removed_reason: "bag_missing" });
    expect(await q(`SELECT shop_id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'return'`, [routeId])).toEqual([{ shop_id: first }]);
    expect(await q(`SELECT detail FROM public.fulfillment_event WHERE event_type = 'bag_missing'`)).toEqual([{ detail: "not_found" }]);
    if (second === south) expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = 'staff-s'`)).toEqual([{ type: "shop_bag_missing" }]);
    // Not an attempt.
    expect(await q(`SELECT 1 FROM public.delivery_attempt`)).toHaveLength(0);
  });

  it("a failed drop: one attempt, bags back on a return stop, the customer told; twenty repeats change nothing (SC-008)", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const { stops, routeId } = await planToday();
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, north), changeId: uuid(), reads: [read(o.packages[0]!.bags[0]!.code)], missing: [] }));
    const drop = dropStop(stops, o);
    expect(await refusal(transact((tx) => fail(tx, { driverId: drv.id, stopId: drop, changeId: uuid(), reason: "nobody_home" })))).toBe("photo_required");
    expect(await refusal(transact((tx) => fail(tx, { driverId: drv.id, stopId: drop, changeId: uuid(), reason: "other" })))).toBe("note_required");
    const changeId = uuid();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => transact((tx) => fail(tx, { driverId: drv.id, stopId: drop, changeId, reason: "nobody_home", photoKey: photo(drop) }))),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
    expect(await q(`SELECT reason FROM public.delivery_attempt`)).toEqual([{ reason: "nobody_home" }]);
    expect(await statusOf(o.packages[0]!.id)).toBe("returning");
    expect(await q(`SELECT kind, shop_id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'return'`, [routeId])).toEqual([{ kind: "return", shop_id: north }]);
    expect((await q(`SELECT type FROM public.notification WHERE recipient_sub = $1 ORDER BY created_at`, [o.customerSub])).map((r) => r.type))
      .toEqual(["order_out_for_delivery", "order_delivery_failed"]);
    // Bags on board: no going off duty.
    expect(await refusal(transact((tx) => endDuty(tx, { driverId: drv.id })))).toBe("route_unfinished");
  });

  it("at the attempts limit the order is marked could-not-deliver and the customer is not told it will be retried", async () => {
    await seedRoutingSettings(pool, { attemptsLimit: 1 });
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const { stops } = await planToday();
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: pickupStop(stops, north), changeId: uuid(), reads: [read(o.packages[0]!.bags[0]!.code)], missing: [] }));
    const drop = dropStop(stops, o);
    const out = await transact((tx) => fail(tx, { driverId: drv.id, stopId: drop, changeId: uuid(), reason: "wrong_address", photoKey: photo(drop) }));
    expect(out.attempt).toMatchObject({ count: 1, couldNotDeliver: true });
    expect((await q(`SELECT could_not_deliver_at IS NOT NULL AS cnd FROM public."order" WHERE id = $1`, [o.orderId]))[0].cnd).toBe(true);
    expect((await q(`SELECT type FROM public.notification WHERE recipient_sub = $1`, [o.customerSub])).map((r) => r.type)).toEqual(["order_out_for_delivery"]);
  });

  it("going off duty with a route not yet started gives it back; location is kept on duty only and forgotten at the end", async () => {
    await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const { routeId } = await planToday();
    expect(await transact((tx) => recordLocation(tx, drv.id, { lat: -37.8, lng: 144.9 }))).toBe(true);
    expect(await transact((tx) => endDuty(tx, { driverId: drv.id }))).toBe(drv.id);
    expect(await q(`SELECT 1 FROM public.route WHERE id = $1`, [routeId])).toHaveLength(0);
    expect(await q(`SELECT 1 FROM public.driver_location`)).toHaveLength(0);
    expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = $1 ORDER BY created_at`, [drv.sub])).toEqual([{ type: "route_assigned" }, { type: "route_withdrawn" }]);
    // Off duty: a reported location is not kept.
    expect(await transact((tx) => recordLocation(tx, drv.id, { lat: -37.8, lng: 144.9 }))).toBe(false);
  });
});
