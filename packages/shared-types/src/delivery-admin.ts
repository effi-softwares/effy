import type { ListPage } from "./list";
/**
 * Delivery: back-office configuration contracts, shared by the admin delivery domain and the console.
 * This surface validates a plan but never computes a customer fee (that is `@effy/edge-shared/delivery`).
 * Money, coordinates and km are decimal strings; grams, ordinals and counts are integers.
 */

import type { AustralianState, CoverageKind } from "./delivery";
import type { DeliveryFeeDTO } from "./delivery-fee";

/** A configured thing that is switched on or off. */
export type ActiveStatus = "active" | "disabled";

/** A weight slab within a plan (upper-bound band). */
export interface WeightBandDTO {
  upperGrams: number;
  addAmount: string;
}

// Fee plans

export type FeePlanKind = "effy" | "courier";

/** Derived, never stored: never activated, the one in force, or activated once and since replaced. */
export type FeePlanState = "draft" | "active" | "retired";

/** A distance band: deliveries up to `upperKm` add `addAmount`; `null` is "and beyond" (exactly one). */
export interface DistanceBandDTO {
  upperKm: string | null;
  addAmount: string;
}

/** Something a draft lacks before it can go live (a bad amount is a field error on save instead). One kind only needs attention. */
export type PlanGapCode =
  | "distance_bands_missing"
  | "distance_open_band_missing"
  | "weight_bands_missing"
  | "distance_not_monotonic"
  | "weight_not_monotonic"
  /** A courier plan's heaviest band does not reach its maximum parcel weight (133). */
  | "courier_top_band_below_parcel"
  | "floor_is_zero";

export interface PlanGapDTO {
  code: PlanGapCode;
  blocking: boolean;
  /** The facts the sentence needs (e.g. the two bands out of order). */
  detail: Record<string, string | number | null>;
}

/** What staff enter. The same shape creates a draft and replaces one. */
export interface FeePlanInput {
  kind: FeePlanKind;
  name: string;
  /** Effy: the base. Courier: the amount per parcel. */
  baseAmount: string;
  /** Effy only; empty for a courier plan. */
  distanceBands: DistanceBandDTO[];
  /** Effy: the whole order's weight. Courier: each parcel's. The heaviest band also prices everything above it. */
  weightBands: WeightBandDTO[];
  freeOverAmount: string | null;
  /** Effy only. Both set, or neither. */
  smallOrderUnderAmount: string | null;
  smallOrderFeeAmount: string | null;
  /** Courier only, required: the heaviest parcel in grams (a warehouse's share above it is split evenly). */
  maxParcelGrams: number | null;
  roundingStepAmount: string;
  floorAmount: string;
  capAmount: string;
}

/** A fee plan as staff see it. Exactly one is active per kind. */
export interface FeePlanDTO extends FeePlanInput {
  id: string;
  state: FeePlanState;
  gaps: PlanGapDTO[];
  createdBy: string;
  createdAt: string;
  activatedBy: string | null;
  activatedAt: string | null;
}

/** Try a plan: what would this delivery cost, and why? Read-only; the same engine as checkout. */
export interface FeeSimulationRequest {
  /** null: the active plan of `kind`. */
  planId: string | null;
  kind: FeePlanKind;
  /** Effy: a listed postcode (its distance), or `km` typed in. */
  postcode?: string | null;
  km?: string | null;
  basketAmount: string;
  /** Effy: the whole order's weight. */
  grams?: number | null;
  /** Courier: one weight per warehouse in the order. */
  warehouseGrams?: number[] | null;
}

export interface FeeSimulationStepDTO {
  label: string;
  detail: string;
  /** Signed 2-dp amount; empty for a step that only explains. */
  amount: string;
}

export interface FeeSimulationDTO {
  /** When a postcode was given: who delivers there. */
  coverage: CoverageKind | null;
  plan: { id: string; name: string; kind: FeePlanKind; state: FeePlanState } | null;
  /** What the customer would see; null when it cannot be priced. */
  fee: DeliveryFeeDTO | null;
  steps: FeeSimulationStepDTO[];
  /** Courier: how many parcels (staff only; a customer is never told). */
  parcels: number | null;
  /** Effy: the cost model's cost per drop (F5), and the fee less it (signed). */
  costPerDrop: string | null;
  margin: string | null;
  note: string | null;
}

/** One closed date: no Effy delivery that day. */
export interface ClosedDateDTO {
  day: string;
  note: string | null;
  /** Paid Effy orders already on this day; they keep it until staff change them. */
  paidOrders: number;
}

/** The simulator's cost model (F5): never a customer's fee. */
export interface CostModelDTO {
  driverPerHour: string;
  vanPerHour: string;
  dropsPerHour: string;
}

/**
 * 133: the delivery settings singleton - the day rules (Settings › Delivery days), the courier switch, its estimate,
 * the pricing point and the cost model (Settings › Delivery fees), and the vehicle check (Settings › Driver work).
 */
export interface DeliverySettingsDTO {
  /** "HH:MM" on Effy's clock: paid before it → today; after → the next delivery day. */
  cutoffTime: string;
  dailyOrderLimit: number;
  daysAhead: number;
  /** Delivery attempts before "Could not deliver" (135). */
  attemptsLimit: number;
  /**
   * The day's run times, "HH:MM" on Effy's clock, ascending (135): drivers leave with what is packed by then. 1-8, each
   * after the cut-off (422 `run_times_invalid`, 409 `run_time_before_cutoff`).
   */
  runTimes: string[];
  /** ISO weekdays, 1 = Monday … 7 = Sunday; never all seven. */
  closedWeekdays: number[];
  /** Today and later, ascending. */
  closedDates: ClosedDateDTO[];
  /** Courier delivery is offered off the list (while a courier plan is active). */
  courierOffered: boolean;
  /** The business's words, 1-80 characters ("usually 3-5 business days"). */
  courierEstimate: string;
  /** Where distances for the fee are measured from. */
  pricingPoint: { latitude: string; longitude: string };
  costModel: CostModelDTO;
  /** F5: (driver $/h + van $/h) ÷ drops per hour, computed by the server. */
  costPerDrop: string;
  /** Drivers check their vehicle once a day before being given work. */
  vehicleCheckRequired: boolean;
  /** On the answer to a save that moved the pricing point: computed distances recalculated, hand-entered ones flagged. */
  distances?: DistanceRecomputeDTO;
}

/** `PUT /admin/v1/delivery/settings`: every editable field. */
export type DeliverySettingsInput = Omit<DeliverySettingsDTO, "closedDates" | "costPerDrop" | "distances">;

/** `POST /admin/v1/delivery/closed-dates`. */
export interface ClosedDateInput {
  day: string;
  note?: string | null;
}

/** What moving the pricing point did to the list's distances. */
export interface DistanceRecomputeDTO {
  /** Computed distances that changed. */
  recomputed: number;
  /** Computed distances that came out the same, or could no longer be worked out and were kept. */
  unchanged: number;
  /** Hand-entered distances, left as they were and flagged for review. */
  manualFlagged: number;
}

// Effy delivery coverage: one flat list of postcodes (133). Staff contracts: they carry distances and reasons a
// customer contract must never carry.

/** How a listed postcode's distance was obtained. */
export type DistanceSource = "computed" | "manual";

/** Why a postcode has its answer; staff only. */
export type CoverageReason =
  | "listed" | "courier_offered" | "courier_off" | "unknown_postcode"
  /** Courier delivery is switched on, but no courier plan is active. */
  | "courier_not_ready";

/** One postcode on Effy's list. */
export interface CoveragePostcodeDTO {
  postcode: string;
  /** Every place the postcode covers, most addresses first. */
  places: string[];
  state: AustralianState | null;
  /** Straight-line km from the pricing point, 2-dp decimal string. */
  distanceKm: string;
  distanceSource: DistanceSource;
  /** A hand-entered distance to look at again (the pricing point moved, or it was backfilled). */
  needsReview: boolean;
}

/** `GET /admin/v1/delivery/coverage`: one page of the postcode list (a console list, 103) and its totals. */
export interface CoverageListDTO extends ListPage<CoveragePostcodeDTO> {
  counts: { listed: number; manualDistance: number; needsReview: number };
}

/** One result of the add dialog's place search: a postcode, with the place that matched. */
export interface CoveragePlaceResultDTO {
  postcode: string;
  state: AustralianState | null;
  /** The place name that matched what was typed (or the primary place, for a postcode search). */
  matched: string;
  /** Every place that comes with this postcode. */
  places: string[];
  listed: boolean;
  /** null: no place in the postcode has a location, so a distance must be entered by hand. */
  computedDistanceKm: string | null;
}

export interface CoveragePlaceSearchDTO {
  results: CoveragePlaceResultDTO[];
}

/** `POST /admin/v1/delivery/coverage/postcodes`: add or import (a pasted or uploaded list). */
export interface AddCoveragePostcodesRequest {
  postcodes: { postcode: string; manualDistanceKm?: string | null }[];
}

export interface AddCoveragePostcodesResult {
  added: string[];
  alreadyListed: string[];
  /** Not a four-digit postcode the place data knows, or no distance could be worked out and none was entered. */
  /** 135: `no_location` - the place data has no point for it, so no route can reach it (FR-053). */
  refused: { postcode: string; why: "malformed" | "no_distance" | "no_location" }[];
}

/** `PATCH /admin/v1/delivery/coverage/postcodes`: set the named postcodes' distance (by hand, or back to computed). */
export interface PatchCoveragePostcodesRequest {
  postcodes: string[];
  distance: { source: "manual"; km: string } | { source: "computed" };
}

/** One answer of the staff checker: the same answer checkout gives. */
export interface CoverageCheckDTO {
  postcode: string;
  places: string[];
  state: AustralianState | null;
  coverage: CoverageKind;
  reason: CoverageReason;
  distanceKm: string | null;
  distanceSource: DistanceSource | null;
}

/** `GET /admin/v1/delivery/coverage/check?q=`: one entry for a postcode, one per postcode for a place name. */
export interface CoverageCheckResultDTO {
  matches: CoverageCheckDTO[];
}
