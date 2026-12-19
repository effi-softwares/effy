/**
 * The customer's one word for an order (pilot fix 16): where the whole order has got to, rolled up on the server from
 * where each of its packages is (`customerStageOf` / `orderStageOf` in `@effy/edge-shared` status). One set of words
 * for every surface - customer-web, back-office's customer preview and the customer app, whose twin is
 * `OrderStageWords.kt`, pinned to `order-stage.fixtures.json` (as is this file, by `order-stage.test.ts`).
 *
 * The track is five steps. `attempt_failed`, `could_not_deliver` (135) and `sent_by_courier` (134) are not steps: each is
 * shown in place of "On the way" - where the order was when the attempt failed, or what it is doing once every courier part is sent. Nothing here
 * tells a customer how many warehouses filled the order.
 */
export const ORDER_STAGE_TRACK = ["confirmed", "packing", "scheduled", "on_the_way", "delivered"] as const;

export type OrderStage = (typeof ORDER_STAGE_TRACK)[number] | "attempt_failed" | "could_not_deliver" | "sent_by_courier";

export interface OrderStageWords {
  /** The badge and the step's name. */
  label: string;
  /** Under the step. */
  note: string;
}

export const ORDER_STAGE_WORDS: Record<OrderStage, OrderStageWords> = {
  confirmed: { label: "Confirmed", note: "We've received your payment" },
  packing: { label: "Being packed", note: "Your order is being picked" },
  scheduled: { label: "Scheduled", note: "Packed and waiting for its delivery time" },
  on_the_way: { label: "On the way", note: "Out for delivery" },
  delivered: { label: "Delivered", note: "Your order has arrived" },
  attempt_failed: { label: "Delivery attempt failed", note: "We couldn't deliver it. We'll try again on the next delivery day." },
  could_not_deliver: { label: "Couldn't be delivered", note: "We're refunding your items." },
  sent_by_courier: { label: "Sent by courier", note: "On its way with the courier" },
};

/** The step a stage is drawn at: a failed attempt and a sent courier order sit where "On the way" does. */
export function orderStageStep(stage: OrderStage): number {
  return stage === "attempt_failed" || stage === "could_not_deliver" || stage === "sent_by_courier"
    ? ORDER_STAGE_TRACK.indexOf("on_the_way")
    : ORDER_STAGE_TRACK.indexOf(stage);
}

/**
 * A courier order once it is sent (134): one "Track parcel" link per tracking link the order carries (never counted
 * in words), or one line when there is none yet.
 */
export const COURIER_TRACKING_WORDS = {
  track: "Track parcel",
  byEmail: "Tracking will follow by email",
} as const;
