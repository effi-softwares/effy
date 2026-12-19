// Driver notifications, written through the one writer in the same transaction as the change (109). This is the one
// place fleet tells a driver anything (123 R9). Route notices (135) are told by the route writer itself
// (`@effy/edge-shared/routing`), in the transaction that plans, changes or ends the route.

import type { Queryable } from "@effy/edge-shared";
import { notify, type DriverOutcome, type NotificationType } from "@effy/edge-shared/notifications";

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
