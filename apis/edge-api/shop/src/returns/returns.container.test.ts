import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 135 US3/US4 against real Postgres: a failed drop's bags scanned back in at each warehouse; the order moves to its next
 * delivery day (actor `retry`) only when every package is back - the same day when scanned before the cut-off - and its
 * customer is told; return stops close and the route finishes. At the attempts limit the package becomes "Could not
 * deliver" and the list says dispose (SC-007).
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
vi.mock("@effy/edge-shared/live", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared/live")),
  announce: vi.fn(), announceMoves: vi.fn(), announceOrder: vi.fn(), announceDispatch: vi.fn(),
}));

import { addDays, melbourneDate } from "@effy/shared-types";
import { transactorFor, type Transactor } from "@effy/edge-shared";
import { ensureRuns, fail, pickup, planRun } from "@effy/edge-shared/routing";
import {
  effyInstant, migrationSql, seedDriver, seedOrder, seedPlace, seedRoutingSettings, seedWarehouse, type SeededDriver, type SeededOrder,
} from "@effy/edge-shared/testing";

import { scanReturns } from "./repository";
import { list } from "./service";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
const today = melbourneDate(new Date());
const q = async <T = any>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];
const uuid = () => crypto.randomUUID();
const read = (code: string) => ({ clientReadId: uuid(), raw: `EFY1:${code}`, method: "scan" as const, outcome: "accepted" as const, deviceAt: new Date().toISOString() });

let north: string;
let south: string;
let staff: Record<string, string>;
let drv: SeededDriver;

/** Plans today's 13:00 run, picks up everything and fails the order's drop. */
async function failedOnce(o: SeededOrder): Promise<string> {
  await transact(async (tx) => {
    await ensureRuns(tx, today, ["13:00"]);
    const run = (await tx.query<{ id: string }>(`SELECT id::text FROM public.delivery_run WHERE run_date = $1 AND run_time = '13:00'`, [today])).rows[0]!.id;
    await tx.query(`UPDATE public.delivery_run SET status = 'scheduled', planned_at = NULL WHERE id = $1`, [run]);
    await planRun(tx, run, effyInstant(today, "13:00"), null);
  });
  const routeId = (await q(`SELECT id::text FROM public.route WHERE driver_id = $1 AND status = 'planned'`, [drv.id]))[0].id;
  for (const s of await q(`SELECT id::text, shop_id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'pickup' ORDER BY seq`, [routeId])) {
    const bags = o.packages.filter((p) => p.shopId === s.shop_id).flatMap((p) => p.bags);
    await transact((tx) => pickup(tx, { driverId: drv.id, stopId: s.id, changeId: uuid(), reads: bags.map((b) => read(b.code)), missing: [] }));
  }
  const drop = (await q(`SELECT id::text FROM public.route_stop WHERE route_id = $1 AND kind = 'drop'`, [routeId]))[0].id;
  await transact((tx) => fail(tx, { driverId: drv.id, stopId: drop, changeId: uuid(), reason: "nobody_home", photoKey: `proof/${drop}/${"b".repeat(32)}.jpg` }));
  return routeId;
}

const scanBack = (shop: string, o: SeededOrder, at: Date) =>
  scanReturns(shop, staff[shop]!, uuid(), o.packages.filter((p) => p.shopId === shop).flatMap((p) => p.bags).map((b) => read(b.code)), at);

d("135 - returned bags put the order on its next day", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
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
    staff = {};
    for (const [shop, sub] of [[north, "staff-n"], [south, "staff-s"]] as const) {
      staff[shop] = (await q(`INSERT INTO public.shop_staff (shop_id, cognito_sub, email) VALUES ($1, $2, $2 || '@effyshopping.com') RETURNING id::text`, [shop, sub]))[0].id;
    }
    await seedPlace(pool, "3121", -37.82, 145.0);
    drv = await seedDriver(pool, { name: "Ari" });
  });

  it("moves a two-warehouse order only when both are back, by `retry`; tells the customer; closes the return stops (SC-007)", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }, { shopId: south }] });
    const routeId = await failedOnce(o);
    const afterCutoff = effyInstant(today, "16:00");

    const first = await scanBack(north, o, afterCutoff);
    expect(first.after.retried).toEqual([]);
    expect((await q(`SELECT delivery_date::text AS d FROM public."order" WHERE id = $1`, [o.orderId]))[0].d).toBe(today);

    const second = await scanBack(south, o, afterCutoff);
    const next = addDays(today, 1);
    expect(second.after.retried).toEqual([{ orderId: o.orderId, toDate: next }]);
    expect(await q(`SELECT actor_kind, to_date::text AS to FROM public.order_delivery_day_change WHERE order_id = $1`, [o.orderId])).toEqual([{ actor_kind: "retry", to: next }]);
    expect((await q(`SELECT type FROM public.notification WHERE recipient_sub = $1 ORDER BY created_at`, [o.customerSub])).map((r) => r.type))
      .toEqual(["order_out_for_delivery", "order_delivery_failed", "order_delivery_changed"]);
    expect(await q(`SELECT status FROM public.route_stop WHERE route_id = $1 AND kind = 'return'`, [routeId])).toEqual([{ status: "done" }, { status: "done" }]);
    expect((await q(`SELECT status FROM public.route WHERE id = $1`, [routeId]))[0].status).toBe("finished");
    // The returned list reads the attempt from the failed drops, and says it will be tried again.
    expect((await list(north)).recent).toMatchObject([{ attempt: 1, next: "retry" }]);
  });

  it("scanned back before the cut-off, the order stays on today", async () => {
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await failedOnce(o);
    const out = await scanBack(north, o, effyInstant(today, "10:30"));
    expect(out.after.retried).toEqual([{ orderId: o.orderId, toDate: today }]);
    expect(await q(`SELECT 1 FROM public.order_delivery_day_change`)).toHaveLength(0);
  });

  it("at the attempts limit a returned package is Could not deliver and the list says dispose", async () => {
    await seedRoutingSettings(pool, { attemptsLimit: 1 });
    const o = await seedOrder(pool, { postcode: "3121", day: today, packages: [{ shopId: north }] });
    await failedOnce(o);
    const out = await scanBack(north, o, effyInstant(today, "16:00"));
    expect(out.after.couldNotDeliver).toEqual([o.packages[0]!.id]);
    expect(out.after.retried).toEqual([]);
    expect((await q(`SELECT status FROM public.shop_fulfillment WHERE id = $1`, [o.packages[0]!.id]))[0].status).toBe("could_not_deliver");
    expect((await list(north)).recent).toMatchObject([{ next: "dispose" }]);
  });
});
