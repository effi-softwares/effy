import { beforeEach, describe, expect, it, vi } from "vitest";

// Repository and live channel mocked; the SQL is proven in pricing.container.test.ts.
const repo = vi.hoisted(() => ({
  listPlans: vi.fn(),
  isFull: vi.fn(async () => false),
  readPlan: vi.fn(),
  savePlan: vi.fn(),
  activatePlan: vi.fn(),
  activePlanId: vi.fn(),
}));
vi.mock("./pricing.repository", async (orig) => ({ ...(await orig<typeof import("./pricing.repository")>()), ...repo }));
const announce = vi.hoisted(() => vi.fn());
vi.mock("@effy/edge-shared/live", () => ({ announce }));

import { courierFee, effyFee } from "@effy/edge-shared/delivery";
import type { Plan } from "@effy/edge-shared/delivery";

import { createPlan, normalise, replaceDraft, stepsOf } from "./pricing.service";

const SUB = "manager-sub";
const valid = {
  kind: "effy",
  name: "Spring 2026",
  baseAmount: "3.00",
  distanceBands: [{ upperKm: "10", addAmount: "0.00" }, { upperKm: null, addAmount: "4.00" }],
  weightBands: [{ upperGrams: 5000, addAmount: "0.00" }, { upperGrams: 20000, addAmount: "2.00" }],
  freeOverAmount: "80.00",
  smallOrderUnderAmount: "20.00",
  smallOrderFeeAmount: "3.00",
  roundingStepAmount: "0.50",
  floorAmount: "4.00",
  capAmount: "20.00",
};

const fieldsOf = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (err) {
    return ((err as { extra?: { fields?: { field: string }[] } }).extra?.fields ?? []).map((f) => f.field);
  }
  return [];
};

beforeEach(() => {
  vi.clearAllMocks();
  repo.savePlan.mockResolvedValue("plan-1");
  repo.readPlan.mockResolvedValue({ id: "plan-1" });
});

describe("normalise - value errors are refused at save, each named (077 research R12)", () => {
  it("accepts a whole plan and normalises its amounts", () => {
    expect(normalise(valid)).toMatchObject({
      kind: "effy", name: "Spring 2026", distanceBands: [{ upperKm: "10.00", addAmount: "0.00" }, { upperKm: null, addAmount: "4.00" }],
    });
  });

  it("a half-built draft is NOT a value error - missing bands come back as gaps, later", () => {
    expect(fieldsOf(() => normalise({ ...valid, distanceBands: [], weightBands: [] }))).toEqual([]);
  });

  it.each([
    ["an amount off the rounding step", { capAmount: "20.30" }, "capAmount"],
    ["a minimum above the maximum", { floorAmount: "30.00" }, "capAmount"],
    ["a small-order fee off the step", { smallOrderFeeAmount: "2.75" }, "smallOrderFeeAmount"],
    ["half of the small-order rule", { smallOrderFeeAmount: null }, "smallOrderFeeAmount"],
    ["a basket that would be both small and free", { smallOrderUnderAmount: "80.00" }, "smallOrderUnderAmount"],
    ["two open distance bands", { distanceBands: [{ upperKm: null, addAmount: "0" }, { upperKm: null, addAmount: "1.00" }] }, "distanceBands"],
    ["a distance in metres", { distanceBands: [{ upperKm: "12000", addAmount: "1.00" }] }, "distanceBands.0.upperKm"],
    ["a weight that is not whole grams", { weightBands: [{ upperGrams: 2.5, addAmount: "1.00" }] }, "weightBands.0.upperGrams"],
    ["a negative amount", { baseAmount: "-1.00" }, "baseAmount"],
    ["a parcel limit on an Effy plan", { maxParcelGrams: 22000 }, "maxParcelGrams"],
  ])("%s", (_what, over, field) => {
    expect(fieldsOf(() => normalise({ ...valid, ...over }))).toContain(field);
  });

  it("names every problem at once", () => {
    expect(fieldsOf(() => normalise({ ...valid, name: "", capAmount: "x", baseAmount: "-1" })).sort()).toEqual(["baseAmount", "capAmount", "name"]);
  });

  it("a courier plan is not priced by distance or basket size, and names its heaviest parcel", () => {
    const courier = { ...valid, kind: "courier", freeOverAmount: null };
    expect(fieldsOf(() => normalise(courier)).sort()).toEqual(["distanceBands", "maxParcelGrams", "smallOrderUnderAmount"]);
    expect(fieldsOf(() => normalise({ ...courier, distanceBands: [], smallOrderUnderAmount: null, smallOrderFeeAmount: null, maxParcelGrams: 22000 }))).toEqual([]);
    expect(fieldsOf(() => normalise({ ...courier, distanceBands: [], smallOrderUnderAmount: null, smallOrderFeeAmount: null, maxParcelGrams: 0 }))).toEqual(["maxParcelGrams"]);
  });
});

describe("saving", () => {
  it("creates a draft and tells an open Pricing screen", async () => {
    await createPlan(valid, SUB);
    expect(repo.savePlan).toHaveBeenCalledWith(null, expect.objectContaining({ name: "Spring 2026" }), SUB);
    expect(announce).toHaveBeenCalledWith([{ scope: "ops", kind: "pricing" }]);
  });

  it("a draft is named by a real id", async () => {
    await expect(replaceDraft("not-an-id", valid, SUB)).rejects.toMatchObject({ code: "plan_not_found" });
  });
});

describe("stepsOf - the simulator says how a fee was built, in words", () => {
  const plan: Plan = {
    id: "p", name: "P", kind: "effy", isActive: false, activatedAt: null, baseCents: 300,
    distanceBands: [{ upperKm: 10, addCents: 0 }, { upperKm: null, addCents: 400 }],
    weightBands: [{ upperGrams: 5000, addCents: 0 }, { upperGrams: 20000, addCents: 200 }],
    freeOverCents: 8000, smallOrderUnderCents: 2000, smallOrderFeeCents: 300, maxParcelGrams: 0,
    stepCents: 50, floorCents: 400, capCents: 2000,
  };
  const run = (km: number, grams: number, basketCents: number) => stepsOf(effyFee({ km, grams, basketCents, plan }), plan);

  it("every part, its band, and the total", () => {
    expect(run(25, 9000, 5000)).toEqual([
      { label: "Base", detail: "every delivery starts here", amount: "3.00" },
      { label: "Distance", detail: "25 km - the last band, with no upper limit", amount: "4.00" },
      { label: "Weight", detail: "9 kg - the band up to 20 kg", amount: "2.00" },
      { label: "Total", detail: "what the customer pays for delivery", amount: "9.00" },
    ]);
  });

  it("names the minimum and the small-order fee when they applied", () => {
    const steps = run(2, 100, 1500);
    expect(steps.map((s) => s.label)).toEqual(["Base", "Distance", "Weight", "Minimum fee", "Small-order fee", "Total"]);
    expect(steps.at(-1)!.amount).toBe("7.00");
  });

  it("names free delivery, and the total is nothing", () => {
    const steps = run(25, 9000, 9000);
    expect(steps.find((s) => s.label === "Free delivery")).toEqual({ label: "Free delivery", detail: "the basket (90.00) reaches 80.00", amount: "-9.00" });
    expect(steps.at(-1)!.amount).toBe("0.00");
  });
});

describe("stepsOf - a courier fee is one step per parcel", () => {
  const plan: Plan = {
    id: "c", name: "C", kind: "courier", isActive: false, activatedAt: null, baseCents: 1150,
    distanceBands: [], weightBands: [{ upperGrams: 5000, addCents: 0 }, { upperGrams: 22000, addCents: 400 }],
    freeOverCents: null, smallOrderUnderCents: null, smallOrderFeeCents: 0, maxParcelGrams: 22000,
    stepCents: 50, floorCents: 1150, capCents: 15000,
  };

  it("two warehouses, one of them heavy enough for two parcels", () => {
    const steps = stepsOf(courierFee({ shareGrams: [1000, 30000], basketCents: 5000, plan }), plan);
    expect(steps.map((s) => s.label)).toEqual(["Parcel 1 (warehouse 1)", "Parcel 2 (warehouse 2)", "Parcel 3 (warehouse 2)", "Total"]);
    expect(steps.map((s) => s.amount)).toEqual(["11.50", "15.50", "15.50", "42.50"]);
  });
});

describe("103 - the set of fee plans is capped", () => {
  it("refuses a new plan once the set is full, and writes nothing", async () => {
    repo.isFull.mockResolvedValueOnce(true);
    await expect(createPlan(valid, SUB)).rejects.toMatchObject({ status: 409, code: "limit_reached" });
    expect(repo.savePlan).not.toHaveBeenCalled();
  });
});
