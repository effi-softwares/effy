// Never adds up a fee itself: the simulator calls checkout's engine with a plan loaded by id, so its answer equals the charge.
import { formatCents, LIMIT_REACHED, parseCents, pooled, SET_FULL_SENTENCE } from "@effy/edge-shared";
import {
  coverageForPostcode, feeDTO, loadActivePlan, loadPlan, normalizePostcode, parcelCents, priceCourierOrder, priceEffyOrder,
  type FeeBreakdown, type Plan, type PricedFee,
} from "@effy/edge-shared/delivery";
import { announce } from "@effy/edge-shared/live";
import type {
  FeePlanInput, FeePlanKind, FeePlanDTO, FeeSimulationDTO, FeeSimulationRequest, FeeSimulationStepDTO,
} from "@effy/shared-types";

import * as repo from "./pricing.repository";
import { getSettings } from "./service";
import { PricingError } from "./pricing.repository";

export { PricingError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AMOUNT = /^\d{1,7}(\.\d{1,2})?$/;
const MAX_KM = 5000;

/** After commit; never throws. */
const changed = (): Promise<void> => announce([{ scope: "ops", kind: "pricing" }]);

interface FieldError {
  field: string;
  message: string;
}

/** Every value error at once, so the form is fixed in one pass. */
class Fields {
  readonly errors: FieldError[] = [];
  add(field: string, message: string): void {
    this.errors.push({ field, message });
  }
  /** Cents, or null (with an error). */
  cents(field: string, v: unknown, { positive = false } = {}): number | null {
    if (typeof v !== "string" || !AMOUNT.test(v.trim())) {
      this.add(field, "must be an amount like 6.00");
      return null;
    }
    const c = parseCents(v.trim());
    if (positive && c <= 0) {
      this.add(field, "must be more than 0.00");
      return null;
    }
    return c;
  }
  optionalCents(field: string, v: unknown): number | null {
    return v === null || v === undefined || v === "" ? null : this.cents(field, v, { positive: true });
  }
}

/** Value errors are refused at save, before any check could surface as a 500. Gaps are allowed in a draft. */
export function normalise(body: unknown): FeePlanInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const f = new Fields();
  const kind = b.kind === "courier" ? "courier" : b.kind === "effy" ? "effy" : null;
  if (!kind) f.add("kind", "must be effy or courier");

  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 60) f.add("name", "a plan name is 2 to 60 characters");

  const step = f.cents("roundingStepAmount", b.roundingStepAmount, { positive: true });
  const floor = f.cents("floorAmount", b.floorAmount);
  const cap = f.cents("capAmount", b.capAmount, { positive: true });
  const base = f.cents("baseAmount", b.baseAmount ?? "0.00");
  const freeOver = f.optionalCents("freeOverAmount", b.freeOverAmount);
  const smallUnder = f.optionalCents("smallOrderUnderAmount", b.smallOrderUnderAmount);
  const smallFee = f.optionalCents("smallOrderFeeAmount", b.smallOrderFeeAmount);

  const onStep = (field: string, c: number | null, label: string) => {
    if (step && c !== null && c % step !== 0) f.add(field, `${label} must be a multiple of the rounding step (${formatCents(step)})`);
  };
  onStep("floorAmount", floor, "the minimum fee");
  onStep("capAmount", cap, "the maximum fee");
  onStep("smallOrderFeeAmount", smallFee, "the small-order fee");
  if (floor !== null && cap !== null && cap < floor) f.add("capAmount", "the maximum fee must be at least the minimum");
  if ((smallUnder === null) !== (smallFee === null)) {
    f.add(smallUnder === null ? "smallOrderUnderAmount" : "smallOrderFeeAmount", "set both the small-order amount and its fee, or neither");
  }
  if (smallUnder !== null && freeOver !== null && smallUnder >= freeOver) {
    f.add("smallOrderUnderAmount", "the small-order amount must be below the free-delivery amount - a basket cannot be both");
  }

  const distanceIn = Array.isArray(b.distanceBands) ? b.distanceBands : [];
  const weightIn = Array.isArray(b.weightBands) ? b.weightBands : [];
  // 133: a courier plan prices each parcel, up to its maximum weight; an Effy plan has no parcels.
  let maxParcelGrams: number | null = null;
  if (kind === "courier") {
    if (distanceIn.length > 0) f.add("distanceBands", "a courier plan is not priced by distance");
    if (smallUnder !== null) f.add("smallOrderUnderAmount", "a courier plan has no small-order fee");
    const g = Number(b.maxParcelGrams);
    if (!Number.isSafeInteger(g) || g < 1 || g > 100000) f.add("maxParcelGrams", "the heaviest parcel, in grams - a whole number from 1 to 100000");
    else maxParcelGrams = g;
  } else if (b.maxParcelGrams !== undefined && b.maxParcelGrams !== null && b.maxParcelGrams !== "") {
    f.add("maxParcelGrams", "an Effy plan prices the whole order, not parcels");
  }

  const distanceBands = distanceIn.map((raw, i) => {
    const d = (raw ?? {}) as Record<string, unknown>;
    const open = d.upperKm === null || d.upperKm === undefined || d.upperKm === "";
    const km = open ? null : Number(d.upperKm);
    if (km !== null && !(Number.isFinite(km) && km > 0 && km <= MAX_KM)) f.add(`distanceBands.${i}.upperKm`, `up to how many km - between 0 and ${MAX_KM}`);
    const add = f.cents(`distanceBands.${i}.addAmount`, d.addAmount);
    return { upperKm: km === null ? null : km.toFixed(2), addAmount: add === null ? "0.00" : formatCents(add) };
  });
  if (distanceBands.filter((d) => d.upperKm === null).length > 1) f.add("distanceBands", "only the last band can have no upper limit");
  if (new Set(distanceBands.map((d) => d.upperKm)).size < distanceBands.length) f.add("distanceBands", "two bands end at the same distance");

  const weightBands = weightIn.map((raw, i) => {
    const w = (raw ?? {}) as Record<string, unknown>;
    const grams = Number(w.upperGrams);
    if (!Number.isSafeInteger(grams) || grams <= 0) f.add(`weightBands.${i}.upperGrams`, "up to how many grams - a whole number above 0");
    const add = f.cents(`weightBands.${i}.addAmount`, w.addAmount);
    return { upperGrams: grams, addAmount: add === null ? "0.00" : formatCents(add) };
  });
  if (new Set(weightBands.map((w) => w.upperGrams)).size < weightBands.length) f.add("weightBands", "two bands end at the same weight");

  if (f.errors.length > 0) throw new PricingError(422, "invalid_plan", "check the highlighted values", { fields: f.errors });
  return {
    kind: kind!, name,
    baseAmount: formatCents(base!), distanceBands, weightBands,
    freeOverAmount: freeOver === null ? null : formatCents(freeOver),
    smallOrderUnderAmount: smallUnder === null ? null : formatCents(smallUnder),
    smallOrderFeeAmount: smallFee === null ? null : formatCents(smallFee),
    maxParcelGrams,
    roundingStepAmount: formatCents(step!), floorAmount: formatCents(floor!), capAmount: formatCents(cap!),
  };
}

function kindOf(v: unknown): FeePlanKind {
  if (v === undefined || v === null || v === "" || v === "effy") return "effy";
  if (v === "courier") return "courier";
  throw new PricingError(400, "invalid_request", "kind is effy or courier");
}

function idOf(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new PricingError(404, "plan_not_found", "that fee plan does not exist");
  return v;
}

export async function listPlans(kind: unknown): Promise<{ items: FeePlanDTO[] }> {
  return { items: await repo.listPlans(kindOf(kind)) };
}

export async function createPlan(body: unknown, sub: string): Promise<FeePlanDTO> {
  const input = normalise(body);
  if (await repo.isFull()) throw new PricingError(409, LIMIT_REACHED, SET_FULL_SENTENCE);
  const id = await repo.savePlan(null, input, sub);
  await changed();
  return (await repo.readPlan(id))!;
}

export async function replaceDraft(planId: unknown, body: unknown, sub: string): Promise<FeePlanDTO> {
  const id = idOf(planId);
  const input = normalise(body);
  await repo.savePlan(id, input, sub);
  await changed();
  return (await repo.readPlan(id))!;
}

export async function activatePlan(planId: unknown, body: unknown, sub: string): Promise<FeePlanDTO> {
  const id = idOf(planId);
  const confirm = (body as { confirmZeroFloor?: unknown } | null)?.confirmZeroFloor === true;
  await repo.activatePlan(id, sub, confirm);
  await changed();
  return (await repo.readPlan(id))!;
}

const km = (n: number) => `${Number(n.toFixed(2))} km`;
const kg = (grams: number) => `${Number((grams / 1000).toFixed(3))} kg`;

export function stepsOf(b: FeeBreakdown, plan: Plan): FeeSimulationStepDTO[] {
  const steps: FeeSimulationStepDTO[] = [];
  const amount = (c: number) => formatCents(c);
  if (b.kind === "effy") {
    steps.push({ label: "Base", detail: "every delivery starts here", amount: amount(b.baseCents) });
    steps.push({
      label: "Distance",
      detail: `${km(b.km ?? 0)} - ${b.distanceBandUpperKm === null ? "the last band, with no upper limit" : `the band up to ${km(b.distanceBandUpperKm)}`}`,
      amount: amount(b.distanceCents),
    });
    steps.push({
      label: "Weight",
      detail: `${kg(b.grams)} - ${b.weightBandUpperGrams === null ? "the heaviest band, which also prices everything above it" : `the band up to ${kg(b.weightBandUpperGrams)}`}`,
      amount: amount(b.weightCents),
    });
  } else {
    // 133: one step per parcel; staff see the parcels, a customer never does.
    (b.parcels ?? []).forEach((p, i) => {
      steps.push({
        label: `Parcel ${i + 1} (warehouse ${p.share + 1})`,
        detail: `${kg(p.grams)} - ${amount(p.baseCents)} plus ${p.weightBandUpperGrams === null ? "the heaviest band" : `the band up to ${kg(p.weightBandUpperGrams)}`}`,
        amount: amount(parcelCents(p)),
      });
    });
  }
  if (b.roundedCents !== b.rawCents) {
    steps.push({ label: "Rounded up", detail: `${amount(b.rawCents)} up to the next ${amount(plan.stepCents)}`, amount: amount(b.roundedCents) });
  }
  if (b.clamp === "floor") steps.push({ label: "Minimum fee", detail: `raised to the minimum of ${amount(plan.floorCents)}`, amount: amount(b.clampedCents) });
  if (b.clamp === "cap") steps.push({ label: "Maximum fee", detail: `held at the maximum of ${amount(plan.capCents)}`, amount: amount(b.clampedCents) });
  if (b.freeApplied) {
    steps.push({ label: "Free delivery", detail: `the basket (${amount(b.basketCents)}) reaches ${amount(plan.freeOverCents ?? 0)}`, amount: `-${amount(b.clampedCents)}` });
  }
  if (b.smallOrderCents > 0) {
    steps.push({ label: "Small-order fee", detail: `the basket (${amount(b.basketCents)}) is under ${amount(plan.smallOrderUnderCents ?? 0)}`, amount: amount(b.smallOrderCents) });
  }
  steps.push({ label: "Total", detail: "what the customer pays for delivery", amount: amount(b.totalCents) });
  return steps;
}

function stateOf(plan: Plan): "draft" | "active" | "retired" {
  return plan.isActive ? "active" : plan.activatedAt ? "retired" : "draft";
}

const intGrams = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/**
 * Read-only: loads, prices, writes and announces nothing. Effy: a listed postcode (its distance) or a typed distance,
 * the whole order's weight. Courier: one weight per warehouse. Beside an Effy fee, the cost model's cost per drop (F5).
 */
export async function simulate(body: unknown): Promise<FeeSimulationDTO> {
  const r = (body ?? {}) as Partial<FeeSimulationRequest>;
  const kind: FeePlanKind = r.kind === "courier" ? "courier" : "effy";
  if (typeof r.basketAmount !== "string" || !AMOUNT.test(r.basketAmount)) throw new PricingError(400, "invalid_request", "basket value is an amount like 54.00");
  const basketCents = parseCents(r.basketAmount);

  let plan: Plan;
  if (r.planId) {
    const found = await loadPlan(pooled, idOf(r.planId));
    if (!found) throw new PricingError(404, "plan_not_found", "that fee plan does not exist");
    if (found.kind !== kind) throw new PricingError(422, "plan_kind_mismatch", kind === "effy" ? "that is a courier plan" : "that is an Effy plan");
    plan = found;
  } else {
    plan = await loadActivePlan(pooled, kind).catch(() => {
      throw new PricingError(404, "plan_not_found", kind === "courier" ? "no courier plan is in force" : "no Effy plan is in force");
    });
  }

  let fee: PricedFee;
  let coverage: FeeSimulationDTO["coverage"] = null;
  let note: string | null = null;
  if (kind === "effy") {
    const grams = intGrams(r.grams);
    if (grams === null) throw new PricingError(400, "invalid_request", "weight is a whole number of grams above 0");
    let km: number;
    const postcode = typeof r.postcode === "string" && r.postcode.trim() !== "" ? normalizePostcode(r.postcode) : null;
    if (postcode) {
      const c = await coverageForPostcode(pooled, postcode);
      coverage = c.kind;
      if (c.kind !== "effy" || c.distanceKm === null) throw new PricingError(422, "unknown_postcode", `${postcode} is not on Effy's list`);
      km = c.distanceKm;
    } else {
      km = Number(r.km);
      if (!(Number.isFinite(km) && km >= 0 && km <= MAX_KM)) throw new PricingError(400, "invalid_request", "give a listed postcode, or a distance in km");
    }
    fee = priceEffyOrder(plan, postcode ?? "simulated", km, grams, basketCents);
  } else {
    const shares = Array.isArray(r.warehouseGrams) ? r.warehouseGrams.map(intGrams) : [];
    if (shares.length === 0 || shares.some((g) => g === null)) {
      throw new PricingError(400, "invalid_request", "give each warehouse's weight, in whole grams above 0");
    }
    fee = priceCourierOrder(plan, "simulated", shares as number[], basketCents);
    note = "A customer sees one Courier delivery line and never the number of parcels.";
  }

  const settings = await getSettings();
  const cost = kind === "effy" ? parseCents(settings.costPerDrop) : null;
  return {
    coverage,
    plan: { id: plan.id, name: plan.name, kind: plan.kind, state: stateOf(plan) },
    fee: feeDTO(fee),
    steps: stepsOf(fee.breakdown, plan),
    parcels: fee.breakdown.parcels ? fee.breakdown.parcels.length : null,
    costPerDrop: cost === null ? null : formatCents(cost),
    margin: cost === null ? null : `${fee.totalCents - cost < 0 ? "-" : ""}${formatCents(Math.abs(fee.totalCents - cost))}`,
    note,
  };
}
