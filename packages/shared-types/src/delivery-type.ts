/**
 * Who delivers an order (Effy or a courier) and how every customer surface says it: checkout, the order list and page,
 * the receipt and its email print `deliverySummary`; the customer app's Kotlin twin is pinned to
 * `delivery-type.fixtures.json`. 133: an Effy order is said by its DAY (`arrivesLine`), a courier order by its estimate
 * (`courierSentence`) - never a window, a section or a parcel count.
 */
import { COVERAGE_LABEL } from "./delivery";
import { arrivesLine, courierSentence } from "./delivery-day";

/** Who delivers an order. One per order, whatever number of warehouses fill it. */
export type DeliveryType = "effy" | "courier";

/** An order's delivery, as a customer contract carries it. */
export interface OrderDeliveryDTO {
  type: DeliveryType;
  /** Effy: the delivery day (yyyy-mm-dd, Effy's clock). Null for a courier order. */
  date: string | null;
  /** Courier: the estimate as it was sold ("usually 3-5 business days"). Null for an Effy order. */
  courierEstimate: string | null;
}

/** The only place these words are written; they reuse the coverage labels. */
export const DELIVERY_TYPE_WORDS = {
  effy: COVERAGE_LABEL.effy,
  courier: COVERAGE_LABEL.courier,
} as const;

/** The line under "Courier delivery", at checkout and on the order alike: always the estimate, never a day. */
export function courierLines(estimate: string): string[] {
  return [courierSentence(estimate)];
}

/** What a customer surface prints for an order's delivery. */
export interface DeliverySummary {
  /** "Delivered by Effy" / "Courier delivery". */
  heading: string;
  lines: string[];
}

/** The fields `deliverySummary` reads; the customer's `OrderDTO` satisfies it. */
export interface DeliverySummaryInput {
  delivery: OrderDeliveryDTO;
}

/**
 * How an order is delivered, in the words every customer surface prints:
 *  courier → "Courier delivery" · "Courier delivery - usually 3-5 business days"
 *  Effy → "Delivered by Effy" · "Arrives today" / "Arrives tomorrow" / "Arrives Fri 19 Dec" (relative to `now`)
 */
export function deliverySummary(order: DeliverySummaryInput, now: Date): DeliverySummary {
  if (order.delivery.type === "courier") {
    return { heading: DELIVERY_TYPE_WORDS.courier, lines: courierLines(order.delivery.courierEstimate ?? "") };
  }
  return { heading: DELIVERY_TYPE_WORDS.effy, lines: order.delivery.date ? [arrivesLine(order.delivery.date, now)] : [] };
}

/** Who takes a package away from the warehouse, as warehouse staff read it. Never a day, a fee or a customer word. */
export type DeliveredBy = "effy_driver" | "courier";

/** The warehouse's two words; the customer's day words are never shown to a warehouse. */
export const DELIVERED_BY_WORDS = {
  effy_driver: "Effy driver",
  courier: "Courier",
} as const satisfies Record<DeliveredBy, string>;
