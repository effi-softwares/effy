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
    setIsFull: async () => false,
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
import { quote } from "@effy/edge-shared/delivery";

import * as coverage from "./coverage.service";
import * as svc from "./pricing.service";

const RUN = process.env.CONTAINER_TESTS === "1";
const SUB = "manager-sub";

let container: StartedPostgreSqlContainer;
let pool: Pool;

const q = <R extends Record<string, unknown>>(sql: string, args: unknown[] = []) => pool.query<R>(sql, args).then((r) => r.rows);
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { status?: number; code?: string; extra?: Record<string, unknown> };
    if (err.code && err.status) return { status: err.status, code: err.code, extra: err.extra };
    throw e;
  }
  throw new Error("expected a refusal");
};

const effy = (over: Record<string, unknown> = {}) => ({
  kind: "effy",
  name: `Plan ${Math.random().toString(36).slice(2, 8)}`,
  baseAmount: "3.00",
  distanceBands: [{ upperKm: "10", addAmount: "0.00" }, { upperKm: "25", addAmount: "2.00" }, { upperKm: null, addAmount: "5.00" }],
  weightBands: [{ upperGrams: 5000, addAmount: "0.00" }, { upperGrams: 20000, addAmount: "2.00" }],
  freeOverAmount: null,
  smallOrderUnderAmount: null,
  smallOrderFeeAmount: null,
  roundingStepAmount: "0.50",
  floorAmount: "4.00",
  capAmount: "30.00",
  ...over,
});
const courier = (over: Record<string, unknown> = {}) =>
  effy({ kind: "courier", baseAmount: "9.00", distanceBands: [], floorAmount: "9.00", maxParcelGrams: 22000, weightBands: [{ upperGrams: 5000, addAmount: "0.00" }, { upperGrams: 22000, addAmount: "2.00" }], ...over });

describe.skipIf(!RUN)("077 - the pricing console, against real PostgreSQL", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 8 });
    holder.pool = pool;
    await pool.query(migrationSql());
    await pool.query(`DELETE FROM public.delivery_fee_plan`);
    await pool.query(`
      INSERT INTO public.delivery_settings (id, pricing_latitude, pricing_longitude, updated_by) VALUES (1, -37.8136, 144.9631, 'test')
        ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.locality (name, state, postcode) VALUES ('RICHMOND', 'VIC', '3121'), ('GEELONG', 'VIC', '3220'), ('HOBART', 'TAS', '7000')
        ON CONFLICT DO NOTHING;
      INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, added_by) VALUES
        ('3121', 3.40, 'manual', 'test'), ('3220', 65.00, 'manual', 'test');
    `);
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  beforeEach(() => {
    holder.announced.length = 0;
  });

  it("a draft is saved, complete or not, its gaps named - and an open screen is told", async () => {
    const half = await svc.createPlan(effy({ distanceBands: [], weightBands: [], floorAmount: "0.00" }), SUB);
    expect(half.state).toBe("draft");
    expect(half.gaps.map((g) => [g.code, g.blocking]).sort()).toEqual([
      ["distance_bands_missing", true], ["floor_is_zero", false], ["weight_bands_missing", true],
    ]);
    expect(holder.announced).toEqual([{ scope: "ops", kind: "pricing" }]);
  });

  it("P7 - each gap is found, with the facts to fix it, and activation refuses every blocking one", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ distanceBands: [] }, "distance_bands_missing"],
      [{ distanceBands: [{ upperKm: "10", addAmount: "0.00" }] }, "distance_open_band_missing"],
      [{ weightBands: [] }, "weight_bands_missing"],
      [{ distanceBands: [{ upperKm: "10", addAmount: "3.00" }, { upperKm: null, addAmount: "1.00" }] }, "distance_not_monotonic"],
      [{ weightBands: [{ upperGrams: 5000, addAmount: "2.00" }, { upperGrams: 9000, addAmount: "1.00" }] }, "weight_not_monotonic"],
    ];
    for (const [over, code] of cases) {
      const plan = await svc.createPlan(effy(over), SUB);
      const gap = plan.gaps.find((g) => g.code === code);
      expect(gap, code).toMatchObject({ blocking: true });
      const refused = await refusal(svc.activatePlan(plan.id, {}, SUB));
      expect(refused).toMatchObject({ status: 409, code: "plan_incomplete" });
      expect((refused.extra?.gaps as { code: string }[]).map((g) => g.code)).toContain(code);
    }
    const distance = (await svc.createPlan(effy({ distanceBands: [{ upperKm: "10", addAmount: "3.00" }, { upperKm: null, addAmount: "1.00" }] }), SUB)).gaps[0]!;
    expect(distance.detail).toEqual({ lowerKm: 10, lowerAmount: 3, upperKm: null, upperAmount: 1 });
  });

  it("P7 - a value error is refused at save, naming the field, and nothing is written", async () => {
    const before = (await q(`SELECT count(*)::int AS n FROM public.delivery_fee_plan`))[0];
    expect(await refusal(svc.createPlan(effy({ smallOrderUnderAmount: "90.00", smallOrderFeeAmount: "3.00", freeOverAmount: "80.00" }), SUB))).toMatchObject({
      status: 422, code: "invalid_plan", extra: { fields: [{ field: "smallOrderUnderAmount" }] },
    });
    expect(await refusal(svc.createPlan(courier({ distanceBands: [{ upperKm: null, addAmount: "1.00" }] }), SUB))).toMatchObject({
      status: 422, code: "invalid_plan", extra: { fields: [{ field: "distanceBands" }] },
    });
    expect((await q(`SELECT count(*)::int AS n FROM public.delivery_fee_plan`))[0]).toEqual(before);
  });

  it("a courier plan whose heaviest band stops short of the heaviest parcel is a blocking gap; an Effy plan carries no parcel limit", async () => {
    const short = await svc.createPlan(courier({ weightBands: [{ upperGrams: 5000, addAmount: "0.00" }, { upperGrams: 10000, addAmount: "2.00" }] }), SUB);
    expect(short.gaps.map((g) => [g.code, g.blocking])).toContainEqual(["courier_top_band_below_parcel", true]);
    expect(await refusal(svc.activatePlan(short.id, {}, SUB))).toMatchObject({ status: 409, code: "plan_incomplete" });
    expect(await refusal(svc.createPlan(courier({ maxParcelGrams: null }), SUB))).toMatchObject({ status: 422, extra: { fields: [{ field: "maxParcelGrams" }] } });
    expect(await refusal(svc.createPlan(effy({ maxParcelGrams: 22000 }), SUB))).toMatchObject({ status: 422, extra: { fields: [{ field: "maxParcelGrams" }] } });
    expect((await svc.createPlan(courier(), SUB)).maxParcelGrams).toBe(22000);
  });

  it("a $0 minimum needs saying out loud", async () => {
    const plan = await svc.createPlan(effy({ floorAmount: "0.00" }), SUB);
    expect(await refusal(svc.activatePlan(plan.id, {}, SUB))).toMatchObject({ status: 409, code: "zero_floor_unconfirmed" });
    expect((await svc.activatePlan(plan.id, { confirmZeroFloor: true }, SUB)).state).toBe("active");
  });

  it("P8 - two managers activating at once leave exactly one plan in force, and never none", async () => {
    const [a, b, c] = await Promise.all([svc.createPlan(effy(), SUB), svc.createPlan(effy(), SUB), svc.createPlan(effy(), SUB)]);
    await svc.activatePlan(a.id, {}, SUB);

    let watching = true;
    const seen: number[] = [];
    const watcher = (async () => {
      while (watching) seen.push((await q<{ n: number }>(`SELECT count(*)::int AS n FROM public.delivery_fee_plan WHERE is_active AND kind = 'effy'`))[0]!.n);
    })();
    const results = await Promise.allSettled([svc.activatePlan(b.id, {}, SUB), svc.activatePlan(c.id, {}, SUB)]);
    watching = false;
    await watcher;

    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([1]));
    const active = await q<{ id: string }>(`SELECT id::text AS id FROM public.delivery_fee_plan WHERE is_active AND kind = 'effy'`);
    expect(active).toHaveLength(1);
    expect([b.id, c.id]).toContain(active[0]!.id);
    // Each activation recorded which plan it retired.
    const log = await q<{ detail: { retired: string } }>(`SELECT detail FROM admin.audit_log WHERE action = 'pricing.plan.activate' AND target_id = ANY($1::uuid[])`, [[b.id, c.id]]);
    expect(log.map((l) => l.detail.retired).sort()).toEqual([a.id, b.id === active[0]!.id ? c.id : b.id].sort());
  });

  it("P9 - a plan that has been active is a record: no edit, no delete, no return - copy it instead", async () => {
    const plan = await svc.createPlan(effy(), SUB);
    await svc.activatePlan(plan.id, {}, SUB);

    const was = await q(`SELECT row_to_json(f)::text AS j FROM public.delivery_fee_plan f WHERE id = $1`, [plan.id]);
    const bands = await q(`SELECT upper_km, add_amount FROM public.delivery_distance_band WHERE plan_id = $1 ORDER BY upper_km`, [plan.id]);
    expect(await refusal(svc.replaceDraft(plan.id, effy({ baseAmount: "0.00" }), SUB))).toMatchObject({ status: 409, code: "plan_not_draft" });
    // The refused write changed nothing - not the plan, not its bands.
    expect(await q(`SELECT row_to_json(f)::text AS j FROM public.delivery_fee_plan f WHERE id = $1`, [plan.id])).toEqual(was);
    expect(await q(`SELECT upper_km, add_amount FROM public.delivery_distance_band WHERE plan_id = $1 ORDER BY upper_km`, [plan.id])).toEqual(bands);

    // Replaced, it is retired - and is not brought back.
    const next = await svc.createPlan(effy(), SUB);
    await svc.activatePlan(next.id, {}, SUB);
    expect((await svc.listPlans("effy")).items.find((p) => p.id === plan.id)?.state).toBe("retired");
    expect(await refusal(svc.activatePlan(plan.id, {}, SUB))).toMatchObject({ status: 409, code: "plan_retired" });
    expect(await refusal(svc.activatePlan(next.id, {}, SUB))).toMatchObject({ status: 409, code: "plan_already_active" });

    // A draft, by contrast, is replaced whole.
    const draft = await svc.createPlan(effy({ baseAmount: "1.00" }), SUB);
    expect((await svc.replaceDraft(draft.id, effy({ name: draft.name, baseAmount: "2.00", weightBands: [] }), SUB))).toMatchObject({
      baseAmount: "2.00", weightBands: [],
    });
  });

  it("P24 - every write leaves one audit row with what it was and what it became", async () => {
    const draft = await svc.createPlan(effy({ baseAmount: "1.00" }), SUB);
    await svc.replaceDraft(draft.id, effy({ name: draft.name, baseAmount: "2.50" }), SUB);
    const rows = await q<{ action: string; actor_sub: string; detail: { before: { baseAmount: string } | null; after: { baseAmount: string } } }>(
      `SELECT action, actor_sub, detail FROM admin.audit_log WHERE target_id = $1 ORDER BY created_at`,
      [draft.id],
    );
    expect(rows.map((r) => [r.action, r.actor_sub, r.detail.before?.baseAmount ?? null, r.detail.after.baseAmount])).toEqual([
      ["pricing.plan.create", SUB, null, "1.00"],
      ["pricing.plan.update", SUB, "1.00", "2.50"],
    ]);
  });

  it("duplicate names are refused by name", async () => {
    await svc.createPlan(effy({ name: "Taken" }), SUB);
    expect(await refusal(svc.createPlan(effy({ name: "Taken" }), SUB))).toMatchObject({ status: 409, code: "duplicate_name" });
  });

  it("P11 - the simulator's fee for the active plan is the fee a real basket is quoted, over a table", async () => {
    const plan = await svc.createPlan(effy({ freeOverAmount: "80.00", smallOrderUnderAmount: "20.00", smallOrderFeeAmount: "3.00" }), SUB);
    await svc.activatePlan(plan.id, {}, SUB);
    const shop = (await q<{ id: string }>(`INSERT INTO public.shop (code, name, latitude, longitude) VALUES ('SIM', 'Sim', -37.8136, 144.9631) RETURNING id::text AS id`))[0]!.id;

    for (const postcode of ["3121", "3220"])
      for (const grams of [500, 6000, 50000])
        for (const basket of [1500, 5000, 8000]) {
          const sim = await svc.simulate({ kind: "effy", planId: null, postcode, grams, basketAmount: (basket / 100).toFixed(2) });
          const real = await quote(pool, null, postcode, [{ shopId: shop, grams }], new Date(), basket);
          if (!real.serviced || real.coverage !== "effy") throw new Error("expected serviced");
          expect(sim.fee!.totalAmount, `${postcode} ${grams}g $${basket / 100}`).toBe((real.fee.totalCents / 100).toFixed(2));
          expect(sim.plan).toMatchObject({ id: plan.id, state: "active" });
        }

    // No window, no surcharge: base, distance, weight, total - and the cost per drop beside it.
    const one = await svc.simulate({ kind: "effy", planId: null, postcode: "3121", grams: 500, basketAmount: "50.00" });
    expect(one.fee).toEqual({ lines: [{ kind: "delivery", amount: "4.00" }], totalAmount: "4.00" });
    expect(one.steps.map((s) => s.label)).toEqual(["Base", "Distance", "Weight", "Minimum fee", "Total"]);
    expect(one.costPerDrop).not.toBeNull();
    // A typed distance prices the same as a listed one.
    expect((await svc.simulate({ kind: "effy", planId: null, km: "3.4", grams: 500, basketAmount: "50.00" })).fee).toEqual(one.fee);
  });

  it("P12 - simulating writes nothing anywhere, and announces nothing", async () => {
    const counts = async () =>
      q(`SELECT relname, n_tup_ins + n_tup_upd + n_tup_del AS writes FROM pg_stat_user_tables ORDER BY relname`).then((r) => JSON.stringify(r));
    const draft = await svc.createPlan(effy({ baseAmount: "9.00" }), SUB);
    holder.announced.length = 0;
    await pool.query(`SELECT pg_stat_clear_snapshot()`);
    const before = await counts();
    const sim = await svc.simulate({ kind: "effy", planId: draft.id, postcode: "3121", grams: 500, basketAmount: "50.00" });
    expect(sim.plan).toMatchObject({ id: draft.id, state: "draft" });
    expect(sim.fee!.totalAmount).toBe("9.00");
    await pool.query(`SELECT pg_stat_clear_snapshot()`);
    expect(await counts()).toBe(before);
    expect(holder.announced).toEqual([]);
  });

  it("the simulator refuses a postcode not on the list, and a plan of the wrong kind", async () => {
    expect(await refusal(svc.simulate({ kind: "effy", planId: null, postcode: "7000", grams: 500, basketAmount: "50.00" }))).toMatchObject({ code: "unknown_postcode" });
    const c = await svc.createPlan(courier(), SUB);
    expect(await refusal(svc.simulate({ kind: "effy", planId: c.id, postcode: "3121", grams: 1, basketAmount: "1.00" }))).toMatchObject({ code: "plan_kind_mismatch" });
  });

  it("courier: one parcel per warehouse share up to the heaviest parcel, priced each, never free on Effy's amount - one active per kind", async () => {
    const effyActive = (await q<{ id: string }>(`SELECT id::text AS id FROM public.delivery_fee_plan WHERE is_active AND kind = 'effy'`))[0]!.id;
    const c = await svc.createPlan(courier({ floorAmount: "0.00", capAmount: "150.00" }), SUB);
    await svc.activatePlan(c.id, { confirmZeroFloor: true }, SUB);
    expect((await q(`SELECT id::text AS id FROM public.delivery_fee_plan WHERE is_active ORDER BY kind`)).map((r) => r.id).sort()).toEqual([c.id, effyActive].sort());

    const sim = (warehouseGrams: number[], basket: string) => svc.simulate({ kind: "courier", planId: null, warehouseGrams, basketAmount: basket });
    // One warehouse, 1 kg: one parcel at base.
    expect((await sim([1000], "50.00"))).toMatchObject({ parcels: 1, fee: { totalAmount: "9.00" }, costPerDrop: null });
    // Two warehouses: two parcels.
    expect((await sim([1000, 9000], "50.00"))).toMatchObject({ parcels: 2, fee: { totalAmount: "20.00" } });
    // 30 kg from one warehouse: two parcels of 15 kg, none over 22 kg.
    expect((await sim([30000], "50.00"))).toMatchObject({ parcels: 2, fee: { totalAmount: "22.00" } });
    // Effy's plan has free delivery over $80; a courier order of $500 is still charged.
    expect((await sim([9000], "500.00")).fee!.totalAmount).toBe("11.00");
    const lines = (await sim([1000, 9000], "50.00")).fee!.lines;
    expect(lines).toEqual([{ kind: "courier", amount: "20.00" }]);
  });

  it("courier delivery reaches an unlisted postcode only while it is on and a courier plan is active", async () => {
    const on = async (v: boolean) => q(`UPDATE public.delivery_settings SET courier_offered = $1 WHERE id = 1`, [v]);
    await on(true);
    expect((await coverage.check("7000")).matches[0]).toMatchObject({ coverage: "courier", reason: "courier_offered" });
    await pool.query(`UPDATE public.delivery_fee_plan SET is_active = false WHERE kind = 'courier'`);
    expect((await coverage.check("7000")).matches[0]).toMatchObject({ coverage: "none", reason: "courier_not_ready" });
    await on(false);
    expect((await coverage.check("7000")).matches[0]).toMatchObject({ coverage: "none", reason: "courier_off" });
  });
});

/** Each plan handler's guard level matches its verb; the simulator is the one POST a csa may use. */
/** Nothing can delete a fee plan, or change one except through `savePlan`. */
describe("077 - P9: an activated plan is changed or deleted by nothing", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const src = ["pricing.repository.ts", "pricing.service.ts", "repository.ts", "service.ts", "coverage.repository.ts"]
    .map((f) => readFileSync(resolve(dir, f), "utf8")).join("\n");

  it("no statement deletes a plan or its bands except the draft replace", () => {
    expect(src).not.toMatch(/DELETE FROM public\.delivery_fee_plan/);
    const bandDeletes = src.match(/DELETE FROM public\.delivery_(distance|weight)_band/g) ?? [];
    expect(bandDeletes).toHaveLength(2);
  });

  it("the one UPDATE of a plan's prices sits behind the activated check", () => {
    const repo = readFileSync(resolve(dir, "pricing.repository.ts"), "utf8");
    const check = repo.indexOf("if (row.activated_at) throw");
    const update = repo.indexOf("UPDATE public.delivery_fee_plan");
    expect(check).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(check);
    expect(repo.match(/UPDATE public\.delivery_fee_plan/g)).toHaveLength(1);
  });
});

describe("077 - P23: every plan route asks for the right level", () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../functions");
  const handlers = readdirSync(dir).filter((f) => f.startsWith("delivery-plan") && f.endsWith(".ts"));

  it("found them", () => {
    expect(handlers.sort()).toEqual([
      "delivery-plan-activate-v1-post.ts", "delivery-plan-update-v1-put.ts", "delivery-plans-create-v1-post.ts",
      "delivery-plans-list-v1-get.ts", "delivery-plans-simulate-v1-post.ts",
    ]);
  });

  it.each(handlers)("%s", (file) => {
    const src = readFileSync(resolve(dir, file), "utf8");
    const level = /guard\(event, scope, "(read|mutate)"\)/.exec(src)?.[1];
    const reads = file.endsWith("-get.ts") || file.includes("-simulate-");
    expect(level).toBe(reads ? "read" : "mutate");
    expect(src.indexOf("guard(event")).toBeLessThan(src.indexOf("try {"));
  });
});
