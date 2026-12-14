// A driver signed in on a registered phone (124 research R5, R6): the one writer of public.phone_session and of
// public.driver.signed_out_before.
import { OPERATING_TZ, type PhoneSessionEndReason, type PhoneSessionMethod, type PhoneSessionStartResponse } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { pinState, tokenBeganByPin } from "./pin";
import { PhoneRefusalError } from "./errors";
import { reviewSetOfDriverSql } from "../review/sql";

/** Everyone still signed in on a phone is signed out at this hour on Effy's clock. */
export const OVERNIGHT_HOUR = 3;

/** The next 03:00 on Effy's clock after `now()`. `$1` is the zone. */
const NEXT_OVERNIGHT = `((date_trunc('day', (now() AT TIME ZONE $1) - interval '${OVERNIGHT_HOUR} hours') + interval '1 day ${OVERNIGHT_HOUR} hours') AT TIME ZONE $1)`;

export interface StartSessionInput {
  phoneId: string;
  driverId: string;
  /** The token's `auth_time`, seconds. */
  authTime: number;
  appVersion?: string | null;
}

export async function startSession(tx: Queryable, input: StartSessionInput): Promise<PhoneSessionStartResponse & { method: PhoneSessionMethod }> {
  // 129 A (constitution v4.5.0; amendment B, v4.6.0): a review driver only on a review phone of their OWN set, a real driver
  // only on a real phone: the two sets are equal, and NULL for a real driver or phone.
  const fit = await tx.query<{ fits: boolean }>(
    `SELECT sp.review_set IS NOT DISTINCT FROM ${reviewSetOfDriverSql("$2::uuid")} AS fits
       FROM public.shared_phone sp WHERE sp.id = $1 FOR UPDATE`,
    [input.phoneId, input.driverId],
  );
  if (fit.rows[0]?.fits === false) throw new PhoneRefusalError("driver_unavailable");
  // Decided here, never by the app: a PIN granted on THIS phone just before this token - anything else is an email code.
  const method: PhoneSessionMethod = (await tokenBeganByPin(tx, input.driverId, input.authTime, input.phoneId)) ? "pin" : "email_code";
  // A phone has one driver at a time; the app's hand-over has normally ended the last one already.
  await tx.query(
    `UPDATE public.phone_session SET ended_at = now(), end_reason = 'switch_driver' WHERE phone_id = $1 AND ended_at IS NULL`,
    [input.phoneId],
  );
  const { rows } = await tx.query<{ id: string; ends_at: Date }>(
    `INSERT INTO public.phone_session (phone_id, driver_id, method, ends_at) VALUES ($2, $3, $4, ${NEXT_OVERNIGHT})
     RETURNING id::text AS id, ends_at`,
    [OPERATING_TZ, input.phoneId, input.driverId, method],
  );
  if (input.appVersion) await tx.query(`UPDATE public.shared_phone SET app_version = $2 WHERE id = $1`, [input.phoneId, input.appVersion]);
  const pin = await pinState(tx, input.driverId);
  const needsPin = pin.state === "none" ? "choose" : method === "email_code" ? "enter" : null;
  return { sessionId: rows[0]!.id, endsAt: rows[0]!.ends_at.toISOString(), needsPin, method };
}

/** The app's own ending. Idempotent: ending an ended session is quiet. */
export async function endSession(
  tx: Queryable,
  input: { sessionId: string; phoneId: string; driverId: string; reason: Exclude<PhoneSessionEndReason, "phone_removed" | "driver_suspended"> },
): Promise<void> {
  const { rows } = await tx.query(
    `UPDATE public.phone_session SET ended_at = COALESCE(ended_at, now()), end_reason = COALESCE(end_reason, $4)
      WHERE id = $1 AND phone_id = $2 AND driver_id = $3 RETURNING 1 AS ok`,
    [input.sessionId, input.phoneId, input.driverId, input.reason],
  );
  if (rows.length === 0) throw new PhoneRefusalError("session_not_found");
}

export interface SignedOutDriver {
  driverId: string;
  sub: string;
}

/**
 * The remote ending: these drivers' tokens stop working on EVERY phone (there is no way to end one phone's), their open
 * sessions close, and their push registrations go, so nothing more reaches a phone Effy no longer has. The caller ends
 * their refresh tokens and tells their apps once this has committed.
 */
export async function endDriverSessions(
  tx: Queryable,
  driverIds: readonly string[],
  reason: "phone_removed" | "driver_suspended",
): Promise<SignedOutDriver[]> {
  if (driverIds.length === 0) return [];
  const ids = [...driverIds];
  await tx.query(
    `UPDATE public.phone_session SET ended_at = now(), end_reason = $2 WHERE driver_id = ANY($1::uuid[]) AND ended_at IS NULL`,
    [ids, reason],
  );
  const { rows } = await tx.query<{ id: string; cognito_sub: string }>(
    `UPDATE public.driver SET signed_out_before = now() WHERE id = ANY($1::uuid[]) RETURNING id::text AS id, cognito_sub`,
    [ids],
  );
  await tx.query(`DELETE FROM public.device_token WHERE audience = 'driver' AND subject_sub = ANY($1::text[])`, [rows.map((r) => r.cognito_sub)]);
  return rows.map((r) => ({ driverId: r.id, sub: r.cognito_sub }));
}

/** 03:10 daily: closes the record of a session whose phone has not come back to close it. The phone ends itself. */
export async function closeOvernight(tx: Queryable): Promise<number> {
  const res = await tx.query(
    `UPDATE public.phone_session SET ended_at = ends_at, end_reason = 'overnight' WHERE ended_at IS NULL AND ends_at <= now()`,
  );
  return res.rowCount ?? 0;
}

/** Whether this driver signed in by email code, recently enough to choose a PIN without the old one (R7). */
export async function emailCodeIsFresh(tx: Queryable, driverId: string, authTime: number, minutes = 10): Promise<boolean> {
  const { rows } = await tx.query<{ fresh: boolean }>(`SELECT to_timestamp($1) > now() - make_interval(mins => $2) AS fresh`, [authTime, minutes]);
  return rows[0]!.fresh && !(await tokenBeganByPin(tx, driverId, authTime, null));
}

/** Whether a token issued at `authTime` was ended remotely. Written once; the driver guard asks it. */
export function tokenIsEnded(authTime: number | null, signedOutBefore: Date | null): boolean {
  if (!signedOutBefore) return false;
  // Whole seconds on both sides: a sign-in in the same second as the ending is refused and simply signs in again.
  return authTime === null || authTime <= Math.floor(signedOutBefore.getTime() / 1000);
}
