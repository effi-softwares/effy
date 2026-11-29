// Driver notifications, written through the one writer in the same transaction as the change (109). This is the one
// place fleet tells a driver anything (123 R9): who is told, about which run, in which words.

import type { Queryable } from "@effy/edge-shared";
import { TO_RETURN_SQL } from "@effy/edge-shared/delivery";
import { notify, type DriverOutcome, type NotificationType, type RunFacts } from "@effy/edge-shared/notifications";
import { formatDeliveryDay, formatDeliveryWindow, formatMoment, melbourneDate } from "@effy/shared-types";

import { RUNS_GONE_OVERDUE } from "../sequence/sql";

interface RunRow {
  kind: "collection" | "delivery";
  deadline_at: Date;
  window_start_at: Date | null;
  opens_at: Date | null;
  stops: number;
}

/** A run's facts, from a query joined on `dr`. Stops still to make: shops or drops, never the hub check-in. */
const RUN_COLUMNS = `dr.kind, dr.deadline_at, dr.window_start_at,
       public.round_opens_at(dr.kind, dr.deadline_at, dr.window_start_at) AS opens_at,
       (SELECT count(*)::int FROM public.round_stop rs
         WHERE rs.round_id = dr.id AND rs.kind IN ('shop_pickup', 'customer_drop') AND rs.status NOT IN ('done', 'skipped')) AS stops`;

/** "1 pm" / "tomorrow 1 pm" for a collection; "4 pm – 6 pm" with its day when it is not today for a delivery. */
function runFacts(r: RunRow, now: Date): RunFacts {
  const deadline = new Date(r.deadline_at);
  let when = formatMoment(deadline, now);
  if (r.kind === "delivery") {
    if (r.window_start_at) {
      const window = formatDeliveryWindow({ startAt: new Date(r.window_start_at).toISOString(), endAt: deadline.toISOString() });
      const day = melbourneDate(deadline);
      when = day === melbourneDate(now) ? window : `${formatDeliveryDay(day)} ${window}`;
    } else {
      when = `by ${when}`;
    }
  }
  return { kind: r.kind, when, stops: r.stops, opens: r.opens_at ? formatMoment(r.opens_at, now) : null };
}

/** One driver, by their record's id: nobody when they have no account to tell. */
async function tell(
  tx: Queryable,
  driverId: string,
  type: NotificationType,
  subject: { entityId: string; outcome?: DriverOutcome; vehicle?: string },
  dedupeScope: string,
): Promise<void> {
  const { rows } = await tx.query<{ sub: string }>(`SELECT cognito_sub AS sub FROM public.driver WHERE id = $1 AND status = 'active'`, [driverId]);
  await notify(tx, { type, recipients: rows, subject, dedupeScope, channels: ["push"] });
}

/**
 * "New run assigned": once per round and driver (deduped on both), so additions never repeat it and a moved round tells
 * the new driver. It is about the round, and a tap opens it.
 */
export async function enqueueRunAssigned(tx: Queryable, roundId: string, now = new Date()): Promise<void> {
  const row = (
    await tx.query<RunRow & { sub: string }>(
      `SELECT d.cognito_sub AS sub, ${RUN_COLUMNS}
         FROM public.driver_round dr
         JOIN public.driver d ON d.id = dr.driver_id
        WHERE dr.id = $1
          AND dr.status IN ('planned', 'in_progress')`,
      [roundId],
    )
  ).rows[0];
  if (!row) return;
  await notify(tx, {
    type: "run_assigned", recipients: [{ sub: row.sub }], subject: { entityId: roundId, run: runFacts(row, now) },
    dedupeScope: roundId, channels: ["push"],
  });
}

/**
 * "A run was taken off you" when a round is no longer theirs; otherwise, when they are working it and its stops changed,
 * how (an unstarted round is not "changed"). One taken-off per round and driver; one change per change, keyed on
 * `updated_at`.
 */
export async function enqueueRoundChanged(tx: Queryable, roundId: string, driverId: string, outcome?: "added" | "removed" | "reordered", now = new Date()): Promise<void> {
  const row = (
    await tx.query<RunRow & { sub: string; type: "run_withdrawn" | "run_changed" | null; changed_ms: string }>(
      `SELECT d.cognito_sub AS sub,
              CASE WHEN dr.status = 'cancelled' OR dr.driver_id IS DISTINCT FROM d.id THEN 'run_withdrawn'
                   WHEN dr.status = 'in_progress' THEN 'run_changed' END AS type,
              (extract(epoch FROM dr.updated_at) * 1000)::bigint::text AS changed_ms,
              ${RUN_COLUMNS}
         FROM public.driver_round dr
         JOIN public.driver d ON d.id = $2
        WHERE dr.id = $1`,
      [roundId, driverId],
    )
  ).rows[0];
  if (!row?.type) return;
  await notify(tx, {
    type: row.type,
    recipients: [{ sub: row.sub }],
    subject: { entityId: roundId, run: runFacts(row, now), ...(outcome ? { outcome } : {}) },
    dedupeScope: row.type === "run_changed" ? `${roundId}:${row.changed_ms}` : roundId,
    channels: ["push"],
  });
}

export const OPENS_SOON_LEAD_MIN = 15;

/**
 * "Your run opens at 3:20 pm", once per round and driver; each pass runs it, so it lands 10–15 minutes ahead. It expires
 * when the round opens: telling a driver afterwards would be wrong.
 */
export async function enqueueRoundsOpeningSoon(tx: Queryable, now: Date): Promise<void> {
  const due = (
    await tx.query<RunRow & { round_id: string; sub: string }>(
      `SELECT * FROM (
         SELECT dr.id::text AS round_id, d.cognito_sub AS sub, ${RUN_COLUMNS}
           FROM public.driver_round dr
           JOIN public.driver d ON d.id = dr.driver_id
          WHERE dr.status = 'planned'
       ) r
        WHERE r.opens_at > $1::timestamptz
          AND r.opens_at <= $1::timestamptz + make_interval(mins => $2)`,
      [now.toISOString(), OPENS_SOON_LEAD_MIN],
    )
  ).rows;
  for (const r of due) {
    await notify(tx, {
      type: "run_opens_soon", recipients: [{ sub: r.sub }], subject: { entityId: r.round_id, run: runFacts(r, now) },
      dedupeScope: r.round_id, channels: ["push"], expiresAt: new Date(r.opens_at!),
    });
  }
}

/** How far back a pass looks for something that just became true: three passes, so a missed one is made good. */
export const JUST_NOW_MIN = 15;

/**
 * "Your delivery run is open", once per round and driver (123 R11): it opened within the last few passes, is not begun,
 * and they were told of it before it opened (an assignment after that says what they need).
 */
export async function enqueueRoundsOpen(tx: Queryable, now: Date): Promise<void> {
  const due = (
    await tx.query<RunRow & { round_id: string; sub: string }>(
      `SELECT * FROM (
         SELECT dr.id::text AS round_id, d.cognito_sub AS sub, ${RUN_COLUMNS}
           FROM public.driver_round dr
           JOIN public.driver d ON d.id = dr.driver_id
          WHERE dr.status = 'planned'
       ) r
        WHERE r.opens_at <= $1::timestamptz
          AND r.opens_at > $1::timestamptz - make_interval(mins => $2)
          AND EXISTS (SELECT 1 FROM public.notification n
                       WHERE n.recipient_sub = r.sub AND n.audience = 'driver' AND n.type = 'run_assigned'
                         AND n.entity_id = r.round_id AND n.created_at < r.opens_at)`,
      [now.toISOString(), JUST_NOW_MIN],
    )
  ).rows;
  for (const r of due) {
    await notify(tx, {
      type: "run_open", recipients: [{ sub: r.sub }], subject: { entityId: r.round_id, run: runFacts(r, now) },
      dedupeScope: r.round_id, channels: ["push"],
    });
  }
}

/** "Load your van" / "Check in at the hub", once per round (123 R10): the Exceptions screen's own overdue rule. */
export async function enqueueRunsOverdue(tx: Queryable, now: Date): Promise<void> {
  const due = (await tx.query<RunRow & { round_id: string; sub: string }>(RUNS_GONE_OVERDUE(RUN_COLUMNS), [JUST_NOW_MIN])).rows;
  for (const r of due) {
    await notify(tx, {
      type: "run_overdue", recipients: [{ sub: r.sub }], subject: { entityId: r.round_id, run: runFacts(r, now) },
      dedupeScope: r.round_id, channels: ["push"],
    });
  }
}

export const RETURNS_AFTER_MIN = 30;

/**
 * "You still have 2 packages to return", once per round (123 R10): every drop is made, something failed, and it has not
 * come back half an hour after the last. Packages, so one order from two shops counts as two.
 */
export async function enqueueReturnsDue(tx: Queryable, now: Date): Promise<void> {
  const due = (
    await tx.query<{ round_id: string; sub: string; n: number }>(
      `SELECT dr.id::text AS round_id, d.cognito_sub AS sub, count(*)::int AS n
         FROM public.driver_round dr
         JOIN public.driver d ON d.id = dr.driver_id
         JOIN public.round_stop rs ON rs.round_id = dr.id
         JOIN public.round_package rp ON rp.stop_id = rs.id
        WHERE dr.status IN ('planned', 'in_progress')
          AND ${TO_RETURN_SQL}
          AND NOT EXISTS (SELECT 1 FROM public.round_stop o WHERE o.round_id = dr.id AND o.status NOT IN ('done', 'skipped'))
          AND (SELECT max(o.completed_at) FROM public.round_stop o WHERE o.round_id = dr.id)
              BETWEEN $1::timestamptz - interval '1 day' AND $1::timestamptz - make_interval(mins => $2)
        GROUP BY dr.id, d.cognito_sub`,
      [now.toISOString(), RETURNS_AFTER_MIN],
    )
  ).rows;
  for (const r of due) {
    await notify(tx, {
      type: "returns_due", recipients: [{ sub: r.sub }], subject: { entityId: r.round_id, count: r.n },
      dedupeScope: r.round_id, channels: ["push"],
    });
  }
}

/** Dispatch let a run skip the order of work. */
export async function enqueueGoAhead(tx: Queryable, roundId: string, now = new Date()): Promise<void> {
  const row = (
    await tx.query<RunRow & { sub: string }>(
      `SELECT d.cognito_sub AS sub, ${RUN_COLUMNS} FROM public.driver_round dr JOIN public.driver d ON d.id = dr.driver_id WHERE dr.id = $1`,
      [roundId],
    )
  ).rows[0];
  if (!row) return;
  await notify(tx, {
    type: "run_go_ahead", recipients: [{ sub: row.sub }], subject: { entityId: roundId, run: runFacts(row, now) },
    dedupeScope: roundId, channels: ["push"],
  });
}

/** A failed delivery they reported was dealt with. */
export function enqueueReportClosed(tx: Queryable, exceptionId: string, driverId: string): Promise<void> {
  return tell(tx, driverId, "delivery_report_closed", { entityId: exceptionId }, exceptionId);
}

/** The package they reported goes on a later run, or was recorded as lost. */
export function enqueueHoldSettled(tx: Queryable, holdId: string, driverId: string, outcome: "found" | "lost"): Promise<void> {
  return tell(tx, driverId, "package_hold_settled", { entityId: holdId, outcome }, holdId);
}

export function enqueueVehicleCleared(tx: Queryable, checkId: string, driverId: string): Promise<void> {
  return tell(tx, driverId, "vehicle_cleared", { entityId: checkId }, checkId);
}

/** A vehicle was given to them, or recorded as returned. */
export async function enqueueVehicleChanged(tx: Queryable, holdingId: string, outcome: "issued" | "returned"): Promise<void> {
  const row = (
    await tx.query<{ driver_id: string; vehicle: string }>(
      `SELECT h.driver_id, concat_ws(' ', v.make, v.model) || ' · ' || v.registration_plate AS vehicle
         FROM public.vehicle_holding h JOIN public.vehicle v ON v.id = h.vehicle_id WHERE h.id = $1`,
      [holdingId],
    )
  ).rows[0];
  if (row) await tell(tx, row.driver_id, "vehicle_changed", { entityId: holdingId, outcome, vehicle: row.vehicle }, `${holdingId}:${outcome}`);
}

export function enqueueDutyEnded(tx: Queryable, sessionId: string, driverId: string): Promise<void> {
  return tell(tx, driverId, "duty_ended", { entityId: sessionId }, sessionId);
}
