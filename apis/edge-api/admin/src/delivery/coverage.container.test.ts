import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

import { migrationSql } from "@effy/edge-shared/testing";

import * as svc from "./coverage.service";
import { putSettings } from "./service";

const RUN = process.env.CONTAINER_TESTS === "1";
const SUB = "staff-sub-1";
const POINT = { latitude: "-37.813600", longitude: "144.963100" };

let container: StartedPostgreSqlContainer;
let pool: Pool;

const q = <R extends Record<string, unknown>>(sql: string, args: unknown[] = []) => pool.query<R>(sql, args).then((r) => r.rows);
const audits = (action: string) => q<{ detail: Record<string, unknown> }>(`SELECT detail FROM admin.audit_log WHERE action = $1 ORDER BY created_at`, [action]);
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof svc.CoverageError) return { status: e.status, code: e.code, extra: e.extra };
    throw e;
  }
  throw new Error("expected a refusal");
};

/** A whole, valid settings form; only the pricing point varies here. */
const settings = (pricingPoint: { latitude: string; longitude: string }) => ({
  cutoffTime: "11:00", dailyOrderLimit: 80, daysAhead: 7, attemptsLimit: 2, closedWeekdays: [7],
  courierOffered: false, courierEstimate: "usually 3-5 business days",
  pricingPoint, costModel: { driverPerHour: "36.00", vanPerHour: "12.00", dropsPerHour: "6" }, vehicleCheckRequired: false, runTimes: ["13:00", "15:00"],
});

describe.skipIf(!RUN)("133 - the flat coverage list, against real PostgreSQL", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
    await pool.query(`
      INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, ${POINT.latitude}, ${POINT.longitude}, 'test')
        ON CONFLICT (id) DO UPDATE SET pricing_latitude = EXCLUDED.pricing_latitude, pricing_longitude = EXCLUDED.pricing_longitude;
      INSERT INTO public.locality (name, state, postcode, latitude, longitude, address_count) VALUES
        ('RICHMOND',    'VIC', '3121', -37.8230, 144.9980, 9000),
        ('BURNLEY',     'VIC', '3121', -37.8280, 145.0080, 400),
        ('RICHMOND',    'NSW', '2753', -33.5980, 150.7510, 3000),
        ('SOUTH YARRA', 'VIC', '3141', -37.8400, 144.9930, 8000),
        ('GEELONG',     'VIC', '3220', -38.1490, 144.3610, 7000),
        ('BOX ONLY',    'VIC', '3900', NULL, NULL, 0),
        ('HOBART',      'TAS', '7000', -42.8820, 147.3270, 6000)
        ON CONFLICT (name, state, postcode) DO UPDATE
          SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, address_count = EXCLUDED.address_count;
    `);
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(() => {
    holder.announced.length = 0;
  });

  it("place search: one result per postcode, same-named places told apart, with what each brings", async () => {
    const { results } = await svc.searchPlaces("rich");
    expect(results.map((r) => `${r.matched} ${r.state} ${r.postcode}`)).toEqual(["RICHMOND NSW 2753", "RICHMOND VIC 3121"]);
    const vic = results.find((r) => r.postcode === "3121")!;
    expect(vic.places).toEqual(["RICHMOND", "BURNLEY"]);
    expect(vic.listed).toBe(false);
    expect(Number(vic.computedDistanceKm)).toBeGreaterThan(3);
    expect(Number(vic.computedDistanceKm)).toBeLessThan(3.5);
    expect((await svc.searchPlaces("3900")).results[0]).toMatchObject({ postcode: "3900", computedDistanceKm: null });
    expect((await svc.searchPlaces("r")).results).toEqual([]);
  });

  it("add: lists a postcode with a worked-out distance, audits it, and announces", async () => {
    expect(await svc.addPostcodes({ postcodes: [{ postcode: "3121" }] }, SUB)).toEqual({ added: ["3121"], alreadyListed: [], refused: [] });
    const row = (await q<{ distance_source: string; added_by: string }>(
      `SELECT distance_source, added_by FROM public.delivery_zone_postcode WHERE postcode = '3121'`,
    ))[0];
    expect(row).toEqual({ distance_source: "computed", added_by: SUB });
    expect((await audits("coverage.postcode.add")).at(-1)?.detail).toMatchObject({ postcode: "3121", before: null, after: { distanceSource: "computed" } });
    expect(holder.announced).toEqual([{ scope: "ops", kind: "coverage" }]);
  });

  it("add again: already listed, nothing duplicated, nothing announced", async () => {
    expect(await svc.addPostcodes({ postcodes: [{ postcode: "3121" }] }, SUB)).toEqual({ added: [], alreadyListed: ["3121"], refused: [] });
    expect((await q(`SELECT 1 FROM public.delivery_zone_postcode WHERE postcode = '3121'`)).length).toBe(1);
    expect(holder.announced).toEqual([]);
  });

  it("import: what can be listed is listed; the rest is reported, never a failure of the whole list", async () => {
    const res = await svc.addPostcodes({ postcodes: [{ postcode: "3900" }, { postcode: "9999" }, { postcode: "31" }, { postcode: "3141" }] }, SUB);
    expect(res.added).toEqual(["3141"]);
    expect(res.refused).toEqual(expect.arrayContaining([
      { postcode: "31", why: "malformed" }, { postcode: "9999", why: "malformed" }, { postcode: "3900", why: "no_location" },
    ]));
    // 135 (FR-053): a place with no location can't be listed at all - a driver's route could never reach it.
    expect(await refusal(svc.addPostcodes({ postcodes: [{ postcode: "3900", manualDistanceKm: "9000" }] }, SUB))).toMatchObject({ code: "distance_out_of_range" });
    expect(await refusal(svc.addPostcodes({ postcodes: [{ postcode: "3900", manualDistanceKm: "18.5" }] }, SUB))).toMatchObject({ status: 422, code: "postcode_location_unknown" });
    // One listed before the rule (dev data), with a person's distance: the cases below keep working on it.
    await q(`INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES ('3900', 18.5, 'manual', 'test')`);
    expect(await refusal(svc.addPostcodes({ postcodes: [] }, SUB))).toMatchObject({ status: 400, code: "invalid_request" });
  });

  it("the list: postcodes with their places, distance and how it was obtained; filters; counts", async () => {
    const all = await svc.list({});
    expect(all.items.map((p) => p.postcode)).toEqual(["3121", "3141", "3900"]);
    expect(all.items[0]).toMatchObject({ places: ["RICHMOND", "BURNLEY"], state: "VIC", distanceSource: "computed", needsReview: false });
    expect(all.items[0]).not.toHaveProperty("groupId");
    expect(all.items[0]).not.toHaveProperty("todayOffered");
    expect(all.counts).toEqual({ listed: 3, manualDistance: 1, needsReview: 0 });
    expect((await svc.list({ source: "manual" })).items.map((p) => p.postcode)).toEqual(["3900"]);
    expect((await svc.list({ q: "burn" })).items.map((p) => p.postcode)).toEqual(["3121"]);
    expect((await svc.list({ q: "39" })).items.map((p) => p.postcode)).toEqual(["3900"]);
  });

  it("the checker: each answer with a reason a person can repeat - the same answer checkout gives", async () => {
    expect((await svc.check("3121")).matches).toEqual([
      expect.objectContaining({ postcode: "3121", coverage: "effy", reason: "listed", distanceSource: "computed", places: ["RICHMOND", "BURNLEY"] }),
    ]);
    expect((await svc.check("7000")).matches[0]).toMatchObject({ coverage: "none", reason: "courier_off", distanceKm: null, distanceSource: null });
    expect((await svc.check("9999")).matches[0]).toMatchObject({ coverage: "none", reason: "unknown_postcode", places: [] });
    expect((await svc.check("richmond")).matches.map((m) => `${m.postcode}:${m.coverage}`)).toEqual(["2753:none", "3121:effy"]);
    expect(await refusal(svc.check("3"))).toMatchObject({ status: 400, code: "invalid_query" });

    // Courier on with no active courier plan is not a promise.
    await q(`UPDATE public.delivery_settings SET courier_offered = true WHERE id = 1`);
    await q(`UPDATE public.delivery_fee_plan SET is_active = false WHERE kind = 'courier'`);
    expect((await svc.check("7000")).matches[0]).toMatchObject({ coverage: "none", reason: "courier_not_ready" });
    await q(`UPDATE public.delivery_settings SET courier_offered = false WHERE id = 1`);
  });

  it("distance: override by hand, return to worked-out, and a place that cannot be worked out", async () => {
    await svc.patchPostcodes({ postcodes: ["3121"], distance: { source: "manual", km: "4" } }, SUB);
    expect((await q(`SELECT distance_km::text AS km, distance_source FROM public.delivery_zone_postcode WHERE postcode = '3121'`))[0]).toEqual({ km: "4.00", distance_source: "manual" });
    await svc.patchPostcodes({ postcodes: ["3121"], distance: { source: "computed" } }, SUB);
    expect((await q<{ distance_source: string }>(`SELECT distance_source FROM public.delivery_zone_postcode WHERE postcode = '3121'`))[0]!.distance_source).toBe("computed");
    expect(await refusal(svc.patchPostcodes({ postcodes: ["3900"], distance: { source: "computed" } }, SUB))).toMatchObject({ status: 409, code: "distance_not_computable" });
    expect(await refusal(svc.patchPostcodes({ postcodes: ["3121", "3900"], distance: { source: "manual", km: "1" } }, SUB))).toMatchObject({ status: 400 });
    expect(await refusal(svc.patchPostcodes({ postcodes: ["7000"], distance: { source: "manual", km: "1" } }, SUB))).toMatchObject({ status: 404, code: "not_listed" });
    const d = (await audits("coverage.postcode.distance")).map((a) => a.detail);
    expect(d[0]).toMatchObject({ postcode: "3121", before: { distanceSource: "computed" }, after: { distanceKm: "4.00", distanceSource: "manual" } });
  });

  it("moving the pricing point recalculates worked-out distances, flags hand-entered ones, and says how many", async () => {
    await svc.patchPostcodes({ postcodes: ["3141"], distance: { source: "manual", km: "9.99" } }, SUB);
    holder.announced.length = 0;
    const before = Object.fromEntries((await q<{ postcode: string; km: string }>(`SELECT postcode, distance_km::text AS km FROM public.delivery_zone_postcode`)).map((r) => [r.postcode, r.km]));

    // Saved without moving: nothing recalculated, nothing reported.
    const same = await putSettings(settings({ latitude: "-37.8136", longitude: "144.9631" }), SUB);
    expect(same.distances).toBeUndefined();
    expect(holder.announced).toEqual([{ scope: "ops", kind: "pricing" }, { scope: "ops", kind: "dispatch" }]);

    holder.announced.length = 0;
    const moved = await putSettings(settings({ latitude: "-37.900000", longitude: "145.100000" }), SUB);
    expect(moved.distances).toEqual({ recomputed: 1, unchanged: 0, manualFlagged: 2 });
    expect(holder.announced).toEqual([{ scope: "ops", kind: "pricing" }, { scope: "ops", kind: "dispatch" }, { scope: "ops", kind: "coverage" }]);

    const after = Object.fromEntries((await q<{ postcode: string; km: string; distance_review: boolean }>(
      `SELECT postcode, distance_km::text AS km, distance_review FROM public.delivery_zone_postcode`,
    )).map((r) => [r.postcode, r]));
    expect(after["3121"]!.km).not.toBe(before["3121"]);
    expect(after["3121"]!.distance_review).toBe(false);
    expect(after["3900"]).toMatchObject({ km: before["3900"], distance_review: true });
    expect(after["3141"]).toMatchObject({ km: "9.99", distance_review: true });
    expect((await svc.list({})).counts.needsReview).toBe(2);
    expect((await audits("coverage.pricing_point_recompute")).at(-1)?.detail).toMatchObject({ recomputed: 1, manualFlagged: 2 });

    // A person saving a flagged distance clears its flag.
    await svc.patchPostcodes({ postcodes: ["3900"], distance: { source: "manual", km: "21" } }, SUB);
    await svc.patchPostcodes({ postcodes: ["3141"], distance: { source: "computed" } }, SUB);
    expect((await svc.list({})).counts.needsReview).toBe(0);
    await putSettings(settings(POINT), SUB);
  });

  it("remove: leaves the list, is audited with what it was, and changes no order", async () => {
    const orders = (await q<{ n: string }>(`SELECT count(*)::text AS n FROM public."order"`))[0]!.n;
    await svc.removePostcode("3900", SUB);
    expect((await svc.check("3900")).matches[0]).toMatchObject({ coverage: "none" });
    expect((await audits("coverage.postcode.remove")).at(-1)?.detail).toMatchObject({ postcode: "3900", before: { distanceSource: "manual" }, after: null });
    expect((await q<{ n: string }>(`SELECT count(*)::text AS n FROM public."order"`))[0]!.n).toBe(orders);
    expect(await refusal(svc.removePostcode("3900", SUB))).toMatchObject({ status: 404, code: "not_listed" });
  });
});

/** Each coverage handler's guard level matches its verb: write routes must ask for "mutate". */
describe("076 - P13: every coverage route asks for the right level", () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../functions");
  const handlers = readdirSync(dir).filter((f) => f.startsWith("delivery-coverage-") && f.endsWith(".ts"));

  it("found them", () => {
    expect(handlers.length).toBe(6);
  });

  it.each(handlers)("%s", (file) => {
    const src = readFileSync(resolve(dir, file), "utf8");
    const level = /guard\(event, scope, "(read|mutate)"\)/.exec(src)?.[1];
    expect(level, `${file} does not call guard()`).toBeDefined();
    expect(level).toBe(file.endsWith("-get.ts") ? "read" : "mutate");
    // And refuses before it parses or touches anything.
    expect(src.indexOf("guard(event")).toBeLessThan(src.indexOf("try {"));
  });
});
