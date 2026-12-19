// Wires the demo-work, review-order and history parts into the service's hooks and the upkeep's steps (129). Called once
// at module load by every fleet-review handler that may need them.
import { emitMetric, logger, metricNamespace, pooled, withTransaction, type Queryable } from "@effy/edge-shared";
import { createRefundRepository, createRefundService, stripeGateway } from "@effy/edge-shared/payments";
import { REVIEW_ORDER_HOURS, type ReviewSet } from "@effy/shared-types";
import {
  endDoneDemoSets,
  endDriverDemoSet,
  ensureDemoRoutes,
  ensureHistory,
  reviewCustomerOf,
  reviewCustomers,
  setsOn,
  topUpReviewPoints,
} from "@effy/edge-shared/review";

import { addUpkeepStep } from "./upkeep";
import { useReviewHooks } from "./service";

/**
 * One demo pass for the review sets whose access is on (135, C-24): finished or idle demo sets end, then every review
 * driver of a set that is on without a demo route gets a fresh one at their own set's demo warehouse. Returns how many
 * routes were built.
 */
export async function demoPass(now: Date = new Date()): Promise<number> {
  const sets = await setsOn(pooled);
  if (sets.length === 0) return 0;
  return withTransaction(async (tx: Queryable) => {
    await endDoneDemoSets(tx);
    let built = 0;
    for (const set of sets) built += (await ensureDemoRoutes(tx, set as ReviewSet, now)).length;
    return built;
  });
}

/** Review orders are cancelled through the one refund implementation (money logic lives once). */
const refundService = createRefundService({ repo: createRefundRepository(), gateway: stripeGateway });

/**
 * A store review order paid more than a day ago is cancelled with its points returned (research R6) - by the system,
 * as the customer would see any cancellation. Never a card: a review order is paid wholly in points.
 */
export async function cancelOldReviewOrders(): Promise<number> {
  const due = await pooled.query<{ id: string }>(
    `SELECT o.id::text AS id FROM public."order" o
      WHERE o.review = 'order' AND o.status = 'paid' AND o.placed_at < now() - make_interval(hours => $1)
      ORDER BY o.placed_at LIMIT 20`,
    [REVIEW_ORDER_HOURS],
  );
  let cancelled = 0;
  for (const o of due.rows) {
    try {
      await refundService.cancel({ orderId: o.id, customerId: null, actorKind: "system", actorSub: null });
      cancelled += 1;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), orderId: o.id }, "review: a review order was not cancelled");
    }
  }
  if (cancelled > 0) emitMetric(metricNamespace(), "review_orders_cancelled", cancelled);
  if (cancelled < due.rows.length) throw new Error("review: some review orders were not cancelled");
  return cancelled;
}

/**
 * One review customer, made ready (research R12, R13): points back up to the target, the saved demo address, the three
 * prepared orders; a new "cancelled" one is cancelled after its commit, through the refund service.
 */
export async function readyCustomer(customerId: string, now: Date): Promise<number> {
  const { changed, toCancel } = await withTransaction(async (tx: Queryable) => {
    const added = await topUpReviewPoints(tx, customerId, now);
    const h = await ensureHistory(tx, customerId, now);
    return { changed: (added > 0 ? 1 : 0) + h.made, toCancel: h.toCancel };
  });
  for (const orderId of toCancel) {
    await refundService.cancel({ orderId, customerId: null, actorKind: "system", actorSub: null });
  }
  return changed;
}

/** The daily part: every review customer, ready. */
export async function readyCustomers(now: Date): Promise<number> {
  let changed = 0;
  for (const id of await reviewCustomers(pooled)) changed += await readyCustomer(id, now);
  return changed;
}

let installed = false;

export function installReviewParts(): void {
  if (installed) return;
  installed = true;
  addUpkeepStep({ name: "demo", run: () => demoPass() });
  addUpkeepStep({ name: "orders", run: () => cancelOldReviewOrders() });
  addUpkeepStep({ name: "customers", daily: true, run: (now) => readyCustomers(now) });
  useReviewHooks({
    endDemoSet: async (tx, driverId, reason) => {
      await endDriverDemoSet(tx, driverId, reason);
    },
    afterTurnedOn: async (set: ReviewSet) => {
      const id = await reviewCustomerOf(pooled, set);
      if (id) await readyCustomer(id, new Date());
    },
    resetCustomer: async (customerId) => {
      await readyCustomer(customerId, new Date());
    },
    resetDriver: async (driverId) => {
      await withTransaction(async (tx: Queryable) => {
        await endDriverDemoSet(tx, driverId, "reset");
      });
      await demoPass();
    },
  });
}
