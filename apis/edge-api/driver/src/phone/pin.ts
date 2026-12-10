// Choosing a PIN (124 research R7).
import type { PoolClient } from "pg";

import { checkPin, emailCodeIsFresh, setPin } from "@effy/edge-shared/phones";
import { notify } from "@effy/edge-shared/notifications";
import { isReviewDriver } from "@effy/edge-shared/review";
import type { PinProblem } from "@effy/shared-types";

import type { DriverRecord } from "../driver/types";

export type WritePin =
  | { kind: "done" }
  | { kind: "current_required" }
  | { kind: "wrong"; triesLeft: number }
  | { kind: "locked" }
  | { kind: "too_easy"; problem: PinProblem };

export async function writePin(
  tx: PoolClient,
  driver: Pick<DriverRecord, "id" | "subject" | "workEmail">,
  input: { next: string; current?: string; authTime: number },
  pepper?: () => Promise<string>,
): Promise<WritePin> {
  if (input.current !== undefined) {
    const check = await checkPin(tx, { driverId: driver.id, pin: input.current, phoneId: null }, pepper);
    if (check.kind === "wrong") return { kind: "wrong", triesLeft: check.triesLeft };
    if (check.kind === "locked") return { kind: "locked" };
    // No PIN to check against: only an email code may set the first one.
    if (check.kind !== "ok" && !(await emailCodeIsFresh(tx, driver.id, input.authTime))) return { kind: "current_required" };
  } else if (!(await emailCodeIsFresh(tx, driver.id, input.authTime))) {
    return { kind: "current_required" };
  }
  const set = await setPin(tx, { driverId: driver.id, pin: input.next, actorSub: driver.subject }, pepper);
  if (set.kind === "too_easy") return set;
  // 129: nothing is ever emailed to a review driver (its address is the operator's own inbox).
  if (await isReviewDriver(tx, driver.id)) return { kind: "done" };
  await notify(tx, {
    type: set.kind === "set" ? "driver_pin_set" : "driver_pin_changed",
    recipients: [{ sub: driver.subject, email: driver.workEmail }],
    subject: { entityId: driver.id },
    // One per change: the same second cannot change it twice, the row is locked.
    dedupeScope: `pin:${driver.id}:${Date.now()}`,
    channels: ["email"],
  });
  return { kind: "done" };
}
