import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Against the real schema; only the module pool and the live channel are replaced. */
const holder = vi.hoisted(() => ({ pool: null as Pool | null, announced: [] as unknown[] }));

vi.mock("@effy/edge-shared", async (importOriginal) => {
  const query = (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]);
  return {
    ...(await importOriginal<typeof import("@effy/edge-shared")>()),
    query,
    pooled: { query },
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
vi.mock("@effy/edge-shared/live", () => ({
  announce: async (changes: unknown[]) => {
    holder.announced.push(...changes);
  },
}));

import { addDays, melbourneDate } from "@effy/shared-types";
import { migrationSql } from "@effy/edge-shared/testing";

import { addClosedDate, getSettings, putSettings, removeClosedDate } from "./service";
import { DeliveryError } from "./types";

/** 133 (US7): Settings › Delivery days and the settings half of Delivery fees, against the real schema. */
const RUN = process.env.CONTAINER_TESTS === "1";
const SUB = "staff-sub-1";

let container: StartedPostgreSqlContainer;
let pool: Pool;

const valid = () => ({
  cutoffTime: "11:00", dailyOrderLimit: 80, daysAhead: 7, attemptsLimit: 2, closedWeekdays: [7],
  courierOffered: true, courierEstimate: "usually 3-5 business days",
  pricingPoint: { latitude: "-37.8136", longitude: "144.9631" },
  costModel: { driverPerHour: "36.00", vanPerHour: "12.00", dropsPerHour: "6" }, vehicleCheckRequired: false, runTimes: ["13:00", "15:00"],
});
const fields = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(DeliveryError);
  const e = err as DeliveryError;
  return e.code === "invalid_settings" ? ((e.detail?.errors ?? []) as { field: string }[]).map((f) => f.field).sort() : e.code;
};
const audits = (action: string) =>
  pool.query<{ detail: Record<string, unknown> }>(`SELECT detail FROM admin.audit_log WHERE action = $1 ORDER BY created_at`, [action]).then((r) => r.rows);

describe.skipIf(!RUN)("133 - the delivery settings, against real PostgreSQL", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    await pool.query(`INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.8136, 144.9631, 'test') ON CONFLICT (id) DO NOTHING`);
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(() => {
    holder.announced.length = 0;
  });

  it("saves every value, audits it, tells open screens, and reads it back with the cost per drop", async () => {
    const saved = await putSettings({ ...valid(), cutoffTime: "10:30", dailyOrderLimit: 120, closedWeekdays: [7, 6] }, SUB);
    expect(saved).toMatchObject({ cutoffTime: "10:30", dailyOrderLimit: 120, daysAhead: 7, attemptsLimit: 2, closedWeekdays: [6, 7], costPerDrop: "8.00" });
    expect((await audits("delivery_settings.update")).at(-1)?.detail).toMatchObject({ cutoffTime: "10:30", dailyOrderLimit: 120 });
    expect(holder.announced).toEqual([{ scope: "ops", kind: "pricing" }, { scope: "ops", kind: "dispatch" }]);
    expect(saved.runTimes).toEqual(["13:00", "15:00"]);
  });

  it("135: run times - kept sorted; refused empty, too many, repeated, or at or before the cut-off (whichever moved)", async () => {
    expect((await putSettings({ ...valid(), runTimes: ["16:30", "12:00"] }, SUB)).runTimes).toEqual(["12:00", "16:30"]);
    expect(await fields(putSettings({ ...valid(), runTimes: [] }, SUB))).toBe("run_times_invalid");
    expect(await fields(putSettings({ ...valid(), runTimes: ["13:00", "13:00"] }, SUB))).toBe("run_times_invalid");
    expect(await fields(putSettings({ ...valid(), runTimes: Array.from({ length: 9 }, (_, i) => `1${i}:15`) }, SUB))).toBe("run_times_invalid");
    expect(await fields(putSettings({ ...valid(), runTimes: ["10:00", "15:00"] }, SUB))).toBe("run_time_before_cutoff");
    // The cut-off moving past a run time is refused too.
    expect(await fields(putSettings({ ...valid(), cutoffTime: "14:00" }, SUB))).toBe("run_time_before_cutoff");
    expect((await getSettings()).runTimes).toEqual(["12:00", "16:30"]);
  });

  it("refuses every value out of range at once, naming each field, and saves nothing", async () => {
    const before = await getSettings();
    expect(await fields(putSettings({
      ...valid(), cutoffTime: "25:00", dailyOrderLimit: 0, daysAhead: 31, attemptsLimit: 11, courierEstimate: " ",
      pricingPoint: { latitude: "91", longitude: "0" }, costModel: { driverPerHour: "x", vanPerHour: "12.00", dropsPerHour: "0" },
    }, SUB))).toEqual(["attemptsLimit", "costModel.driverPerHour", "costModel.dropsPerHour", "courierEstimate", "cutoffTime", "dailyOrderLimit", "daysAhead", "pricingPoint.latitude"]);
    expect(await fields(putSettings({ ...valid(), closedWeekdays: [1, 2, 3, 4, 5, 6, 7] }, SUB))).toEqual(["closedWeekdays"]);
    expect(await fields(putSettings({ ...valid(), closedWeekdays: [0] }, SUB))).toEqual(["closedWeekdays"]);
    expect(await getSettings()).toEqual(before);
  });

  it("a closed date: added with a note, shows the paid orders already on it, refused twice or in the past, removed", async () => {
    const day = addDays(melbourneDate(new Date()), 3);
    const c = (await pool.query<{ id: string }>(`INSERT INTO public.customer (cognito_sub, email) VALUES ('st', 'st@example.test') RETURNING id::text AS id`)).rows[0]!.id;
    await pool.query(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, delivery_type, delivery_date, delivery_choice)
       VALUES ($1, 'EFY-ST1', 'paid', 10, 10, '{}', 'effy', $2::date, 'chosen'), ($1, 'EFY-ST2', 'pending_payment', 10, 10, '{}', 'effy', $2::date, 'chosen')`,
      [c, day],
    );
    expect(await addClosedDate({ day, note: "  Stocktake  " }, SUB)).toEqual({ day, note: "Stocktake", paidOrders: 1 });
    expect(await fields(addClosedDate({ day }, SUB))).toBe("closed_date_exists");
    expect(await fields(addClosedDate({ day: addDays(melbourneDate(new Date()), -1) }, SUB))).toBe("closed_date_past");
    expect(await fields(addClosedDate({ day: "tomorrow" }, SUB))).toEqual(["day"]);
    expect((await getSettings()).closedDates).toEqual([{ day, note: "Stocktake", paidOrders: 1 }]);
    await removeClosedDate(day, SUB);
    expect((await getSettings()).closedDates).toEqual([]);
    expect((await audits("delivery_closed_date.added")).length).toBe(1);
    expect((await audits("delivery_closed_date.removed")).length).toBe(1);
  });
});
