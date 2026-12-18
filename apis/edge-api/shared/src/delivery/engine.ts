/**
 * The one delivery fee engine: pure, and the only place fee parts are added up (`fee.guard.test.ts`).
 * Checkout prices with `effyFee` / `courierFee`; the back-office simulator calls the same functions with a plan
 * loaded by id. One fee per order, in integer cents. There is no surcharge of any kind (133): the day never enters.
 *
 *  Effy (F2):    raw = base + distance band + weight band (the whole order)
 *                delivery = clamp( roundUpToStep(raw), floor, cap )
 *                basket ≥ free-over → delivery = 0
 *                basket < small-under → + small-order fee (outside the rounding and the cap)
 *  Courier (F3): each warehouse's items travel as ceil(grams ÷ max parcel) parcels of equal weight;
 *                raw = Σ (base + weight band(parcel)); delivery = clamp( roundUpToStep(raw), floor, cap );
 *                free only at the courier plan's own free-over amount. Said as ONE line; no parcel count shown.
 *
 * Round up, never down. Floor and cap are multiples of the step, so every result is.
 */

/** A basket of `upperGrams` or less adds `addCents`. */
export interface WeightBand {
  upperGrams: number;
  addCents: number;
}

/** A delivery of `upperKm` or less adds `addCents`; `upperKm` null is the open-ended band. */
export interface DistanceBand {
  upperKm: number | null;
  addCents: number;
}

interface Rounding {
  /** Rounding step (> 0). */
  stepCents: number;
  /** Minimum fee (≥ 0, a multiple of the step). */
  floorCents: number;
  /** Maximum fee (> 0, a multiple of the step, ≥ floor). */
  capCents: number;
}

export interface EffyPlanValues extends Rounding {
  baseCents: number;
  distanceBands: readonly DistanceBand[];
  /** The largest `upperGrams` is the open-ended top. */
  weightBands: readonly WeightBand[];
  /** Free at or above this basket value; null = never free. */
  freeOverCents: number | null;
  /** A basket below this pays `smallOrderFeeCents` on top; null = none. */
  smallOrderUnderCents: number | null;
  smallOrderFeeCents: number;
}

/** Per parcel: a flat amount plus the parcel's weight band; no distance. */
export interface CourierPlanValues extends Rounding {
  baseCents: number;
  weightBands: readonly WeightBand[];
  /** The heaviest a parcel may be; a warehouse's share above it is split evenly into more parcels. */
  maxParcelGrams: number;
  /** The courier plan's own free-delivery amount; Effy's never applies to a courier order. */
  freeOverCents: number | null;
}

/** One courier parcel as priced. */
export interface ParcelPrice {
  /** Which warehouse share it belongs to (its index in the input), never a warehouse's identity. */
  share: number;
  grams: number;
  baseCents: number;
  weightCents: number;
  /** null = above the heaviest band (the heaviest band applies). */
  weightBandUpperGrams: number | null;
}

/** No open-ended band; activation refuses such a plan. */
export class UnpricedDistanceError extends Error {
  constructor(readonly km: number) {
    super(`delivery: no distance band prices ${km} km`);
    this.name = "UnpricedDistanceError";
  }
}

/** No weight bands at all; activation refuses such a plan. */
export class UnpricedWeightError extends Error {
  constructor(readonly grams: number) {
    super(`delivery: no weight band prices ${grams} g`);
    this.name = "UnpricedWeightError";
  }
}

/** Every step of one fee, in order: what staff are shown and what an order keeps. */
export interface FeeBreakdown {
  kind: "effy" | "courier";
  /** null for a courier fee. */
  km: number | null;
  grams: number;
  basketCents: number;
  baseCents: number;
  distanceCents: number;
  /** null = the open-ended band (and always for a courier fee). */
  distanceBandUpperKm: number | null;
  weightCents: number;
  weightBandUpperGrams: number | null;
  /** Courier only: every parcel priced (base and weight above are their sums). null for Effy. */
  parcels: ParcelPrice[] | null;
  /** base + distance + weight. */
  rawCents: number;
  roundedCents: number;
  /** Which limit moved the rounded amount, if either did. */
  clamp: "floor" | "cap" | null;
  /** After rounding and limits, before the free-delivery rule. */
  clampedCents: number;
  freeApplied: boolean;
  /** `clampedCents`, or 0 when free. */
  deliveryCents: number;
  smallOrderCents: number;
  /** deliveryCents + smallOrderCents: the order's delivery total. */
  totalCents: number;
}

export type FeeLineKind = "delivery" | "courier" | "small_order" | "free_delivery";

/** `cents` is negative only for `free_delivery`. */
export interface FeeLine {
  kind: FeeLineKind;
  cents: number;
}

/** Goods after promotions, before delivery, GST included. Points are not subtracted: they are a way of paying. */
export function basketValueCents(itemSubtotalCents: number, discountCents: number): number {
  return Math.max(0, itemSubtotalCents - discountCents);
}

/** The smallest `upperKm` ≥ km (a boundary takes the lower band), else the open-ended band. */
export function distanceBandFor(km: number, bands: readonly DistanceBand[]): DistanceBand {
  let fit: DistanceBand | undefined;
  let open: DistanceBand | undefined;
  for (const b of bands) {
    if (b.upperKm === null) open = b;
    else if (b.upperKm >= km && (!fit || b.upperKm < (fit.upperKm as number))) fit = b;
  }
  const band = fit ?? open;
  if (!band) throw new UnpricedDistanceError(km);
  return band;
}

/** The smallest `upperGrams` ≥ grams, or the heaviest band. */
export function weightBandFor(grams: number, bands: readonly WeightBand[]): WeightBand & { open: boolean } {
  let fit: WeightBand | undefined;
  let top: WeightBand | undefined;
  for (const b of bands) {
    if (b.upperGrams >= grams && (!fit || b.upperGrams < fit.upperGrams)) fit = b;
    if (!top || b.upperGrams > top.upperGrams) top = b;
  }
  if (fit) return { ...fit, open: false };
  // No band is not "adds nothing": that would make a missing row cheaper.
  if (!top) throw new UnpricedWeightError(grams);
  return { ...top, open: true };
}

/** Rounded up to the step, then held between floor and cap. */
function settle(rawCents: number, r: Rounding): { rounded: number; clamped: number; clamp: "floor" | "cap" | null } {
  const rounded = Math.ceil(rawCents / r.stepCents) * r.stepCents;
  if (rounded < r.floorCents) return { rounded, clamped: r.floorCents, clamp: "floor" };
  if (rounded > r.capCents) return { rounded, clamped: r.capCents, clamp: "cap" };
  return { rounded, clamped: rounded, clamp: null };
}

export interface EffyFeeInput {
  km: number;
  grams: number;
  /** `basketValueCents(...)`. */
  basketCents: number;
  plan: EffyPlanValues;
}

export function effyFee(input: EffyFeeInput): FeeBreakdown {
  const { plan } = input;
  const distance = distanceBandFor(input.km, plan.distanceBands);
  const weight = weightBandFor(input.grams, plan.weightBands);

  const rawCents = plan.baseCents + distance.addCents + weight.addCents;
  const settled = settle(rawCents, plan);

  const freeApplied = plan.freeOverCents !== null && input.basketCents >= plan.freeOverCents;
  const deliveryCents = freeApplied ? 0 : settled.clamped;
  const smallOrderCents =
    plan.smallOrderUnderCents !== null && input.basketCents < plan.smallOrderUnderCents ? plan.smallOrderFeeCents : 0;

  return {
    kind: "effy",
    km: input.km,
    grams: input.grams,
    basketCents: input.basketCents,
    baseCents: plan.baseCents,
    distanceCents: distance.addCents,
    distanceBandUpperKm: distance.upperKm,
    weightCents: weight.addCents,
    weightBandUpperGrams: weight.open ? null : weight.upperGrams,
    parcels: null,
    rawCents,
    roundedCents: settled.rounded,
    clamp: settled.clamp,
    clampedCents: settled.clamped,
    freeApplied,
    deliveryCents,
    smallOrderCents,
    totalCents: deliveryCents + smallOrderCents,
  };
}

/**
 * A warehouse share's parcels: ceil(grams ÷ max) of them (at least one), the weight shared evenly in whole grams (the
 * remainder one gram at a time to the first parcels), so the parts always add up to the share.
 */
export function splitParcels(grams: number, maxParcelGrams: number): number[] {
  const g = Math.max(0, Math.round(grams));
  const n = Math.max(1, Math.ceil(g / maxParcelGrams));
  const each = Math.floor(g / n);
  const extra = g - each * n;
  return Array.from({ length: n }, (_, i) => each + (i < extra ? 1 : 0));
}

/** One parcel's price before the order is rounded and clamped (staff's simulator shows it per parcel). */
export function parcelCents(p: ParcelPrice): number {
  return p.baseCents + p.weightCents;
}

export interface CourierFeeInput {
  /** One weight per warehouse in the order: each warehouse's items travel separately. */
  shareGrams: readonly number[];
  basketCents: number;
  plan: CourierPlanValues;
}

/** Per parcel (F3): base + weight band each, summed, rounded up, clamped, free only at the plan's own amount. */
export function courierFee(input: CourierFeeInput): FeeBreakdown {
  const { plan } = input;
  const parcels: ParcelPrice[] = [];
  input.shareGrams.forEach((g, share) => {
    for (const grams of splitParcels(g, plan.maxParcelGrams)) {
      const weight = weightBandFor(grams, plan.weightBands);
      parcels.push({
        share, grams, baseCents: plan.baseCents, weightCents: weight.addCents,
        weightBandUpperGrams: weight.open ? null : weight.upperGrams,
      });
    }
  });
  const baseCents = parcels.reduce((sum, p) => sum + p.baseCents, 0);
  const weightCents = parcels.reduce((sum, p) => sum + p.weightCents, 0);
  const rawCents = baseCents + weightCents;
  const settled = settle(rawCents, plan);
  const freeApplied = plan.freeOverCents !== null && input.basketCents >= plan.freeOverCents;
  const deliveryCents = freeApplied ? 0 : settled.clamped;

  return {
    kind: "courier",
    km: null,
    grams: input.shareGrams.reduce((sum, g) => sum + g, 0),
    basketCents: input.basketCents,
    baseCents,
    distanceCents: 0,
    distanceBandUpperKm: null,
    weightCents,
    weightBandUpperGrams: null,
    parcels,
    rawCents,
    roundedCents: settled.rounded,
    clamp: settled.clamp,
    clampedCents: settled.clamped,
    freeApplied,
    deliveryCents,
    smallOrderCents: 0,
    totalCents: deliveryCents,
  };
}

/** Customer lines, always summing to `totalCents`; zero lines omitted. A courier fee is ONE `courier` line. */
export function feeLines(b: FeeBreakdown): FeeLine[] {
  const lines: FeeLine[] = [];
  if (b.clampedCents > 0) lines.push({ kind: b.kind === "courier" ? "courier" : "delivery", cents: b.clampedCents });
  if (b.smallOrderCents > 0) lines.push({ kind: "small_order", cents: b.smallOrderCents });
  if (b.freeApplied && b.clampedCents > 0) lines.push({ kind: "free_delivery", cents: -b.clampedCents });
  return lines;
}
