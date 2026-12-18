/**
 * Delivery: customer-facing contracts, shared by the backend, customer-web and the customer app. Money is
 * a 2-dp decimal string. Nothing here carries a distance, band, weight, fee plan or shop identity; the
 * fee is lines and a total (`delivery-fee.ts`).
 */

import type { CheckoutPointsDTO } from "./checkout";
import type { DeliveryFeeDTO } from "./delivery-fee";

/**
 * Who delivers to an address:
 *  effy the postcode is on Effy's list; Effy's drivers deliver
 *  courier not on the list, and courier delivery is offered there
 *  none neither reaches it
 * Decided only by `public.coverage_for_postcode`, when asked, never stored against an address. A
 * customer contract carries this value and nothing about why.
 */
export type CoverageKind = "effy" | "courier" | "none";

/** The only place these words are written: every response and customer screen renders them (`coverage.guard.test.ts`). */
export const COVERAGE_LABEL = {
  effy: "Delivered by Effy",
  courier: "Courier delivery",
} as const satisfies Record<Exclude<CoverageKind, "none">, string>;

/** The problem `code` of a request refused because nobody delivers to the address. */
export const COVERAGE_REFUSAL_CODE = "address_not_covered";

/** The one sentence a customer reads when nobody delivers to their address. */
export const COVERAGE_REFUSAL_SENTENCE = "Sorry, we can't deliver to this address.";

/** Australian state / territory - the closed set the place record uses. */
export type AustralianState = "ACT" | "NSW" | "NT" | "QLD" | "SA" | "TAS" | "VIC" | "WA";

/**
 * The delivery quote shown at checkout, captured server-side so the order is honoured at it (the client never sends a
 * fee). A serviced address answers exactly one of `effy` or `courier`; `none` carries `refusal`. No package, warehouse
 * or parcel count anywhere.
 */
export interface DeliveryQuoteDTO {
  postcode: string;
  serviced: boolean;
  /** Who delivers to this address. `courier` only when a courier order can be placed now. */
  coverage: CoverageKind;
  /** ISO datetime with Effy's offset; "" when not serviced. */
  expiresAt: string;
  /** The customer's spendable points, when they have any. */
  points?: CheckoutPointsDTO;
  /** How much more the basket needs for free delivery; null when there is no such amount or it is reached. */
  freeDeliveryRemainingAmount?: string | null;
  /** Exactly when `coverage` is `"effy"`: the next delivery day, the days the customer may choose, the one fee. */
  effy?: EffyDaysDTO | null;
  /** Exactly when `coverage` is `"courier"`: the estimate and one fee line; the customer must accept it. */
  courier?: CourierQuoteDTO | null;
  /**
   * Exactly when `coverage` is `"none"`: `address_not_covered` (say `COVERAGE_REFUSAL_SENTENCE`) or `no_delivery_day`
   * (say `DELIVERY_DAY_WORDS.noDeliveryDay`).
   */
  refusal?: DeliveryRefusal | null;
}

/** Why nothing can be delivered: nobody delivers there, or no delivery day is open (133). */
export type DeliveryRefusal = "address_not_covered" | "no_delivery_day";

/** 133: Effy delivers. The day is said through `arrivesLine`; the fee is the same for every day. */
export interface EffyDaysDTO {
  /** yyyy-mm-dd on Effy's clock: the day the rule gives (before the cut-off today, else the next open day). */
  nextDay: string;
  /** Set only while `nextDay` is today: the cut-off instant, for "Order within 1 h 20 m for today". */
  cutoffAt: string | null;
  /** Open, not-full days from `nextDay` to today + the days-ahead setting, ascending; always contains `nextDay`. */
  choosableDays: string[];
  /** The order's delivery charge, whichever day is chosen. */
  fee: DeliveryFeeDTO;
}

/** What a customer is told and charged when a courier delivers the order. */
export interface CourierQuoteDTO {
  /** The business's words, e.g. "usually 3-5 business days"; always printed through `courierSentence`. */
  estimate: string;
  /** One `courier` line (and `free_delivery` when its plan makes it free). */
  fee: DeliveryFeeDTO;
}

/** How the customer chose an Effy day: kept the next day, or picked a later one. */
export type DeliveryChoice = "next" | "chosen";

/**
 * Why an intent was refused over delivery: the `code` of a 409, with a fresh `quote`. Nothing is written and no money
 * moves; the customer sees the current answer and confirms again.
 */
export type DeliveryChoiceRefusalCode =
  /** A kept day is no longer the next day, or a chosen day is closed or out of range. */
  | "delivery_day_changed"
  /** The day reached its order limit. */
  | "day_full"
  /** Who delivers is not what the client showed. */
  | "delivery_type_changed"
  /** A courier order was not accepted. */
  | "courier_not_accepted"
  /** No delivery day is open. */
  | "no_delivery_day";

/** The body of a delivery refusal. */
export interface DeliveryChoiceRefusalDTO {
  code: DeliveryChoiceRefusalCode;
  /** The options as they stand now. */
  quote?: DeliveryQuoteDTO | null;
}
