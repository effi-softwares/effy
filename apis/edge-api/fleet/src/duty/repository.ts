// Who is on duty. Work waiting for a driver is Dispatch's (135).
import { endDuty, query, withTransaction } from "@effy/edge-shared";
import type { OnDutyDriver } from "@effy/shared-types";

import { dutyOverdueHours } from "../shared/config";

interface OnDutyRow {
  driver_id: string;
  driver_name: string;
  session_id: string;
  on_duty_since: Date;
  expected_end_at: Date | null;
  past_expected_end: boolean;
  overdue: boolean;
}

/** On duty with nothing to do is a first-class row. */
export async function listOnDuty(): Promise<OnDutyDriver[]> {
  const res = await query<OnDutyRow>(
    `SELECT d.id         AS driver_id,
            d.name       AS driver_name,
            s.id         AS session_id,
            s.started_at AS on_duty_since,
            s.expected_end_at,
            -- ⚠ an overrun is VISIBLE, not alarming. A driver still working past their expected
            -- finish is ordinary; a driver who never said is NOT overrunning, which is why this is
            -- false rather than true when expected_end_at is NULL.
            (s.expected_end_at IS NOT NULL AND s.expected_end_at < now()) AS past_expected_end,
            (s.started_at < now() - make_interval(hours => $1::int)) AS overdue
       FROM public.driver_duty_session s
       JOIN public.driver d             ON d.id = s.driver_id
      WHERE s.ended_at IS NULL
      ORDER BY s.started_at ASC`,
    [dutyOverdueHours()],
  );

  return res.rows.map((r) => ({
    driverId: r.driver_id,
    driverName: r.driver_name,
    sessionId: r.session_id,
    onDutySince: r.on_duty_since.toISOString(),
    // null means the driver did not say; the console renders "unknown".
    expectedEndAt: r.expected_end_at ? r.expected_end_at.toISOString() : null,
    pastExpectedEnd: r.past_expected_end,
    overdue: r.overdue,
  }));
}

export type EndSessionOutcome = "ended" | "not_found" | "already_ended";

/** The driver becomes ineligible at once; goods already in a van are never silently discarded. */
export async function endSession(
  sessionId: string,
  write: (tx: import("pg").PoolClient, driverId: string) => Promise<void>,
): Promise<EndSessionOutcome> {
  return withTransaction(async (tx) => {
    // 135: the one duty ending - refused while the driver has bags on board, a route not yet started released.
    const driverId = await endDuty(tx, { sessionId });
    if (driverId) {
      await write(tx, driverId);
      return "ended";
    }
    const exists = await tx.query<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM public.driver_duty_session WHERE id = $1) AS ok`,
      [sessionId],
    );
    return exists.rows[0]?.ok ? "already_ended" : "not_found";
  });
}
