/**
 * Shop fulfilment contracts: what a shop sees of an order, its own portion and lines only. No shop
 * identifier in any request (scope comes from the operator's record), and no payment field or
 * order-level total in any response (a total would reveal other shops' lines).
 */

import type { DeliveredBy } from "./delivery-type";

/**
 * A package's stored state (134): the one fact its status word is read from (`packageStatus` in @effy/edge-shared).
 * `pending` is written at payment; `received` means a person opened it. Spec C's driver steps write `with_driver`,
 * `delivered`, `returning` and `could_not_deliver`; the warehouse writes the rest.
 */
export type FulfillmentStatus =
  | "pending"
  | "received"
  | "picking"
  | "ready_for_pickup"
  /** Back in its warehouse after a failed delivery, packed, waiting for its next day's run. */
  | "returned"
  | "with_driver"
  | "delivered"
  | "returning"
  | "could_not_deliver"
  | "sent_by_courier"
  /** The warehouse could not supply it: the whole order was cancelled and refunded in full (134). */
  | "cant_supply"
  /** Set by cancellation, never by a warehouse. */
  | "withdrawn";

/** Which slice of the queue to read. */
export type FulfillmentQueueState = "active" | "completed";

/** States that count as outstanding work vs finished business. */
export const ACTIVE_STATUSES: readonly FulfillmentStatus[] = ["pending", "received", "picking"];
export const COMPLETED_STATUSES: readonly FulfillmentStatus[] = [
  "ready_for_pickup",
  "returned",
  "with_driver",
  "delivered",
  "returning",
  "could_not_deliver",
  "sent_by_courier",
  "cant_supply",
  "withdrawn",
];

/**
 * Who takes the package away and on which day's batch it is (134). The day is the order's delivery day, or for a
 * courier order the batch of the first cut-off after payment. No driver name, courier company or reference.
 */
export interface DeliveryPromiseDTO {
  /** Who takes this package away. Print it through `DELIVERED_BY_WORDS`. */
  deliveredBy: DeliveredBy;
  /** YYYY-MM-DD on Effy's clock: the batch this package belongs to. */
  day: string;
}

/** A row in the shop's order queue (GET /shop/v1/fulfillments). */
export interface FulfillmentSummaryDTO {
  /** shop_fulfillment.id: the portion, not the order. */
  id: string;
  orderNumber: string;
  /** ISO 8601: when the customer placed the order. */
  placedAt: string;
  status: FulfillmentStatus;
  /** ISO 8601: when the portion last changed state (time-in-state). */
  stateChangedAt: string;
  /** Items this shop must gather; never the order's total count. */
  itemCount: number;
  gatheredCount: number;
  promise: DeliveryPromiseDTO;
}

export interface FulfillmentQueueDTO {
  items: FulfillmentSummaryDTO[];
}

/** The delivery context a shop needs to prepare and label the order, snapshotted at placement. */
export interface FulfillmentDeliveryDTO {
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
}

/** One line to pick, in absolute quantities. There is no "packed short" (134): a line is gathered or the order can't be supplied. */
export interface FulfillmentItemDTO {
  orderItemId: string;
  name: string;
  /** The variant's label as sold ("1 kg"); null with no options. A picker never guesses the size. */
  variantLabel?: string | null;
  /** Effy's code for the variant as sold (V + 6). */
  variantCode?: string | null;
  sku: string | null;
  /** The variant's barcode as sold. */
  gtin?: string | null;
  /** Presigned; may be absent. */
  imageUrl: string | null;
  orderedQuantity: number;
  gatheredQuantity: number;
  /** Not on the shelf at payment: buy it from a supplier. Null when the shelf count was not known. */
  toBuyQuantity: number | null;
}

/** The pick screen (GET /shop/v1/fulfillments/{id}). */
export interface FulfillmentDetailDTO {
  id: string;
  /** The order's own id. Not a disclosure: other warehouses' packages and order-level money stay absent. */
  orderId: string;
  orderNumber: string;
  placedAt: string;
  status: FulfillmentStatus;
  stateChangedAt: string;
  promise: DeliveryPromiseDTO;
  delivery: FulfillmentDeliveryDTO;
  /** This shop's lines only; never another shop's, never an order-level total. */
  items: FulfillmentItemDTO[];
}

/**
 * Advance or reverse a package (POST /shop/v1/fulfillments/{id}/status). `ready_for_pickup → picking` is the one
 * reversal. Can't supply, Sent and the return scan have routes of their own (134).
 */
export type RequestableTransition = "picking" | "ready_for_pickup";

export interface TransitionRequest {
  to: RequestableTransition;
}
