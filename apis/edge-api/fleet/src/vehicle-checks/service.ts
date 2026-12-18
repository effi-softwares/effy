// Clear an unsafe vehicle check: the vehicle was fixed or swapped, so the driver can be given work again. It asserts
// something about the physical world, so it is audited in the same transaction.

import { withTransaction } from "@effy/edge-shared";

import { recordAudit } from "../shared/audit";
import { enqueueVehicleCleared } from "../shared/driver-push";

/** With one line a person can read. */
export class VehicleCheckActionError extends Error {
  constructor(readonly status: 404 | 409, readonly code: string, readonly sentence: string) {
    super(code);
    this.name = "VehicleCheckActionError";
  }
}

export async function clearVehicleCheck(checkId: string, note: string, actorSub: string): Promise<{ message: string; driverId: string }> {
  return withTransaction(async (tx) => {
    const upd = await tx.query<{ driver_id: string; driver_name: string }>(
      `UPDATE public.vehicle_check vc SET cleared_by_sub = $2, cleared_at = now(), clear_note = $3
        WHERE vc.id = $1 AND vc.unsafe AND vc.cleared_at IS NULL
        RETURNING vc.driver_id, (SELECT name FROM public.driver WHERE id = vc.driver_id) AS driver_name`,
      [checkId, actorSub, note.trim()],
    );
    const r = upd.rows[0];
    if (!r) {
      const exists = await tx.query<{ driver_id: string; unsafe: boolean }>(`SELECT driver_id, unsafe FROM public.vehicle_check WHERE id = $1`, [checkId]);
      if ((exists.rowCount ?? 0) === 0) throw new VehicleCheckActionError(404, "not_found", "That vehicle check no longer exists.");
      if (!exists.rows[0]!.unsafe) throw new VehicleCheckActionError(409, "not_unsafe", "That check found nothing unsafe.");
      return { message: "Already cleared.", driverId: exists.rows[0]!.driver_id };
    }
    await recordAudit(
      { actorSub, action: "vehicle.check_cleared", targetType: "vehicle_check", driverId: checkId, detail: { note: note.trim() } },
      tx,
    );
    await enqueueVehicleCleared(tx, checkId, r.driver_id);
    return { message: `Cleared - ${r.driver_name} can be given work again.`, driverId: r.driver_id };
  });
}
