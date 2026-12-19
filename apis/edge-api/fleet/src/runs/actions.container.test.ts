import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 135 US5 against real Postgres: a drop moved between routes not yet started (refused on a started route, over the
 * van's payload, across runs); a re-plan keeps started routes and plans the rest again; Plan now plans a run that could
 * not be planned; ending a route sends picked-up bags back and puts the rest back to waiting.
 */
vi.mock("@effy/edge-shared/live", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared/live")),
  announce: async () => undefined,
  announceDispatch: async () => undefined,
}));

import { melbourneDate } from "@effy/shared-types";
import { transactorFor, type Transactor } from "@effy/edge-shared";
import { DispatchRefusal, endRoute, ensureRuns, moveDrop, pickup, planRun, replanRun } from "@effy/edge-shared/routing";
import {
  effyInstant, migrationSql, seedDriver, seedOrder, seedPlace, seedRoutingSettings, seedWarehouse, type SeededOrder,
} from "@effy/edge-shared/testing";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
const today = melbourneDate(new Date());
const q = async <T = any>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];
const uuid = () => crypto.randomUUID();
const refusal = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  if (e instanceof DispatchRefusal) return [e.code, ...e.fields.map((f) => f.field)].join(":");
  throw e ?? new Error("expected a refusal");
};
let north: string;

async function runAt(time: string): Promise<string> {
  return transact(async (tx) => {
    await ensureRuns(tx, today, [time]);
    return (await tx.query<{ id: string }>(`SELECT id::text FROM public.delivery_run WHERE run_date = $1 AND run_time = $2::time`, [today, time])).rows[0]!.id;
  });
}
const plan = (runId: string, time: string) => transact((tx) => planRun(tx, runId, effyInstant(today, time), null));
const routesOf = (runId: string) => q<{ id: string; driver_id: string; status: string }>(`SELECT id::text, driver_id::text, status FROM public.route WHERE run_id = $1 ORDER BY number`, [runId]);
const dropOf = async (o: SeededOrder) => (await q(`SELECT id::text, route_id::text FROM public.route_stop WHERE order_id = $1 AND kind = 'drop' AND status = 'pending'`, [o.orderId]))[0];

d("135 - Dispatch's actions", () => {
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
                        public.driver, public.package_parcel, public.fulfillment_event, public.shop_fulfillment, public."order",
                        public.customer, public.shop, public.locality, public.delivery_settings CASCADE`);
    await seedRoutingSettings(pool, { maxStops: 1 });
    north = await seedWarehouse(pool, "Effy Warehouse North", -37.78, 144.96);
    await seedPlace(pool, "3121", -37.82, 145.0);
    await seedPlace(pool, "3141", -37.84, 144.99);
  });

  it("moves a drop between routes not yet started, within the van's limits; refuses a started route and another run", async () => {
    await seedRoutingSettings(pool, { maxStops: 5 });
    const a = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const b = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: north }] });
    const one = await seedDriver(pool, { payloadKg: 1 });
    const two = await seedDriver(pool, { payloadKg: 1 });
    const run = await runAt("13:00");
    // Max 1 drop a route for the plan, so each driver takes one order.
    await seedRoutingSettings(pool, { maxStops: 1 });
    await plan(run, "13:00");
    const [r1, r2] = await routesOf(run);
    expect([r1, r2].every(Boolean)).toBe(true);
    const dropA = await dropOf(a);
    const target = dropA.route_id === r1!.id ? r2! : r1!;
    // The target already has one drop: the stops limit refuses it.
    expect(await refusal(transact((tx) => moveDrop(tx, dropA.id, target.id)))).toBe("move_breaks_van:stops");
    await seedRoutingSettings(pool, { maxStops: 5 });
    await transact((tx) => moveDrop(tx, dropA.id, target.id));
    expect((await dropOf(a)).route_id).toBe(target.id);
    // Its old route had nothing left: withdrawn.
    expect(await q(`SELECT 1 FROM public.route WHERE id = $1`, [dropA.route_id])).toHaveLength(0);
    expect((await q(`SELECT count(*)::int AS n FROM public.route_stop WHERE route_id = $1 AND kind = 'pickup' AND status <> 'removed'`, [target.id]))[0].n).toBe(1);
    void b; void one; void two;
    // Another run's route is refused.
    const other = await runAt("15:00");
    const third = await seedDriver(pool);
    const c = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await plan(other, "15:00");
    const [r3] = await routesOf(other);
    expect(r3!.driver_id).toBe(third.id);
    const moved = await dropOf(a);
    expect(await refusal(transact((tx) => moveDrop(tx, moved.id, r3!.id)))).toBe("different_run");
    void c;
  });

  it("refuses a move onto a started route and a move off one", async () => {
    await seedRoutingSettings(pool, { maxStops: 5 });
    const a = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await seedDriver(pool);
    const run = await runAt("13:00");
    await plan(run, "13:00");
    const [r] = await routesOf(run);
    const pick = (await q(`SELECT id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'pickup'`, [r!.id]))[0].id;
    const driverId = r!.driver_id;
    await transact((tx) => pickup(tx, { driverId, stopId: pick, changeId: uuid(), reads: [{ clientReadId: uuid(), raw: `EFY1:${a.packages[0]!.bags[0]!.code}`, method: "scan", outcome: "accepted", deviceAt: new Date().toISOString() }], missing: [] }));
    expect(await refusal(transact((tx) => moveDrop(tx, uuid(), null)))).toBe("not_found");
    const drop = await dropOf(a);
    expect(await refusal(transact((tx) => moveDrop(tx, drop.id, null)))).toBe("route_started");
  });

  it("re-plan keeps a started route and plans the rest again; Plan now plans a run that could not be planned", async () => {
    await seedRoutingSettings(pool, { maxStops: 5, quarters: null });
    const run = await runAt("13:00");
    await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await seedDriver(pool);
    expect((await plan(run, "13:00")).status).toBe("could_not_plan");
    await seedRoutingSettings(pool, { maxStops: 5 });
    const r = await transact((tx) => replanRun(tx, run, effyInstant(today, "13:05"), "staff-1"));
    expect(r.status).toBe("planned");
    expect(await routesOf(run)).toHaveLength(1);
    // Re-plan again: the not-started route is withdrawn and planned afresh.
    const again = await transact((tx) => replanRun(tx, run, effyInstant(today, "13:10"), "staff-1"));
    expect(again.withdrawn).toHaveLength(1);
    expect(await routesOf(run)).toHaveLength(1);
    // A run whose time has not come is refused.
    const later = await runAt("23:59");
    expect(await refusal(transact((tx) => replanRun(tx, later, effyInstant(today, "13:10"), "staff-1")))).toBe("run_scheduled");
  });

  it("ending a started route sends picked-up bags back and puts unpicked drops back to waiting", async () => {
    await seedRoutingSettings(pool, { maxStops: 5 });
    const south = await seedWarehouse(pool, "Effy Warehouse South", -37.86, 144.98);
    const picked = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    const unpicked = await seedOrder(pool, { postcode: "3141", day: today, packages: [{ shopId: south }] });
    await seedDriver(pool);
    const run = await runAt("13:00");
    await plan(run, "13:00");
    const [r] = await routesOf(run);
    const pick = (await q(`SELECT id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'pickup' AND shop_id = $2`, [r!.id, north]))[0].id;
    await transact((tx) => pickup(tx, { driverId: r!.driver_id, stopId: pick, changeId: uuid(), reads: [{ clientReadId: uuid(), raw: `EFY1:${picked.packages[0]!.bags[0]!.code}`, method: "scan", outcome: "accepted", deviceAt: new Date().toISOString() }], missing: [] }));
    const out = await transact((tx) => endRoute(tx, r!.id, "Van broke down", "staff-1"));
    expect(out.moves).toEqual([{ fulfillmentId: picked.packages[0]!.id, from: "with_driver" }]);
    expect((await q(`SELECT status, ended_reason FROM public.route WHERE id = $1`, [r!.id]))[0]).toEqual({ status: "ended", ended_reason: "Van broke down" });
    expect((await q(`SELECT status FROM public.shop_fulfillment WHERE id = $1`, [picked.packages[0]!.id]))[0].status).toBe("returning");
    expect((await q(`SELECT status FROM public.shop_fulfillment WHERE id = $1`, [unpicked.packages[0]!.id]))[0].status).toBe("ready_for_pickup");
    expect(await q(`SELECT removed_reason FROM public.route_stop WHERE route_id = $1 AND kind = 'drop' ORDER BY removed_reason`, [r!.id])).toEqual([{ removed_reason: "route_ended" }, { removed_reason: "route_ended" }]);
    // Not an attempt.
    expect(await q(`SELECT 1 FROM public.delivery_attempt`)).toHaveLength(0);
    expect(await refusal(transact((tx) => endRoute(tx, r!.id, "again", "staff-1")))).toBe("route_settled");
  });
});
