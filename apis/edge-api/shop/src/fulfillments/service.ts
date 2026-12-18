// State-machine rules and validation; the repository owns shop scoping.

import { announceMoves } from "@effy/edge-shared/live";
import * as repo from "./repository";
import {
  FulfillmentError,
  isLegalTransition,
  type FulfillmentDetail,
  type FulfillmentStatus,
  type FulfillmentSummary,
  type QueueState,
  type RequestableTransition,
} from "./types";

/** `staffId` is nullable so an audit row survives a missing operator record. */
export interface Actor {
  sub: string;
  shopId: string;
  staffId: string | null;
}

export function listQueue(actor: Actor, state: QueueState): Promise<FulfillmentSummary[]> {
  return repo.listQueue(actor.shopId, state);
}

/** Opening a portion is the acknowledgement; the repository guards it. */
export function getDetail(actor: Actor, fulfillmentId: string): Promise<FulfillmentDetail> {
  return repo.readDetail(fulfillmentId, actor.shopId, actor.staffId);
}

/**
 * When the guarded UPDATE matches zero rows we re-read: already in the requested state means another
 * operator won the race (a success); any other state means the transition was illegal (conflict).
 */
export async function transition(
  actor: Actor,
  fulfillmentId: string,
  to: RequestableTransition,
  /** Required when `to` is `unfulfillable` (the database enforces it too): back-office decides a refund on it. */
  reason?: string,
): Promise<FulfillmentDetail> {
  if (to === "unfulfillable" && (reason ?? "").trim() === "") {
    throw new FulfillmentError("validation", "say why this cannot be supplied");
  }

  const current = await repo.readStatus(fulfillmentId, actor.shopId);
  if (current === null) throw notFound();

  if (current === to) return getDetail(actor, fulfillmentId);

  if (!isLegalTransition(current, to)) {
    // Covers `collected` (never a source) and every skipped or backward edge.
    throw new FulfillmentError("conflict", `cannot move a ${current} fulfillment to ${to}`);
  }

  const applied = await repo.transition(
    fulfillmentId, actor.shopId, current, to, actor.staffId, reason?.trim(),
  );
  if (!applied) {
    // Lost the race between read and write: the same rule as above.
    const now = await repo.readStatus(fulfillmentId, actor.shopId);
    if (now === null) throw notFound();
    if (now !== to) {
      throw new FulfillmentError("conflict", `cannot move a ${now} fulfillment to ${to}`);
    }
  } else {
    // Tells the shop's screens, operations, and the customer if their page changed. Only the race's winner announces.
    await announceMoves([{ fulfillmentId, from: current }]);
  }
  return getDetail(actor, fulfillmentId);
}

/** Missing and another shop's are one error (every read is shop-scoped); the handler answers 403. */
function notFound(): FulfillmentError {
  return new FulfillmentError("not_found", "fulfillment not found");
}

export { isLegalTransition };
export type { FulfillmentStatus };

