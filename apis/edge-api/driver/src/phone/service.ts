// Signing in on a registered Effy phone (124). Every rule is `@effy/edge-shared/phones`; this orders them.
import type { PoolClient } from "pg";

import { withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { issueTicket } from "@effy/edge-shared/phone-ticket";
import { checkPin, grantPinSignIn, offeredDriver, type PinCheck, type VerifiedPhone } from "@effy/edge-shared/phones";
import type { PhoneSignInResponse } from "@effy/shared-types";

export type Transact = <T>(fn: (tx: PoolClient) => Promise<T>) => Promise<T>;

export interface PhoneServiceDeps {
  transact: Transact;
  issue: (input: { userPoolId: string; sub: string }) => Promise<string>;
  pepper?: () => Promise<string>;
  userPoolId: () => string;
}

const production: PhoneServiceDeps = {
  transact: withTransaction,
  issue: issueTicket,
  userPoolId: () => {
    const id = process.env.DRIVER_USER_POOL_ID;
    if (!id) throw new Error("phone: DRIVER_USER_POOL_ID is not set");
    return id;
  },
};

export type SignInOutcome = { kind: "ok"; body: PhoneSignInResponse } | Exclude<PinCheck, { kind: "ok" }> | { kind: "unavailable" };

/** The PIN, then the ticket. The grant is written with the check, so the server always knows this sign-in was a PIN. */
export async function signInByPin(
  phone: VerifiedPhone,
  input: { driverId: string; pin: string },
  deps: PhoneServiceDeps = production,
): Promise<SignInOutcome> {
  const checked = await deps.transact(async (tx) => {
    const driver = await offeredDriver(tx, phone.id, input.driverId);
    // Not on this phone's list, or no longer active: one answer, and no try is counted against a person.
    if (!driver) return { kind: "unavailable" as const };
    const result = await checkPin(tx, { driverId: driver.id, pin: input.pin, phoneId: phone.id }, deps.pepper);
    if (result.kind !== "ok") return result;
    await grantPinSignIn(tx, driver.id, phone.id);
    const { rows } = await tx.query<{ email: string }>(`SELECT work_email::text AS email FROM public.driver WHERE id = $1`, [driver.id]);
    return { kind: "ok" as const, sub: driver.sub, username: rows[0]!.email };
  });
  if (checked.kind !== "ok") {
    // A lock changes what back-office shows; every other miss changes nothing a screen keeps.
    if (checked.kind === "locked") await announce([{ scope: "ops", kind: "phones" }]);
    return checked;
  }
  // After the commit: a ticket is only ever for a PIN that was right.
  const ticket = await deps.issue({ userPoolId: deps.userPoolId(), sub: checked.sub });
  return { kind: "ok", body: { username: checked.username, ticket } };
}
