import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 135 US6 against real Postgres: after the day's last run time, what was not delivered is listed once with why (even
 * when the last run could not be planned); moving its day takes it off; "Retrying" names a failed drop or a bag missing
 * at pickup and says when bags are not back after a day; "Could not deliver" shows its refund (SC-009).
 */
vi.mock("@effy/edge-shared/live", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared/live")),
  announce: async () => undefined,
  announceDispatch: async () => undefined,
}));

import { addDays, melbourneDate } from "@effy/shared-types";
import { parseListQuery, transactorFor, type Transactor } from "@effy/edge-shared";
import { changeDeliveryDay } from "@effy/edge-shared/delivery";
import { migrationSql, seedDriver, seedOrder, seedPlace, seedRoutingSettings, seedWarehouse } from "@effy/edge-shared/testing";

import { EXCEPTION_LIST_SPEC } from "./list";
import { listExceptions } from "./repository";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
const today = melbourneDate(new Date());
const q = async <T = any>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];
const list = (which: string, at = "16:00") => listExceptions(parseListQuery({ list: which }, EXCEPTION_LIST_SPEC), today, at, pool);
let north: string;

d("135 - exceptions", () => {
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
    await pool.query(`TRUNCATE public.notification_delivery, public.notification, public.delivery_attempt, public.route_stop, public.route,
                        public.delivery_run_waiting, public.delivery_run, public.vehicle_holding, public.vehicle, public.driver_duty_session,
                        public.driver, public.package_parcel, public.fulfillment_event, public.shop_fulfillment, public.refund,
                        public.order_delivery_day_change, public."order", public.customer, public.shop, public.locality, public.delivery_settings CASCADE`);
    await seedRoutingSettings(pool);
    north = await seedWarehouse(pool, "Effy Warehouse North", -37.78, 144.96);
    await seedPlace(pool, "3121", -37.82, 145.0);
  });

  it("after the last run time, each order not delivered is listed once with why; moving its day takes it off", async () => {
    const run = (await q(`INSERT INTO public.delivery_run (run_date, run_time, status, reason) VALUES ($1, '15:00', 'could_not_plan', 'quarters_not_set') RETURNING id::text`, [today]))[0].id;
    const packing = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north, status: "picking" }] });
    const noDriver = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await q(`INSERT INTO public.delivery_run_waiting (run_id, order_id, reason) VALUES ($1, $2, 'no_driver')`, [run, noDriver.orderId]);
    const notPlanned = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    // Before the last run time: nothing is an exception yet.
    expect((await list("not_delivered", "14:59")).items).toEqual([]);
    const after = await list("not_delivered");
    const byId = Object.fromEntries(after.items.map((i) => [i.orderId, i.reason]));
    expect(byId).toEqual({ [packing.orderId]: "waiting_for_rest", [noDriver.orderId]: "no_driver", [notPlanned.orderId]: "run_not_planned" });
    expect(after.total).toBe(3);
    await transact((tx) => changeDeliveryDay(tx, { orderId: noDriver.orderId, toDate: addDays(today, 1), actor: { kind: "staff", sub: "s", reason: "next day" } }));
    expect((await list("not_delivered")).items.map((i) => i.orderId)).not.toContain(noDriver.orderId);
  });

  it("retrying names a failed drop or a bag missing at pickup, and says when bags are not back after a day", async () => {
    const drv = await seedDriver(pool);
    const run = (await q(`INSERT INTO public.delivery_run (run_date, run_time, status, planned_at) VALUES ($1, '13:00', 'planned', now()) RETURNING id::text`, [today]))[0].id;
    const route = (await q(
      `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, status, start_kind, start_latitude, start_longitude, length_km, minutes, grams, started_at)
       VALUES ($1, 1, $2, $3, 'started', 'quarters', -37.8, 144.9, 5, 30, 100, now()) RETURNING id::text`, [run, drv.id, drv.vanId]))[0].id;
    const failed = await seedOrder(pool, { postcode: "3121", day: addDays(today, 1), packages: [{ shopId: north, status: "returning" }] });
    const stop = (await q(`INSERT INTO public.route_stop (route_id, seq, kind, order_id, status, finished_at) VALUES ($1, 1, 'drop', $2, 'failed', now()) RETURNING id::text`, [route, failed.orderId]))[0].id;
    await q(`INSERT INTO public.delivery_attempt (order_id, stop_id, driver_id, reason, photo_key, failed_at, change_id) VALUES ($1, $2, $3, 'nobody_home', 'proof/x/a.jpg', now(), gen_random_uuid())`, [failed.orderId, stop, drv.id]);
    await q(`UPDATE public.shop_fulfillment SET state_changed_at = now() - interval '30 hours' WHERE order_id = $1`, [failed.orderId]);
    const missing = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north, status: "returned" }] });
    await q(`INSERT INTO public.route_stop (route_id, seq, kind, order_id, status, removed_reason, finished_at) VALUES ($1, 2, 'drop', $2, 'removed', 'bag_missing', now())`, [route, missing.orderId]);
    const rows = Object.fromEntries((await list("retrying")).items.map((i) => [i.orderId, i]));
    expect(rows[failed.orderId]).toMatchObject({ why: "failed_drop", attempts: 1, attemptsLimit: 3, bags: "not_back" });
    expect(rows[missing.orderId]).toMatchObject({ why: "bag_missing", attempts: 0, bags: "back" });
  });

  it("could not deliver shows its refund", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north, status: "could_not_deliver" }] });
    await q(`UPDATE public."order" SET could_not_deliver_at = now() WHERE id = $1`, [o.orderId]);
    await q(`INSERT INTO public.refund (order_id, kind, amount, reason, status, idempotency_key, actor_kind) VALUES ($1::uuid, 'item', 10, 'could_not_deliver', 'submitted', 'cnd:' || $1::text, 'system')`, [o.orderId]);
    expect((await list("could_not_deliver")).items).toMatchObject([{ orderId: o.orderId, refund: { status: "submitted", amount: "10.00" } }]);
    expect((await list("not_delivered")).items).toEqual([]);
  });
});
