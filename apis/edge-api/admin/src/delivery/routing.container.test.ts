import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** 135 US7 against real Postgres: Settings › Routing saved, refused out of range (every field named), audited, announced. */
const holder = vi.hoisted(() => ({ pool: null as Pool | null, announced: [] as unknown[] }));
vi.mock("@effy/edge-shared", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@effy/edge-shared")),
  query: (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]),
  withTransaction: async (fn: (c: unknown) => unknown) => {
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
  },
}));
vi.mock("@effy/edge-shared/live", () => ({ announce: async (changes: unknown[]) => { holder.announced.push(...changes); } }));

import { migrationSql, seedRoutingSettings } from "@effy/edge-shared/testing";

import { getRouting, putRouting } from "./routing.service";
import { DeliveryError } from "./types";

const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;

const valid = () => ({
  quarters: { address: "12 Depot Rd, Port Melbourne", lat: -37.83, lng: 144.92 },
  maxStopsPerRoute: 20, averageSpeedKmh: 28.5, minutesPerPickup: 6, minutesPerDrop: 3.5, roadFactor: 1.25, balanceWeight: 0.8,
  exceptionsAlertThreshold: 5, locationFreshMinutes: 10,
});
const fields = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(DeliveryError);
  return ((e as DeliveryError).detail?.errors as { field: string }[]).map((f) => f.field).sort();
};

d("135 - Settings > Routing", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    holder.announced.length = 0;
    await pool.query(`TRUNCATE public.delivery_settings`);
    await seedRoutingSettings(pool, { quarters: null });
  });

  it("saves every value and the quarters, audits it, tells Dispatch, and reads it back", async () => {
    expect((await getRouting()).quarters).toBeNull();
    expect(await putRouting(valid(), "staff-1")).toEqual(valid());
    expect((await pool.query(`SELECT count(*)::int AS n FROM admin.audit_log WHERE action = 'delivery_routing.update'`)).rows[0].n).toBe(1);
    expect(holder.announced).toEqual([{ scope: "ops", kind: "dispatch" }]);
    // Quarters may be cleared again (a run then refuses to plan, saying why).
    expect((await putRouting({ ...valid(), quarters: null }, "staff-1")).quarters).toBeNull();
  });

  it("refuses every value out of range at once, naming each, and saves nothing", async () => {
    const before = await getRouting();
    expect(await fields(putRouting({
      ...valid(), maxStopsPerRoute: 0, averageSpeedKmh: 200, minutesPerPickup: -1, minutesPerDrop: 61, roadFactor: 0.5,
      balanceWeight: 11, exceptionsAlertThreshold: 2000, locationFreshMinutes: 0, quarters: { address: " ", lat: 51.5, lng: 0 },
    }, "s"))).toEqual(["averageSpeedKmh", "balanceWeight", "exceptionsAlertThreshold", "locationFreshMinutes", "maxStopsPerRoute",
      "minutesPerDrop", "minutesPerPickup", "quarters", "quarters.address", "roadFactor"]);
    expect(await fields(putRouting({ ...valid(), maxStopsPerRoute: "lots" }, "s"))).toEqual(["maxStopsPerRoute"]);
    expect(await getRouting()).toEqual(before);
  });
});
