/**
 * 133: what checkout offers for a basket and an address. One coverage answer (`coverageForPostcode`), one day rule
 * (`days.ts`), one fee engine (`engine.ts`) - this file only puts them together. A serviced address answers Effy (the
 * next day, the choosable days, one fee) or courier (the estimate, one fee); nothing names a package or a warehouse.
 */
import { melbourneDate, type DeliveryRefusal } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { isReviewCustomer } from "../review/reads";
import { coverageForPostcode } from "./coverage";
import { choosableDays, cutoffAt, loadDayInputs, nextDeliveryDay, type DayInputs } from "./days";
import { courierFee, effyFee, feeLines, UnpricedDistanceError, UnpricedWeightError, type FeeBreakdown, type FeeLine } from "./engine";
import { courierValues, effyValues, loadActivePlan, NoActivePlanError, type Plan } from "./plan";

/** A listed postcode the active plan cannot price. Activation prevents it; if it happens the quote fails loud (never free) and the caller alarms. */
export class ListedPostcodeUnpricedError extends Error {
  constructor(planId: string, postcode: string, why: string) {
    super(`delivery: listed postcode ${postcode} could not be priced by plan ${planId} (${why})`);
    this.name = "ListedPostcodeUnpricedError";
  }
}

/**
 * An invariant, not a refusal: coverage said "courier" but no courier plan can price it (only possible by a race).
 * The log and alarm say why that is wrong.
 */
export class CourierNotPurchasableError extends Error {
  constructor(postcode: string, why: string) {
    super(`delivery: postcode ${postcode} is courier-only, and a courier order cannot be sold (${why})`);
    this.name = "CourierNotPurchasableError";
  }
}

/** One warehouse's share of the basket: its id (for the platform only) and total weight. */
export interface PackageInput {
  shopId: string;
  grams: number;
}

/** Every step and the customer lines. `breakdown` holds distance and plan prices (stored for staff); customers see `lines` and `totalCents`. */
export interface PricedFee {
  planId: string;
  planName: string;
  breakdown: FeeBreakdown;
  lines: FeeLine[];
  totalCents: number;
}

export interface EffyQuote {
  serviced: true;
  coverage: "effy";
  /** For the platform's use (the day rule, the order); a customer never sees them. */
  shopIds: string[];
  /** F1's next delivery day (yyyy-mm-dd, Effy's clock). */
  nextDay: string;
  /** The cut-off instant while `nextDay` is today; else null. */
  cutoffAt: Date | null;
  /** Open, not-full days from `nextDay` to today + days ahead. */
  choosableDays: string[];
  /** One fee whatever day is chosen (no surcharge, FR-010). */
  fee: PricedFee;
  /** Toward free delivery; null when unset or reached. */
  freeDeliveryRemainingCents: number | null;
  /** What the day was judged on, for the intent to re-judge a chosen day without another read. */
  dayInputs: DayInputs;
}

/** The order goes by courier, accepted by the customer: nothing to choose, one fee, an estimate, never a day. */
export interface CourierQuote {
  serviced: true;
  coverage: "courier";
  fee: PricedFee;
  /** The business's words ("usually 3-5 business days"); the order keeps a copy. */
  estimate: string;
  freeDeliveryRemainingCents: number | null;
}

export type QuoteResult = { serviced: false; coverage: "none"; refusal: DeliveryRefusal } | CourierQuote | EffyQuote;

export function distinctShops(pkgs: readonly PackageInput[]): string[] {
  return [...new Set(pkgs.map((p) => p.shopId))];
}

/** The Effy fee under `plan`: whole-order weight, the postcode's distance, the basket value. Calls the engine; adds nothing. */
export function priceEffyOrder(plan: Plan, postcode: string, km: number, grams: number, basketCents: number): PricedFee {
  try {
    const breakdown = effyFee({ km, grams, basketCents, plan: effyValues(plan) });
    return { planId: plan.id, planName: plan.name, breakdown, lines: feeLines(breakdown), totalCents: breakdown.totalCents };
  } catch (err) {
    if (err instanceof UnpricedDistanceError || err instanceof UnpricedWeightError) {
      throw new ListedPostcodeUnpricedError(plan.id, postcode, err.message);
    }
    throw err;
  }
}

/** The courier fee under `plan`: each warehouse's share in parcels (F3). Calls `courierFee`; reads nothing of Effy's plan. */
export function priceCourierOrder(plan: Plan, postcode: string, shareGrams: readonly number[], basketCents: number): PricedFee {
  try {
    const breakdown = courierFee({ shareGrams, basketCents, plan: courierValues(plan) });
    return { planId: plan.id, planName: plan.name, breakdown, lines: feeLines(breakdown), totalCents: breakdown.totalCents };
  } catch (err) {
    if (err instanceof UnpricedWeightError) throw new CourierNotPurchasableError(postcode, err.message);
    throw err;
  }
}

/** Grams per warehouse, in first-appearance order. */
export function shareGrams(pkgs: readonly PackageInput[]): number[] {
  const by = new Map<string, number>();
  for (const p of pkgs) by.set(p.shopId, (by.get(p.shopId) ?? 0) + p.grams);
  return [...by.values()];
}

export async function loadCourierEstimate(q: Queryable): Promise<string> {
  const row = (await q.query<{ courier_estimate: string }>(`SELECT courier_estimate FROM public.delivery_settings WHERE id = 1`)).rows[0];
  if (!row) throw new Error("delivery: delivery_settings has no row");
  return row.courier_estimate;
}

const remaining = (plan: Plan, basketCents: number): number | null =>
  plan.freeOverCents !== null && basketCents < plan.freeOverCents ? plan.freeOverCents - basketCents : null;

/**
 * Delivery for a postcode at `now`: one fee for the whole basket and, for Effy, the day. `basketCents` is
 * `basketValueCents(...)`. `customerId`'s own unpaid orders do not count against a day (null: a guest).
 */
export async function quote(
  q: Queryable,
  customerId: string | null,
  postcode: string,
  pkgs: readonly PackageInput[],
  now: Date,
  basketCents: number,
): Promise<QuoteResult> {
  // 129: a store review customer is offered the demo postcode; nobody else is.
  const review = customerId !== null && (await isReviewCustomer(q, customerId));
  const coverage = await coverageForPostcode(q, postcode, { review });
  const grams = pkgs.reduce((sum, p) => sum + p.grams, 0);

  if (coverage.kind === "courier") {
    let plan: Plan;
    try {
      plan = await loadActivePlan(q, "courier");
    } catch (err) {
      if (err instanceof NoActivePlanError) throw new CourierNotPurchasableError(postcode, "no active courier plan");
      throw err;
    }
    return {
      serviced: true, coverage: "courier",
      fee: priceCourierOrder(plan, postcode, shareGrams(pkgs), basketCents),
      estimate: await loadCourierEstimate(q),
      freeDeliveryRemainingCents: remaining(plan, basketCents),
    };
  }
  if (coverage.kind !== "effy") return { serviced: false, coverage: "none", refusal: "address_not_covered" };

  const plan = await loadActivePlan(q, "effy");
  // Every listed postcode has a distance; "no price" must never become "no charge".
  const km = coverage.distanceKm;
  if (km === null) throw new ListedPostcodeUnpricedError(plan.id, postcode, "no distance");

  const shopIds = distinctShops(pkgs);
  const dayInputs = await loadDayInputs(q, shopIds, now, { excludeCustomerId: customerId });
  const nextDay = nextDeliveryDay(now, dayInputs);
  if (nextDay === null) return { serviced: false, coverage: "none", refusal: "no_delivery_day" };

  return {
    serviced: true,
    coverage: "effy",
    shopIds,
    nextDay,
    // Only today is ever offered before its cut-off (F1), so "today" means the cut-off is still ahead.
    cutoffAt: nextDay === melbourneDate(now) ? cutoffAt(nextDay, dayInputs.settings) : null,
    choosableDays: choosableDays(now, dayInputs),
    fee: priceEffyOrder(plan, postcode, km, grams, basketCents),
    freeDeliveryRemainingCents: remaining(plan, basketCents),
    dayInputs,
  };
}
