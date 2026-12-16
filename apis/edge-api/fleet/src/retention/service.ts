// 131: an administrator's say over a departed driver's data - erase it now, or keep it for now. Admin only (the route).
import { pooled, withTransaction, type DeletePerson, type RequestScope } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { analyticsDeleter } from "@effy/edge-shared";

import { deleteDriverUser } from "../drivers/cognito";
import { getDriver } from "../drivers/service";
import { recordAudit } from "../shared/audit";
import { conflict, notFound, validationError } from "../shared/errors";
import { finishOutside } from "./job";
import * as repo from "./repository";

const MAX_REASON = 500;

export async function eraseNow(driverId: string, confirmName: string, actorSub: string, scope: RequestScope) {
  const current = await getDriver(driverId, scope);
  if (current.status !== "offboarded") {
    throw conflict("Offboard the driver first: a working driver's details can't be erased.", [{ field: "status", message: "driver_not_offboarded" }]);
  }
  if (current.personalErased) throw conflict("Their personal details are already erased.", [{ field: "status", message: "already_erased" }]);
  if (current.retention?.hold) throw conflict("Their data is held. Release the hold first.", [{ field: "hold", message: "erasure_held" }]);
  if (confirmName.trim() !== current.name.trim()) {
    throw validationError("type the driver's name to confirm", [{ field: "confirm", message: "must be the driver's name" }]);
  }
  const done = await withTransaction(async (tx) => {
    const ok = await repo.erasePersonal(tx, driverId, actorSub);
    if (ok) await recordAudit({ actorSub, action: "driver.personal_erased", driverId, detail: { early: "true" } }, tx);
    return ok;
  });
  if (!done) throw conflict("Their data changed since you looked. Reload and try again.", [{ field: "status", message: "changed" }]);
  // The sign-in account and analytics now; anything that fails is finished by tonight's run.
  await finishOutside({ db: pooled, deleteSignIn: deleteDriverUser, analytics: () => analyticsDeleter() as Promise<DeletePerson | null> });
  await announce([{ scope: "ops", kind: "dispatch" }]);
  return getDriver(driverId, scope);
}

export async function placeHold(driverId: string, reason: string, actorSub: string, scope: RequestScope) {
  const r = reason.trim();
  if (!r || r.length > MAX_REASON) {
    throw validationError("say why their data is kept", [{ field: "reason", message: `1 to ${MAX_REASON} characters` }]);
  }
  const outcome = await withTransaction(async (tx) => {
    const placed = await repo.placeHold(tx, driverId, r, actorSub);
    if (placed === "placed") await recordAudit({ actorSub, action: "driver.erasure_held", driverId, detail: { reason: r } }, tx);
    return placed;
  });
  if (outcome === "not_departed") {
    throw conflict("Only a driver who has left can have their data held.", [{ field: "status", message: "driver_not_offboarded" }]);
  }
  if (outcome === "exists") throw conflict("Their data is already held.", [{ field: "hold", message: "hold_exists" }]);
  await announce([{ scope: "ops", kind: "dispatch" }]);
  return getDriver(driverId, scope);
}

export async function releaseHold(driverId: string, actorSub: string, scope: RequestScope) {
  const released = await withTransaction(async (tx) => {
    const ok = await repo.releaseHold(tx, driverId, actorSub);
    if (ok) await recordAudit({ actorSub, action: "driver.erasure_released", driverId, detail: {} }, tx);
    return ok;
  });
  if (!released) throw notFound("no hold on this driver's data");
  await announce([{ scope: "ops", kind: "dispatch" }]);
  return getDriver(driverId, scope);
}
