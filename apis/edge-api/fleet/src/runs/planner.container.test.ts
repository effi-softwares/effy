import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 135 US1 against real Postgres on the real migrations: the planner makes a day's runs once, plans each at its time
 * (late after five minutes), once even with two planners; complete orders go on routes and the rest wait with a reason;
 * review drivers and orders are left out; a run left unplanned past midnight is missed and a route never started is
 * released; a later route starts from quarters, a fresh location, or the last stop (SC-001, SC-013, FR-002-FR-005,
 * FR-030a).
 */
vi.mock("@effy/edge-shared/live", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared/live")),
  announce: async () => undefined,
  announceDispatch: async () => undefined,
  announceOrder: async () => undefined,
  announceMoves: async () => undefined,
}));

import { addDays, melbourneDate } from "@effy/shared-types";
import { transactorFor, type Transactor } from "@effy/edge-shared";
import { changeDeliveryDay } from "@effy/edge-shared/delivery";
import {
  effyInstant, migrationSql, seedDriver, seedOrder, seedPlace, seedRoutingSettings, seedWarehouse, routeFixture,
} from "@effy/edge-shared/testing";

import { loadOnDutyDrivers, planDrivers } from "@effy/edge-shared/routing";

import { plannerPass } from "./planner";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
const today = melbourneDate(new Date());
const at = (time: string, day = today) => effyInstant(day, time);
const q = async <T = any>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];

let north: string;
let south: string;

d("135 - the run planner", () => {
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
                        public.delivery_run, public.driver_location, public.review_account, public.vehicle_holding, public.vehicle_check,
                        public.vehicle, public.driver_duty_session, public.driver, public.package_parcel, public.fulfillment_event,
                        public.shop_fulfillment, public.order_delivery_day_change, public."order", public.customer, public.shop,
                        public.locality, public.delivery_settings CASCADE`);
    await seedRoutingSettings(pool);
    north = await seedWarehouse(pool, "Effy Warehouse North", -37.78, 144.96);
    south = await seedWarehouse(pool, "Effy Warehouse South", -37.86, 144.98);
    await seedPlace(pool, "3121", -37.82, 145.0);
    await seedPlace(pool, "3141", -37.84, 144.99);
    await seedPlace(pool, "3056", -37.77, 144.96);
  });

  it("makes today's runs once, plans nothing before its time, and plans at it (FR-002)", async () => {
    const drv = await seedDriver(pool, { name: "Ari" });
    const complete = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }, { shopId: south, status: "returned" }] });
    const waiting = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: north }, { shopId: south, status: "picking" }] });

    await plannerPass(transact, at("12:59"));
    await plannerPass(transact, at("12:59"));
    expect(await q(`SELECT to_char(run_time, 'HH24:MI') AS t, status FROM public.delivery_run ORDER BY run_time`)).toEqual([
      { t: "13:00", status: "scheduled" }, { t: "15:00", status: "scheduled" },
    ]);
    expect(await q(`SELECT 1 FROM public.route`)).toHaveLength(0);

    const pass = await plannerPass(transact, at("13:00"));
    expect(pass.planned).toHaveLength(1);
    const [run] = await q(`SELECT status, late FROM public.delivery_run WHERE run_time = '13:00'`);
    expect(run).toEqual({ status: "planned", late: false });
    const stops = await q(`SELECT s.kind, s.order_id::text AS order_id, s.shop_id::text AS shop_id FROM public.route_stop s
                            JOIN public.route r ON r.id = s.route_id WHERE r.driver_id = $1 ORDER BY s.seq`, [drv.id]);
    expect(stops.map((s) => s.kind)).toEqual(["pickup", "pickup", "drop"]);
    expect(stops[2].order_id).toBe(complete.orderId);
    expect(await q(`SELECT order_id::text, reason FROM public.delivery_run_waiting`)).toEqual([{ order_id: waiting.orderId, reason: "waiting_for_rest" }]);
    expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = $1`, [drv.sub])).toEqual([{ type: "route_assigned" }]);
    // A later pass plans nothing twice.
    await plannerPass(transact, at("13:01"));
    expect(await q(`SELECT 1 FROM public.route`)).toHaveLength(1);
  });

  it("a run planned more than five minutes after its time is late", async () => {
    await seedDriver(pool);
    await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await plannerPass(transact, at("13:07"));
    expect(await q(`SELECT late FROM public.delivery_run WHERE run_time = '13:00'`)).toEqual([{ late: true }]);
  });

  it("two planners at once plan a run once", async () => {
    await seedDriver(pool);
    await seedDriver(pool);
    for (const pc of ["3121", "3141", "3056"]) await seedOrder(pool, { postcode: pc, day: today, packages: [{ shopId: north }] });
    await Promise.all([plannerPass(transact, at("13:00")), plannerPass(transact, at("13:00"))]);
    const drops = await q<{ n: number }>(`SELECT count(*)::int AS n FROM public.route_stop WHERE kind = 'drop'`);
    expect(drops[0]!.n).toBe(3);
    expect(await q(`SELECT status FROM public.delivery_run WHERE run_time = '13:00'`)).toEqual([{ status: "planned" }]);
  });

  it("no driver: every complete order waits for one", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await seedDriver(pool, { onDuty: false });
    await seedDriver(pool, { payloadKg: null });
    await plannerPass(transact, at("13:00"));
    expect(await q(`SELECT order_id::text, reason FROM public.delivery_run_waiting`)).toEqual([{ order_id: o.orderId, reason: "no_driver" }]);
  });

  it("leaves review drivers and review orders out", async () => {
    const reviewer = await seedDriver(pool);
    await q(`INSERT INTO public.review_account (slot, driver_id, marked_by) VALUES ('apple-driver-1', $1, 'test')`, [reviewer.id]);
    await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }], review: "demo_work" });
    const real = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: north }] });
    await plannerPass(transact, at("13:00"));
    expect(await q(`SELECT 1 FROM public.route`)).toHaveLength(0);
    expect(await q(`SELECT order_id::text, reason FROM public.delivery_run_waiting`)).toEqual([{ order_id: real.orderId, reason: "no_driver" }]);
  });

  it("refuses to plan without quarters, and says why", async () => {
    await seedRoutingSettings(pool, { quarters: null });
    await seedDriver(pool);
    await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await plannerPass(transact, at("13:00"));
    expect(await q(`SELECT status, reason FROM public.delivery_run WHERE run_time = '13:00'`)).toEqual([{ status: "could_not_plan", reason: "quarters_not_set" }]);
  });

  it("a day change before pickup takes the order off its route (R7)", async () => {
    const drv = await seedDriver(pool);
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const other = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: north }] });
    await plannerPass(transact, at("13:00"));
    await transact((tx) => changeDeliveryDay(tx, { orderId: o.orderId, toDate: addDays(today, 1), actor: { kind: "staff", sub: "s", reason: "asked" } }));
    const drops = await q(`SELECT order_id::text, status, removed_reason FROM public.route_stop WHERE kind = 'drop' ORDER BY status`);
    expect(drops).toEqual([
      { order_id: other.orderId, status: "pending", removed_reason: null },
      { order_id: o.orderId, status: "removed", removed_reason: "day_changed" },
    ]);
    expect((await q(`SELECT type FROM public.notification WHERE recipient_sub = $1 ORDER BY created_at`, [drv.sub])).map((r) => r.type))
      .toEqual(["route_assigned", "route_changed"]);
  });

  it("a run still waiting at midnight is missed; a route never started is released, its orders back to waiting", async () => {
    const yesterday = addDays(today, -1);
    const drv = await seedDriver(pool);
    await q(`INSERT INTO public.delivery_run (run_date, run_time) VALUES ($1, '15:00')`, [yesterday]);
    const run = (await q(`INSERT INTO public.delivery_run (run_date, run_time, status, planned_at) VALUES ($1, '13:00', 'planned', now()) RETURNING id::text`, [yesterday]))[0].id;
    const o = await seedOrder(pool, { postcode: "3121", day: yesterday, packages: [{ shopId: north }] });
    const route = (await q(
      `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, start_kind, start_latitude, start_longitude, length_km, minutes, grams)
       VALUES ($1, 1, $2, $3, 'quarters', -37.8, 144.9, 5, 30, 100) RETURNING id::text`, [run, drv.id, drv.vanId]))[0].id;
    await q(`INSERT INTO public.route_stop (route_id, seq, kind, order_id) VALUES ($1, 1, 'drop', $2)`, [route, o.orderId]);

    const pass = await plannerPass(transact, at("00:01"));
    expect(pass.missed).toBe(1);
    expect(pass.released).toBe(1);
    expect(await q(`SELECT status, reason FROM public.delivery_run WHERE run_date = $1 AND run_time = '15:00'`, [yesterday])).toEqual([{ status: "could_not_plan", reason: "missed" }]);
    expect(await q(`SELECT 1 FROM public.route WHERE id = $1`, [route])).toHaveLength(0);
    expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = $1`, [drv.sub])).toEqual([{ type: "route_withdrawn" }]);
    // The order missed its day: an exception, its customer told once.
    expect(pass.exceptions.open).toBe(1);
    expect(await q(`SELECT type FROM public.notification WHERE recipient_sub = $1`, [o.customerSub])).toEqual([{ type: "order_running_late" }]);
    await plannerPass(transact, at("00:02"));
    expect(await q(`SELECT 1 FROM public.notification WHERE recipient_sub = $1`, [o.customerSub])).toHaveLength(1);
  });

  it("a later route starts from quarters, a fresh location, or the last stop (SC-013)", async () => {
    const first = await seedDriver(pool, { name: "First" });
    const fresh = await seedDriver(pool, { name: "Fresh" });
    const stale = await seedDriver(pool, { name: "Stale" });
    for (const x of [fresh, stale]) {
      const { routeId } = await routeFixture(pool, x.id, { status: "finished", runTime: "09:00" });
      await q(`INSERT INTO public.route_stop (route_id, seq, kind, shop_id, status, finished_at) VALUES ($1, 1, 'pickup', $2, 'done', now())`, [routeId, south]);
    }
    await q(`INSERT INTO public.driver_location (driver_id, latitude, longitude, recorded_at) VALUES ($1, -37.79, 145.02, $2)`, [fresh.id, at("12:55")]);
    await q(`INSERT INTO public.driver_location (driver_id, latitude, longitude, recorded_at) VALUES ($1, -37.79, 145.02, $2)`, [stale.id, at("12:00")]);
    const drivers = planDrivers(await loadOnDutyDrivers(pool, at("13:00"), today, 15), { lat: -37.826, lng: 144.925 });
    const by = Object.fromEntries(drivers.map((x) => [x.id, x]));
    expect(by[first.id]).toMatchObject({ startKind: "quarters", start: { lat: -37.826, lng: 144.925 } });
    expect(by[fresh.id]).toMatchObject({ startKind: "location", start: { lat: -37.79, lng: 145.02 } });
    // Its location is 60 minutes old (fresh for 15): it starts where it last finished, the south warehouse.
    expect(by[stale.id]).toMatchObject({ startKind: "last_stop", start: { lat: -37.86, lng: 144.98 } });
  });
});
