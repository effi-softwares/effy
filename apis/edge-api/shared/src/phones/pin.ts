// A driver's PIN (124 research R3, R4): the ONE place that hashes, compares, limits, sets, clears or unlocks one.
// Never logged and never stored readable. Every function runs in the caller's transaction, and a refusal is RETURNED,
// never thrown: a wrong try must commit.
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

import { pinProblem, type DriverPinState, type PinProblem } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { emitMetric } from "../lib/metrics";
import { getSecretString } from "../lib/secrets";
import { auditPhone, SYSTEM_124 } from "./audit";
import { PhoneRefusalError } from "./errors";

export const PHONES_METRIC_NAMESPACE = "Effy/Phones";

/** Wrong PINs in a row, on any phone, before a driver's PIN locks. */
export const PIN_TRIES = 5;
/** Wrong PINs on one phone, whoever's, within the window, before PIN sign-in pauses there. */
export const PHONE_TRIES = 10;
export const PHONE_WINDOW_MINUTES = 15;

// scrypt cost: 32 MB and one core's ~60 ms. `maxmem` must exceed 128·N·r.
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const HASH_BYTES = 32;
const SALT_BYTES = 16;

/** Tests inject one; production reads the secret. */
export type PepperSource = () => Promise<string>;

export const pepperFromSecret: PepperSource = async () => {
  const arn = process.env.PIN_PEPPER_SECRET_ARN;
  if (!arn) throw new Error("phones: PIN_PEPPER_SECRET_ARN is not set");
  const { key } = JSON.parse(await getSecretString(arn)) as { key?: string };
  // Fail loudly: an unset or short pepper would leave a stolen table crackable in seconds.
  if (typeof key !== "string" || key.length < 32) throw new Error("phones: the PIN pepper is not set (at least 32 characters)");
  return key;
};

export async function hashPin(pin: string, salt: Buffer, pepper: string): Promise<Buffer> {
  const peppered = createHmac("sha256", pepper).update(pin, "utf8").digest();
  return new Promise((resolve, reject) => {
    scrypt(peppered, salt, HASH_BYTES, SCRYPT, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

interface PinRow {
  pin_hash: Buffer | null;
  pin_salt: Buffer | null;
  failed_count: number;
  locked: boolean;
}

/** Locked for the rest of the transaction, so parallel guesses are counted one after another. */
async function lockPin(tx: Queryable, driverId: string): Promise<PinRow | null> {
  const { rows } = await tx.query<PinRow>(
    `SELECT pin_hash, pin_salt, failed_count, locked_at IS NOT NULL AS locked FROM public.driver_pin WHERE driver_id = $1 FOR UPDATE`,
    [driverId],
  );
  return rows[0] ?? null;
}

/** Until when PIN sign-in is paused on this phone, or null. */
export async function phonePausedUntil(tx: Queryable, phoneId: string): Promise<Date | null> {
  const { rows } = await tx.query<{ n: string; oldest: Date | null }>(
    `SELECT count(*) AS n, min(at) AS oldest FROM (
       SELECT at FROM public.phone_pin_attempt
        WHERE phone_id = $1 AND at > now() - make_interval(mins => $2) ORDER BY at DESC LIMIT $3) recent`,
    [phoneId, PHONE_WINDOW_MINUTES, PHONE_TRIES],
  );
  const row = rows[0]!;
  if (Number(row.n) < PHONE_TRIES || !row.oldest) return null;
  return new Date(row.oldest.getTime() + PHONE_WINDOW_MINUTES * 60_000);
}

export type PinCheck =
  | { kind: "ok" }
  | { kind: "wrong"; triesLeft: number }
  | { kind: "locked" }
  | { kind: "paused"; until: Date }
  | { kind: "not_set" };

/**
 * Checks a PIN and counts a miss. `phoneId` null: no phone is involved (a signed-in driver on their own phone).
 * A locked driver's and an unknown driver's tries still count against the phone.
 */
export async function checkPin(
  tx: Queryable,
  input: { driverId: string; pin: string; phoneId: string | null },
  pepper: PepperSource = pepperFromSecret,
): Promise<PinCheck> {
  const { driverId, pin, phoneId } = input;
  if (phoneId) {
    // Serialises attempts on this phone, so parallel tries cannot slip past the pause.
    await tx.query(`SELECT 1 FROM public.shared_phone WHERE id = $1 FOR UPDATE`, [phoneId]);
    const until = await phonePausedUntil(tx, phoneId);
    if (until) return { kind: "paused", until };
  }
  const row = await lockPin(tx, driverId);
  const miss = async (): Promise<void> => {
    if (!phoneId) return;
    await tx.query(`INSERT INTO public.phone_pin_attempt (phone_id, driver_id) VALUES ($1, $2)`, [phoneId, driverId]);
    if (await phonePausedUntil(tx, phoneId)) emitMetric(PHONES_METRIC_NAMESPACE, "PhonePaused");
  };

  if (!row?.pin_hash || !row.pin_salt) {
    await miss();
    return { kind: "not_set" };
  }
  if (row.locked) {
    await miss();
    return { kind: "locked" };
  }

  const offered = await hashPin(pin, row.pin_salt, await pepper());
  if (offered.length === row.pin_hash.length && timingSafeEqual(offered, row.pin_hash)) {
    if (row.failed_count > 0) await tx.query(`UPDATE public.driver_pin SET failed_count = 0 WHERE driver_id = $1`, [driverId]);
    return { kind: "ok" };
  }

  emitMetric(PHONES_METRIC_NAMESPACE, "PinWrong");
  await miss();
  const failed = row.failed_count + 1;
  if (failed >= PIN_TRIES) {
    await tx.query(
      `UPDATE public.driver_pin SET failed_count = $2, locked_at = now(), locked_phone_id = $3 WHERE driver_id = $1`,
      [driverId, failed, phoneId],
    );
    await auditPhone(tx, SYSTEM_124, "driver.pin_locked", { type: "driver", id: driverId }, { phoneId });
    emitMetric(PHONES_METRIC_NAMESPACE, "PinLocked");
    return { kind: "locked" };
  }
  await tx.query(`UPDATE public.driver_pin SET failed_count = $2 WHERE driver_id = $1`, [driverId, failed]);
  return { kind: "wrong", triesLeft: PIN_TRIES - failed };
}

export type PinSet = { kind: "set" | "changed" } | { kind: "too_easy"; problem: PinProblem };

/** Stores a new PIN and clears any lock. The caller has already decided this driver may set one. */
export async function setPin(
  tx: Queryable,
  input: { driverId: string; pin: string; actorSub: string },
  pepper: PepperSource = pepperFromSecret,
): Promise<PinSet> {
  const { rows } = await tx.query<{ contact_phone: string | null }>(`SELECT contact_phone FROM public.driver WHERE id = $1`, [input.driverId]);
  if (!rows[0]) throw new PhoneRefusalError("driver_not_found");
  const problem = pinProblem(input.pin, rows[0].contact_phone);
  if (problem) return { kind: "too_easy", problem };

  const existing = await lockPin(tx, input.driverId);
  const salt = randomBytes(SALT_BYTES);
  const hash = await hashPin(input.pin, salt, await pepper());
  await tx.query(
    `INSERT INTO public.driver_pin (driver_id, pin_hash, pin_salt, changed_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (driver_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, pin_salt = EXCLUDED.pin_salt, changed_at = now(),
       failed_count = 0, locked_at = NULL, locked_phone_id = NULL`,
    [input.driverId, hash, salt],
  );
  const kind = existing?.pin_hash ? "changed" : "set";
  await auditPhone(tx, input.actorSub, kind === "set" ? "driver.pin_set" : "driver.pin_changed", { type: "driver", id: input.driverId });
  return { kind };
}

/** Back-office. False when there was no PIN to clear. */
export async function clearPin(tx: Queryable, driverId: string, actorSub: string): Promise<boolean> {
  const res = await tx.query(
    `UPDATE public.driver_pin SET pin_hash = NULL, pin_salt = NULL, changed_at = now(), failed_count = 0, locked_at = NULL,
            locked_phone_id = NULL
      WHERE driver_id = $1 AND pin_hash IS NOT NULL`,
    [driverId],
  );
  if ((res.rowCount ?? 0) === 0) return false;
  await auditPhone(tx, actorSub, "driver.pin_cleared", { type: "driver", id: driverId });
  return true;
}

/** Back-office. */
export async function unlockPin(tx: Queryable, driverId: string, actorSub: string): Promise<void> {
  const res = await tx.query(
    `UPDATE public.driver_pin SET failed_count = 0, locked_at = NULL, locked_phone_id = NULL WHERE driver_id = $1 AND locked_at IS NOT NULL`,
    [driverId],
  );
  if ((res.rowCount ?? 0) === 0) throw new PhoneRefusalError("pin_not_locked");
  await auditPhone(tx, actorSub, "driver.pin_unlocked", { type: "driver", id: driverId });
}

/** A PIN sign-in lives this long between the server granting it and the token it leads to. */
export const GRANT_WINDOW_SECONDS = 120;

/** A correct PIN on a registered phone: remembered, so the server knows how the token that follows began. */
export async function grantPinSignIn(tx: Queryable, driverId: string, phoneId: string): Promise<void> {
  await tx.query(`INSERT INTO public.phone_pin_grant (driver_id, phone_id) VALUES ($1, $2)`, [driverId, phoneId]);
}

/** Whether the token issued at `authTime` (seconds) followed a granted PIN - on `phoneId`, or on any phone when null. */
export async function tokenBeganByPin(tx: Queryable, driverId: string, authTime: number, phoneId: string | null): Promise<boolean> {
  const { rows } = await tx.query(
    `SELECT 1 FROM public.phone_pin_grant
      WHERE driver_id = $1 AND ($3::uuid IS NULL OR phone_id = $3::uuid)
        AND to_timestamp($2) BETWEEN at - interval '5 seconds' AND at + make_interval(secs => $4) LIMIT 1`,
    [driverId, authTime, phoneId, GRANT_WINDOW_SECONDS],
  );
  return rows.length > 0;
}

/** For back-office and the driver's own `needsPin`. */
export async function pinState(db: Queryable, driverId: string): Promise<DriverPinState> {
  const { rows } = await db.query<{ has_pin: boolean; changed_at: Date | null; locked_at: Date | null; phone_id: string | null; phone_name: string | null }>(
    `SELECT p.pin_hash IS NOT NULL AS has_pin, p.changed_at, p.locked_at, sp.id::text AS phone_id, sp.name AS phone_name
       FROM public.driver_pin p LEFT JOIN public.shared_phone sp ON sp.id = p.locked_phone_id WHERE p.driver_id = $1`,
    [driverId],
  );
  const r = rows[0];
  if (!r?.has_pin) return { state: "none", changedAt: null, lockedAt: null, lockedPhone: null };
  return {
    state: r.locked_at ? "locked" : "set",
    changedAt: r.changed_at?.toISOString() ?? null,
    lockedAt: r.locked_at?.toISOString() ?? null,
    lockedPhone: r.phone_id && r.phone_name ? { id: r.phone_id, name: r.phone_name } : null,
  };
}
