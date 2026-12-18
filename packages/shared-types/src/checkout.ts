/**
 * Checkout and payment contracts. The server owns the Stripe secret and computes the amount; the client
 * gets only a `clientSecret` (and the publishable key) and confirms exactly one PaymentIntent. The
 * webhook is the authoritative finalizer; confirm is a fallback.
 */

import type { WireInt } from "./cart";
import type { BillingDetailsDTO } from "./payment";

import type { DeliveryChoice } from "./delivery";
import type { DeliveryFeeDTO } from "./delivery-fee";
import type { OrderDeliveryDTO } from "./delivery-type";
import type { DeliveryInstructionsDTO } from "./delivery-instructions";

/** POST /v1/checkout/intent: create or locate the pending order and its PaymentIntent. */
export interface CreateCheckoutIntentRequest {
  /** The shipping address (required), snapshotted onto the order. */
  addressId: string;
  /** The billing address, when it differs; absent, null or equal to `addressId` means same as shipping. Never affects the amount. */
  billingAddressId?: string | null;
  /**
   * What the customer tells the driver for this order, or null. Normalised by the server with the
   * client's own rule (`normaliseDeliveryInstructions`); refused with a field error, never truncated.
   * The server stores what this request carries and never reads the address's saved default.
   */
  deliveryInstructions?: DeliveryInstructionsDTO | null;
  /**
   * The delivery type the client is showing. A mismatch with what applies now is 409 `delivery_type_changed` with a
   * fresh quote.
   */
  deliveryType: "effy" | "courier";
  /**
   * 133, Effy: the day the client showed (yyyy-mm-dd, Effy's clock). A kept day that is no longer the next day, or a
   * chosen day no longer choosable, is 409 `delivery_day_changed`; a day at its limit is 409 `day_full`.
   */
  deliveryDate?: string | null;
  /** 133, Effy: `next` when the customer kept the offered day, `chosen` when they picked a later one. */
  deliveryChoice?: DeliveryChoice | null;
  /** 133, courier: the customer accepted courier delivery. Without it a courier order is 409 `courier_not_accepted`. */
  courierAccepted?: boolean;
  /**
   * Set by a client rendering a provider-owned payment-method list (mobile), which needs a customer
   * session; always minted for the authenticated subject. There is no `billingDetails` here: they derive
   * from the order's snapshot.
   */
  wantsProviderMethodList?: boolean;
  /**
   * Points to pay with (whole, absent = 0). Refused rather than clamped: over usable is 409
   * `points_balance_changed`, over the total 422 `points_exceed_total`, a card remainder under the
   * provider minimum 422 `points_card_remainder_too_small`; each says what is possible.
   */
  pointsToUse?: WireInt;
  /**
   * The delivery total the client is showing. A different server total is 409 `delivery_fee_changed`
   * with a fresh quote, nothing written, so the customer sees it before paying.
   */
  shownDeliveryAmount?: string | null;
  /**
   * The promotions total (goods + delivery) the client is showing. A different server total is 409
   * `promotions_changed` with the current cart, nothing written.
   */
  expectedDiscount?: string | null;
  /**
   * The payable lines the checkout displayed. The server compares them, as a set, with what can be sold now; any
   * difference (a size marked unavailable, its warehouse paused or closed today) is 409 `item_unavailable` with nothing
   * charged. Never the shelf count (133). Required: a client that skipped it could be charged for a basket it never showed.
   */
  shownLines: ShownLine[];
}

/** One payable line as the checkout showed it (114). */
export interface ShownLine {
  variantId: string;
  quantity: WireInt;
}

/** The problem `code` when the lines shown differ from what can be sold now (133; was 114's `stock_changed`). */
export const ITEM_UNAVAILABLE_CODE = "item_unavailable";

/**
 * The one sentence a shopper reads with that refusal, on the website and the app (the app's twin is pinned to
 * checkout-words.fixtures.json). The cart, re-read after it, says which line changed in 054's existing words.
 */
export const ITEM_UNAVAILABLE_MESSAGE = "Some items in your cart changed while you were paying. Check your order, then pay again.";

/** The problem `code` when the promotions total differs from the one shown. */
export const PROMOTIONS_CHANGED_CODE = "promotions_changed";

/** The problem `code` when the delivery total differs from the one shown. */
export const DELIVERY_FEE_CHANGED_CODE = "delivery_fee_changed";

export interface CreateCheckoutIntentResponse {
  orderId: string;
  orderNumber: string;
  /** Authorizes confirming exactly this PaymentIntent. Never a secret key. */
  clientSecret: string;
  publishableKey: string;
  grandTotalAmount: string;
  currency: string;
  /** What delivery promotions took off the fee; absent or "0.00" when none. */
  deliveryDiscountAmount?: string;
  /** What was sold: who delivers, the day (Effy) or the estimate (courier). */
  delivery: OrderDeliveryDTO;
  /**
   * Authorizes a provider-owned payment-method list for this shopper. Mobile only (the web lists cards
   * from `GET /v1/payment-methods`); null elsewhere.
   */
  customerSessionSecret?: string | null;
  /**
   * The provider customer the session belongs to, present only beside `customerSessionSecret` (the mobile
   * SDKs take both). The secret is the credential; this id alone reaches no API. Never logged or accepted
   * as input.
   */
  customerId?: string | null;
  /** Whether the provider offers an instalment option for this intent, as the provider answers it. */
  payOverTimeAvailable?: boolean;
  /**
   * The billing details the client passes back at confirmation, derived from the order (the confirmed
   * delivery or billing address, plus the profile name), never from the request.
   */
  billingDetails?: BillingDetailsDTO | null;
  /** The points this order uses, their value, and what is left for the card. */
  pointsUsed?: WireInt;
  pointsAmount?: string;
  cardAmount?: string;
  /** True when points covered the whole order: already paid, `clientSecret` empty; go to the confirmation. */
  paidWithPoints?: boolean;
  /** The delivery charge inside `grandTotalAmount`, as lines. */
  deliveryFee?: DeliveryFeeDTO;
}

/**
 * What a customer can spend at checkout, on the quote; absent with no points. Offer up to min(usable,
 * total); the card part must be 0 or at least `cardMinimumAmount`.
 */
export interface CheckoutPointsDTO {
  usable: WireInt;
  centsPerPoint: WireInt;
  cardMinimumAmount: string;
}

/** POST /v1/checkout/confirm: the fallback finalizer for a delayed or missed webhook. */
export interface ConfirmCheckoutRequest {
  orderId: string;
}
