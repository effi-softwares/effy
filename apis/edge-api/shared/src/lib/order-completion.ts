// "Is this order finished, and if so tell the customer": one implementation for every step that delivers a package
// (spec C's drop). A rollup, not a max: an order is finished only when every package still coming is delivered.

import type { Queryable } from "./db";
import { notify } from "../notifications/notify";
import { customerStageOf, orderStageOf } from "../status/customer-stage";

/**
 * Notifies "your order arrived" only for the last package, in the arrival's own transaction: one notification,
 * delivered by push and email (the address snapshotted now). Order-scoped, so a repeat is a no-op.
 * @returns true when the order is now complete, whoever enqueued.
 */
export async function enqueueOrderDeliveredIfComplete(
  tx: Queryable,
  orderId: string,
): Promise<boolean> {
  // Complete ⇔ every package still coming is delivered, and at least one is (134: the stored state says so).
  const complete = await tx.query<{ complete: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM public.shop_fulfillment sf
        WHERE sf.order_id = $1 AND sf.status <> ALL($2::text[]) AND sf.status <> 'delivered'
     ) AND EXISTS (
       SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = $1 AND sf.status = 'delivered'
     ) AS complete`,
    [orderId, NOT_COMING],
  );
  if (!complete.rows[0]?.complete) return false;

  // Push and email (the address snapshotted now), once per order.
  const who = (
    await tx.query<{ sub: string; email: string | null }>(
      `SELECT c.cognito_sub AS sub, c.email FROM public."order" o JOIN public.customer c ON c.id = o.customer_id WHERE o.id = $1`,
      [orderId],
    )
  ).rows;
  await notify(tx, {
    type: "order_delivered", recipients: who, subject: { entityId: orderId }, dedupeScope: orderId, channels: ["push", "email"],
  });
  return true;
}

/**
 * A package that will never reach the customer: its order was cancelled (134: can't supply cancels the whole order). It is left
 * out of the order's progress and of "is it all delivered" - it finished, without arriving.
 */
export const NOT_COMING: readonly string[] = ["cant_supply", "withdrawn"];

// What the customer is told: one function for the shopper's page and the back-office console.

/** The customer's word (pilot fix 16: with "scheduled" and "attempt_failed", from `orderStages` in `status`). */
export type CustomerOrderStage = import("@effy/shared-types").OrderStage;

/** `ready_for_pickup` scores 1, not 2: packed on a shelf, possibly until tomorrow, it has not left. */
/**
 * The customer's word from stored package states alone (134: the stored state IS where a package is, so this is the
 * same rule as `orderStages`, applied to states already in hand). Decides whether a package move is worth a live
 * refresh of the customer's page (`customerViewChanged`). Packages that are not coming are left out (pilot fix 15).
 */
export function stageFor(statuses: readonly string[]): CustomerOrderStage {
  return orderStageOf(statuses.map((s) => customerStageOf({ shopStatus: s, cancelCause: null })));
}

/**
 * Did moving these packages change the customer's word? `before` is `after` with the moved packages set back. Because
 * the stage is the least advanced package's, a split order is told exactly as often as a single-warehouse one.
 */
export function customerViewChanged(before: readonly string[], after: readonly string[]): boolean {
  return stageFor(before) !== stageFor(after);
}

/** Advisory (the cancel re-decides under the row lock). Closes when any shop begins. */
export function customerCancellable(orderStatus: string, statuses: readonly string[]): boolean {
  // Unpaid has nothing to return; cancelled is already cancelled.
  if (orderStatus !== "paid") return false;
  // Paid and not yet fanned out is the most cancellable an order ever is.
  return statuses.every((s) => s === "pending");
}

/**
 * Which refunds count as "refunded so far" against the ceiling: not `submitting` (nothing on its way),
 * but `failed` (staff must resolve it, or a bouncing retry could refund repeatedly). The issuing ceiling
 * also counts a refund in flight at that moment; displaying it would only flicker.
 */
export const COUNTED_REFUND_STATUSES: readonly string[] = ["submitted", "succeeded", "failed"];

export type CustomerRefundState = "on_its_way" | "completed" | "there_was_a_problem";

/** Five states become three. `failed` and `refused` read "there was a problem"; an unknown state reads "ON ITS WAY", never "completed". */
export function customerRefundState(internal: string): CustomerRefundState {
  if (internal === "succeeded") return "completed";
  if (internal === "failed" || internal === "refused") return "there_was_a_problem";
  return "on_its_way";
}

/** Toward "what you have been refunded": unlike the ceiling, `failed` is out (the money did not reach them). */
export const countsAsRefundedToCustomer = (internal: string): boolean =>
  internal !== "submitting" && customerRefundState(internal) !== "there_was_a_problem";
