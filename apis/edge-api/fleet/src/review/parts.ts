// Wires the demo-work, review-order and history parts into the service's hooks and the upkeep's steps (129). Called once
// at module load by every fleet-review handler that may need them.
import { emitMetric, logger, metricNamespace, pooled, withTransaction, type Queryable } from "@effy/edge-shared";
import { createRefundRepository, createRefundService, stripeGateway } from "@effy/edge-shared/payments";
import { REVIEW_ORDER_HOURS, type ReviewSet } from "@effy/shared-types";
import {
  advanceDemoSets,
  buildDemoSet,
  driversWithoutDemoWork,
  endDoneDemoSets,
  endDriverDemoSet,
  ensureHistory,
  keepDemoOpen,
  reviewCustomerOf,
  reviewCustomers,
  setsOn,
  topUpReviewPoints,
  type CommitDemoRound,
} from "@effy/edge-shared/review";

import { commitWave, tryPassLock } from "../planner/repository";
import type { PlannablePackage, WavePlan } from "../planner/types";

import { addUpkeepStep } from "./upkeep";
import { useReviewHooks } from "./service";

/**
 * A demo round, committed by the planner's own round writer (research R10): the same rows, stops, hub check-in and
 * "run assigned" push as real work. One driver, one round.
 */
export const commitDemoRound: CommitDemoRound = async (tx, round) => {
  const plan: WavePlan = {
    kind: round.kind,
    plannedFor: new Date(),
    deadlineAt: round.deadlineAt,
    windowStartAt: round.windowStartAt,
    assignments: new Map([[round.driverId, round.packages as PlannablePackage[]]]),
    additions: new Map(),
    unassigned: [],
    notes: new Map(round.packages.map((p) => [p.packageId, "Demo work for a store reviewer"])),
    assignedBySub: null,
    exclusions: [],
    considered: round.packages.length,
  };
  // "schedule": made by the system, as a planner pass is (a "manual" wave names the person who made it).
  const out = await commitWave(plan, "schedule", null, null, tx);
  if (out.assigned === 0 || !out.waveId) return null;
  const r = await tx.query<{ id: string }>(
    `SELECT id::text AS id FROM public.driver_round WHERE wave_id = $1 AND driver_id = $2 ORDER BY created_at DESC LIMIT 1`,
    [out.waveId, round.driverId],
  );
  return r.rows[0]?.id ?? null;
};

/**
 * One demo pass, for the review sets whose access is on (amendment B): ends finished or idle demo sets, gives a delivery
 * round to one whose parcels are all picked up, builds one for each of those sets' drivers without one (at the driver's
 * own set's shop), and keeps every one of their demo rounds open. Under the planner's own lock, so a planner pass and this
 * never write rounds at once; a pass that cannot take it waits for the next minute.
 */
export async function demoPass(now: Date): Promise<number> {
  const sets = await setsOn(pooled);
  if (sets.length === 0) return 0;
  return withTransaction(async (tx: Queryable) => {
    if (!(await tryPassLock(tx))) return 0;
    let changed = await endDoneDemoSets(tx);
    changed += await advanceDemoSets(tx, sets, now, commitDemoRound);
    for (const driverId of await driversWithoutDemoWork(tx, sets)) {
      const out = await buildDemoSet(tx, driverId, now, commitDemoRound);
      if (out.built) changed += 1;
    }
    changed += await keepDemoOpen(tx, sets, now);
    return changed;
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
  addUpkeepStep({ name: "demo", run: (now) => demoPass(now) });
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
      await demoPass(new Date());
    },
  });
}
