// No request type has a `shopId` (scope comes from the operator's record via gate), and no type has
// a payment field.

import type { FieldIssue } from "../products/types";

/**
 * A package's stored state (134): the one fact its status word is read from. Spec C's driver steps write `with_driver`,
 * `delivered`, `returning` and `could_not_deliver`; the warehouse writes the rest; cancellation writes `withdrawn`.
 */
export type FulfillmentStatus =
  | "pending"
  | "received"
  | "picking"
  | "ready_for_pickup"
  /** Back in its warehouse after a failed delivery (every bag scanned in), packed, waiting for its next day. */
  | "returned"
  | "with_driver"
  | "delivered"
  | "returning"
  | "could_not_deliver"
  /** Sent by hand with a courier, optionally with a tracking link. */
  | "sent_by_courier"
  /** The warehouse could not supply it: the whole order was cancelled and refunded in full. */
  | "cant_supply"
  /** Set by cancellation, never by a warehouse. */
  | "withdrawn";

/**
 * States a client may request on the status route; the type is derived from the array so the route's runtime check can
 * never drift from it. Can't supply, Sent and the return scan have routes of their own.
 */
export const REQUESTABLE_TRANSITIONS = ["picking", "ready_for_pickup"] as const;

export type RequestableTransition = (typeof REQUESTABLE_TRANSITIONS)[number];

export type QueueState = "active" | "completed";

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

/** Has left its warehouse: blocks cancellation and can't supply. */
export const DEPARTED_STATUSES: readonly FulfillmentStatus[] = [
  "with_driver",
  "delivered",
  "sent_by_courier",
  "returning",
  "returned",
  "could_not_deliver",
];

/** On the day's batch, buy list and pack sheets: everything but a cancelled package. */
export const STILL_COMING: readonly FulfillmentStatus[] = [
  "pending",
  "received",
  "picking",
  "ready_for_pickup",
  "returned",
  "with_driver",
  "delivered",
  "returning",
  "could_not_deliver",
  "sent_by_courier",
];

/** Packed and in the warehouse, waiting to go: what "Waiting for the rest of the order" and completeness read. */
export const PACKED_IN_WAREHOUSE: readonly FulfillmentStatus[] = ["ready_for_pickup", "returned"];

/**
 * The legal edges as data, one table (data-model.md). Edges into `cant_supply` and `withdrawn` are written only by the
 * one cancellation (`@effy/edge-shared/payments`), `sent_by_courier` only by Sent, `returned` only by the return scan,
 * and spec C's by its driver steps - this table states them so every writer checks the same edges.
 */
export const LEGAL_TRANSITIONS: ReadonlyMap<FulfillmentStatus, readonly FulfillmentStatus[]> = new Map<
  FulfillmentStatus,
  readonly FulfillmentStatus[]
>([
  ["received", ["picking"]],
  ["picking", ["ready_for_pickup"]],
  // The one reversal; a courier package leaves by Sent; an Effy package with its driver (C).
  ["ready_for_pickup", ["picking", "sent_by_courier", "with_driver"]],
  ["returned", ["ready_for_pickup", "with_driver", "could_not_deliver"]],
  ["with_driver", ["delivered", "returning"]],
  ["returning", ["returned"]],
]);

export function isLegalTransition(from: FulfillmentStatus, to: FulfillmentStatus): boolean {
  return (LEGAL_TRANSITIONS.get(from) ?? []).includes(to);
}

/**
 * Who takes the package away, in one of two words, and the batch day it is packed for. No name, company or tracking.
 */
export interface DeliveryPromise {
  deliveredBy: "effy_driver" | "courier";
  /** YYYY-MM-DD on Effy's clock. */
  day: string;
}

/** Counts are this shop's portion only. */
export interface FulfillmentSummary {
  id: string;
  orderNumber: string;
  placedAt: Date;
  status: FulfillmentStatus;
  stateChangedAt: Date;
  itemCount: number;
  gatheredCount: number;
  promise: DeliveryPromise;
}

/** Snapshotted at placement. */
export interface FulfillmentDelivery {
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
}

/** One line, in absolute quantities. No "packed short" (134). */
export interface FulfillmentItem {
  orderItemId: string;
  name: string;
  variantLabel: string | null;
  /** Effy's code for the variant as sold. */
  variantCode: string | null;
  sku: string | null;
  gtin: string | null;
  imageUrl: string | null;
  orderedQuantity: number;
  gatheredQuantity: number;
  /** Not on the shelf at payment; null when the shelf count was not known. */
  toBuyQuantity: number | null;
}

/** No order-level total: it would leak other shops' lines. */
export interface FulfillmentDetail {
  id: string;
  orderId: string;
  orderNumber: string;
  placedAt: Date;
  status: FulfillmentStatus;
  stateChangedAt: Date;
  promise: DeliveryPromise;
  delivery: FulfillmentDelivery;
  items: FulfillmentItem[];
}

export type FulfillmentErrorKind = "validation" | "conflict" | "not_found" | "unprocessable";

export class FulfillmentError extends Error {
  constructor(
    readonly kind: FulfillmentErrorKind,
    message: string,
    readonly fields?: FieldIssue[],
    /** A machine-readable refusal (`labels_not_printed`, …) sent as the problem `type`. */
    readonly code?: string,
  ) {
    super(message);
    this.name = "FulfillmentError";
  }
}

export function isFulfillmentError(err: unknown): err is FulfillmentError {
  return err instanceof FulfillmentError;
}
