import { imageUrlOrNull, likePattern, limitOffsetClause, offsetListPage, orderBy, query, runOffsetPage, withTransaction } from "@effy/edge-shared";
import { EXCEPTION_OUTCOMES, MAX_DELIVERY_ATTEMPTS, type ExceptionDecisionRefusal } from "@effy/shared-types";
import type {
  ExceptionOutcome,
  DeliveryExceptionDTO,
  DeliveryExceptionListDTO,
  DeliveryFailureReason,
  ResolveExceptionResponse,
} from "@effy/shared-types";

import { heldPackages, overdueRuns, vehicleChecksToday } from "../sequence/service";
import { recordAudit } from "../shared/audit";
import { enqueueReportClosed } from "../shared/driver-push";
import { EXCEPTION_LIST, type ExceptionListRequest } from "./list";
import { realOrderSql } from "@effy/edge-shared/review";

import { DECISION_FACTS, EXCEPTION_BY_ID, EXCEPTION_FILTERS, LIST_EXCEPTIONS, RESOLVE_EXCEPTION } from "./sql";

export class ExceptionNotFoundError extends Error {
  constructor() {
    super("exception not found");
    this.name = "ExceptionNotFoundError";
  }
}

interface ExceptionRow {
  exception_id: string;
  stop_id: string;
  reason: DeliveryFailureReason;
  note: string | null;
  called_customer: boolean;
  media_key: string | null;
  failed_at: Date | string;
  resolved_at: Date | string | null;
  resolution_outcome: ExceptionOutcome | null;
  resolution_note: string | null;
  driver_id: string;
  driver_name: string;
  order_number: string;
  order_id: string;
  attempt: number;
  destination_suburb: string | null;
  package_location: "with_driver" | "at_hub";
  round_id: string;
  returned_at: Date | string | null;
}

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

/**
 * The exceptions board: one page of failed deliveries (open by default - records are never deleted), the
 * open count, and what else needs a dispatcher.
 */
export async function listExceptions(req: ExceptionListRequest): Promise<DeliveryExceptionListDTO> {
  const view = req.filters.view ?? "open";
  const [page, open] = await Promise.all([
    runOffsetPage(req, async (read) => {
      const args: unknown[] = [view, req.q ? likePattern(req.q) : null];
      const paging = limitOffsetClause(read, args);
      const r = await query<ExceptionRow & { full_count: string }>(
        `${LIST_EXCEPTIONS.replace("SELECT f.id ", "SELECT count(*) OVER () AS full_count, f.id ")}
         ${EXCEPTION_FILTERS}
         ${orderBy(EXCEPTION_LIST, req)}
         ${paging}`,
        args,
      );
      return r.rows;
    }),
    query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM public.delivery_attempt_failure f
         JOIN public.round_stop rs ON rs.id = f.stop_id
         JOIN public."order" o ON o.id = rs.order_id
        WHERE f.resolved_at IS NULL AND ${realOrderSql("o")}`,
    ),
  ]);

  // Pilot fix 26: the door photo through a signed link; a failed signing is no photo, never a failed board.
  const photos = new Map(await Promise.all(page.rows.map(async (r) => [r.exception_id, await imageUrlOrNull(r.media_key).catch(() => null)] as const)));
  const exceptions: DeliveryExceptionDTO[] = page.rows.map((r) => ({
    attempt: Number(r.attempt),
    orderId: r.order_id,
    calledCustomer: r.called_customer === true,
    photoUrl: photos.get(r.exception_id) ?? null,
    exceptionId: r.exception_id,
    stopId: r.stop_id,
    orderNumber: r.order_number,
    reason: r.reason,
    note: r.note,
    driverId: r.driver_id,
    driverName: r.driver_name,
    destinationSuburb: r.destination_suburb,
    failedAt: iso(r.failed_at),
    resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
    packageLocation: r.package_location,
    roundId: r.round_id,
    returnedAt: r.returned_at ? iso(r.returned_at) : null,
    resolution: r.resolved_at ? { outcome: r.resolution_outcome, note: r.resolution_note } : null,
  }));

  // What else needs a dispatcher: missing packages, overdue steps, unsafe vehicles.
  const [held, overdue, vehicleChecks] = await Promise.all([heldPackages(), overdueRuns(), vehicleChecksToday()]);

  return {
    exceptions: offsetListPage(exceptions, req, page),
    openCount: open.rows[0]?.n ?? 0,
    held,
    overdue,
    vehicleChecks,
  };
}

/**
 * Resolving asserts something about the physical world, so it is gated and audited (in the same
 * transaction, through the shared writer).
 */
export class ExceptionOutcomeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExceptionOutcomeError";
  }
}

export async function resolveException(
  exceptionId: string,
  actorSub: string,
  note: string | null,
  outcome: ExceptionOutcome | null = null,
): Promise<ResolveExceptionResponse> {
  if (outcome !== null && !EXCEPTION_OUTCOMES.includes(outcome)) throw new ExceptionOutcomeError(`outcome is one of ${EXCEPTION_OUTCOMES.join(", ")}`);
  // "Other" needs words for the next person.
  if (outcome === "other" && !note) throw new ExceptionOutcomeError("Say what happened when the outcome is Other.");
  if (note !== null && note.length > 500) throw new ExceptionOutcomeError("Keep the note to 500 characters.");
  return withTransaction(async (tx: any) => {
    // Pilot fix 32: the decision's work must be done first - checked under the same transaction as the resolve.
    await assertDecisionDone(tx, exceptionId, outcome);
    const updated = await tx.query(RESOLVE_EXCEPTION, [exceptionId, outcome, note]);

    if (updated.rowCount === 0) {
      // Missing or already closed, answered alike: a second resolve never overwrites the first person's name.
      const existing = await tx.query(EXCEPTION_BY_ID, [exceptionId]);
      if (existing.rowCount === 0) throw new ExceptionNotFoundError();
      return {
        exceptionId,
        resolvedAt: iso(existing.rows[0].resolved_at),
      };
    }

    await recordAudit(
      {
        actorSub,
        action: "dispatch.exception_resolve",
        driverId: exceptionId,
        targetType: "delivery_exception",
        // The operator's note is recorded; the driver's is not (it may name a person or property).
        detail: { noteProvided: note !== null, outcome },
      },
      tx,
    );
    await enqueueReportClosed(tx, exceptionId, updated.rows[0].driver_id);

    return { exceptionId, resolvedAt: iso(updated.rows[0].resolved_at) };
  });
}

/** Pilot fix 32: a decision refused because its work is not done yet. `code` is `ExceptionDecisionRefusal`. */
export class ExceptionDecisionError extends Error {
  constructor(readonly code: ExceptionDecisionRefusal, message: string) {
    super(message);
    this.name = "ExceptionDecisionError";
  }
}

/**
 * Each outcome does the work, or is refused:
 *  - redelivered: a window or day still to come (change it on the order first), and fewer than MAX_DELIVERY_ATTEMPTS;
 *  - courier: the order was moved to courier delivery (the order's "Send by courier…", which re-routes it);
 *  - refunded: a refund was made after the failure - and the parcel is never planned again;
 *  - collected / other: a person's word (other needs a note).
 * A missing or already-resolved failure falls through to the resolve, which answers it as before.
 */
async function assertDecisionDone(tx: any, exceptionId: string, outcome: ExceptionOutcome | null): Promise<void> {
  if (outcome === null || outcome === "collected" || outcome === "other") return;
  const f = (await tx.query(DECISION_FACTS, [exceptionId])).rows[0] as
    | { delivery_type: string; attempts: number; time_to_come: boolean; refunded_since: boolean }
    | undefined;
  if (!f) return;
  if (outcome === "redelivered") {
    if (Number(f.attempts) >= MAX_DELIVERY_ATTEMPTS) {
      throw new ExceptionDecisionError("attempts_exhausted", `This order has been tried ${f.attempts} times. Send it by courier, or refund it.`);
    }
    if (f.delivery_type !== "effy" || !f.time_to_come) {
      throw new ExceptionDecisionError("choose_new_window", "Its delivery time has passed. Choose a new day or time on the order first.");
    }
  }
  if (outcome === "courier" && f.delivery_type !== "courier") {
    throw new ExceptionDecisionError("not_moved_to_courier", "Send the order by courier from the order page first.");
  }
  if (outcome === "refunded" && !f.refunded_since) {
    throw new ExceptionDecisionError("refund_first", "Refund the order first, from the order page.");
  }
}
