// Fleet › Phones (124). Every rule and every write is `@effy/edge-shared/phones`; this orders them, ends the refresh
// tokens the record has already ended, and tells the open screens - after the commit, and never instead of it.
import { logger, withTransaction } from "@effy/edge-shared";
import { announce, type LiveChange } from "@effy/edge-shared/live";
import { notify } from "@effy/edge-shared/notifications";
import { clearPin, removePhone, unlockPin, type SignedOutDriver } from "@effy/edge-shared/phones";

import { globalSignOutDriver } from "../drivers/cognito";
import { notFound } from "../shared/errors";

/** Back-office's phone screens: each handler announces it once its work has committed. */
export const PHONES: LiveChange = { scope: "ops", kind: "phones" };

/**
 * The record is authoritative and already refuses these tokens (`signed_out_before`); this ends the refresh tokens too,
 * and nudges each app to find out now. A pool that does not answer is logged: nobody can get back in either way.
 */
export async function finishSignOut(out: readonly SignedOutDriver[]): Promise<void> {
  await Promise.all(
    out.map((d) =>
      globalSignOutDriver(d.sub).catch((err: unknown) => {
        logger.error({ err: err instanceof Error ? err.name : "UnknownError", driverId: d.driverId }, "phones: refresh tokens not ended; the record already refuses them");
      }),
    ),
  );
  await announce([...out.map((d): LiveChange => ({ scope: "driver", driverId: d.driverId, kind: "phone" }))]);
}

export async function removeAndSignOut(input: { phoneId: string; reason: unknown; revision?: number; actorSub: string }): Promise<void> {
  await finishSignOut(await withTransaction((tx) => removePhone(tx, input)));
}

/** Clearing a PIN that is not there changes nothing and tells nobody. */
export async function clearDriverPin(driverId: string, actorSub: string): Promise<void> {
  await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ sub: string; email: string }>(`SELECT cognito_sub AS sub, work_email::text AS email FROM public.driver WHERE id = $1`, [driverId]);
    const driver = rows[0];
    if (!driver) throw notFound("driver not found");
    if (!(await clearPin(tx, driverId, actorSub))) return;
    await notify(tx, {
      type: "driver_pin_cleared",
      recipients: [{ sub: driver.sub, email: driver.email }],
      subject: { entityId: driverId },
      dedupeScope: `pin:${driverId}:${Date.now()}`,
      channels: ["email"],
    });
  });
}

export async function unlockDriverPin(driverId: string, actorSub: string): Promise<void> {
  await withTransaction((tx) => unlockPin(tx, driverId, actorSub));
}
