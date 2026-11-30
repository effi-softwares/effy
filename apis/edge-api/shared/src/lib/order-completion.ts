// "Is this order finished, and if so tell the customer": one implementation for the driver's proof and
// back-office's recorded arrival. A rollup, not a max: an order is finished only when every package has
// arrived, the same rule `stageFor` applies to the customer's progress word.

import type { Queryable } from "./db";
import { notify } from "../notifications/notify";

/**
 * Notifies "your order arrived" only for the last package, in the arrival's own transaction: one notification,
 * delivered by push and email (the address snapshotted now). Order-scoped, so a repeat is a no-op.
 * @returns true when the order is now complete, whoever enqueued.
 */
export async function enqueueOrderDeliveredIfComplete(
  tx: Queryable,
  orderId: string,
): Promise<boolean> {
  // Complete ⇔ no package still coming lacks an arrival row, and at least one came. A package that cannot be supplied
  // or was withdrawn is coming no more (pilot fix 15): it used to hold the order open, so "delivered" was never sent.
  const complete = await tx.query<{ complete: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1
         FROM public.shop_fulfillment sf
    LEFT JOIN public.package_arrival pa ON pa.shop_fulfillment_id = sf.id
        WHERE sf.order_id = $1
          AND sf.status <> ALL($2::text[])
          AND pa.id IS NULL
     ) AND EXISTS (
       SELECT 1
         FROM public.shop_fulfillment sf
         JOIN public.package_arrival pa ON pa.shop_fulfillment_id = sf.id
        WHERE sf.order_id = $1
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
 * A package that will never reach the customer: the shop could not supply it, or the order was cancelled. It is left
 * out of the order's progress and of "is it all delivered" - it finished, without arriving.
 */
export const NOT_COMING: readonly string[] = ["unfulfillable", "withdrawn"];

// What the customer is told: one function for the shopper's page and the back-office console.

/** The customer's word (pilot fix 16: with "scheduled" and "attempt_failed", from `orderStages` in `status`). */
export type CustomerOrderStage = import("@effy/shared-types").OrderStage;

/** `ready_for_pickup` scores 1, not 2: packed on a shelf, possibly until tomorrow, it has not left. */
const STAGE_RANK: Record<string, number> = {
  pending: 0,
  received: 1,
  picking: 1,
  ready_for_pickup: 1,
  collected: 2,
  delivered: 3,
};
const STAGE_BY_RANK: readonly CustomerOrderStage[] = ["confirmed", "packing", "on_the_way", "delivered"];

/**
 * ⚠ COARSE: from shop statuses alone, so it cannot see the hub or a failed attempt. The word customers are SHOWN is
 * `orderStages` (`status/customer-stage.ts`, pilot fix 16); this one only decides whether a package move is worth a live
 * refresh of the customer's page (`customerViewChanged`).
 * The least advanced package's, revealing nothing of the fulfilment structure.
 * Packages that are not coming are left out (pilot fix 15): one the shop could not supply used to score 0 and pin the
 * order at "Confirmed" for good. With nothing left that is coming, the order says "Confirmed".
 */
export function stageFor(statuses: readonly string[]): CustomerOrderStage {
  const coming = statuses.filter((s) => !NOT_COMING.includes(s));
  if (coming.length === 0) return "confirmed";
  let least = 3;
  for (const s of coming) {
    // An unrecognised status scores 0, so it can never advance anyone's view.
    least = Math.min(least, STAGE_RANK[s] ?? 0);
  }
  return STAGE_BY_RANK[least]!;
}

/**
 * Did moving these packages change the customer's word? `before` is `after` with the moved packages set
 * back. Because the stage is the least advanced package's, a split order is told exactly as often as a
 * single-shop one.
 */
export function customerViewChanged(before: readonly string[], after: readonly string[]): boolean {
  if (stageFor(before) !== stageFor(after)) return true;
  // A package that can no longer be supplied changes the page even when the word does not: its items show as not
  // supplied (pilot fix 15).
  return before.some((s, i) => (s === "unfulfillable") !== (after[i] === "unfulfillable"));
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
