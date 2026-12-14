// Registering, renaming and removing Effy phones (124): the one writer of public.shared_phone and
// public.phone_registration_code.
import { randomInt } from "node:crypto";

import {
  normalisePhoneCode, PHONE_CODE_ALPHABET, PHONE_CODE_LENGTH, PHONE_QR_PREFIX, REVIEW_PHONE_NAME, REVIEW_PHONES_MAX,
  type PhoneCodeCreated, type PhoneCodeState, type PhoneRegisterRequest, type PhoneRemovedReason, type ReviewSet,
} from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { emitMetric } from "../lib/metrics";
import { auditPhone } from "./audit";
import { PhoneRefusalError } from "./errors";
import { PHONES_METRIC_NAMESPACE } from "./pin";
import { endDriverSessions, type SignedOutDriver } from "./sessions";
import { SYSTEM_124 } from "./audit";
import { sha256 } from "./signature";

export const PHONE_NAME_MAX = 40;
export const CODE_MINUTES = 10;
const REMOVED_REASONS: readonly PhoneRemovedReason[] = ["lost", "retired", "other"];

export function cleanPhoneName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (name.length === 0 || name.length > PHONE_NAME_MAX) throw new PhoneRefusalError("name_invalid");
  return name;
}

/** Serialises names and codes, so two people cannot take one name at once. Held until the transaction ends. */
async function withRegistryLock(tx: Queryable): Promise<void> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext('public.shared_phone'))`);
}

async function nameIsTaken(tx: Queryable, name: string, exceptId: string | null): Promise<boolean> {
  const { rows } = await tx.query(
    `SELECT 1 FROM public.shared_phone WHERE removed_at IS NULL AND lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [name, exceptId],
  );
  return rows.length > 0;
}

async function staffId(tx: Queryable, sub: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(`SELECT id::text AS id FROM admin.staff WHERE cognito_sub = $1`, [sub]);
  if (!rows[0]) throw new Error("phones: no staff record for the caller");
  return rows[0].id;
}

/** A code in the registration format (`normalisePhoneCode`): the single-use ones here, and the review setup code (129 A). */
export function newPhoneCode(): string {
  let code = "";
  for (let i = 0; i < PHONE_CODE_LENGTH; i++) code += PHONE_CODE_ALPHABET[randomInt(PHONE_CODE_ALPHABET.length)];
  return code;
}

/** The code is returned once and kept only as a digest. */
export async function createCode(tx: Queryable, input: { name: unknown; actorSub: string }): Promise<PhoneCodeCreated> {
  const name = cleanPhoneName(input.name);
  await withRegistryLock(tx);
  if (await nameIsTaken(tx, name, null)) throw new PhoneRefusalError("phone_name_taken");
  const code = newPhoneCode();
  const { rows } = await tx.query<{ id: string; expires_at: Date }>(
    `INSERT INTO public.phone_registration_code (phone_name, code_digest, created_by, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4)) RETURNING id::text AS id, expires_at`,
    [name, sha256(code), await staffId(tx, input.actorSub), CODE_MINUTES],
  );
  const row = rows[0]!;
  await auditPhone(tx, input.actorSub, "phone.code_created", { type: "phone_registration_code", id: row.id }, { name });
  return { codeId: row.id, code, qr: `${PHONE_QR_PREFIX}${code}`, expiresAt: row.expires_at.toISOString() };
}

export async function codeState(db: Queryable, codeId: string): Promise<PhoneCodeState | null> {
  const { rows } = await db.query<{ phone_id: string | null; cancelled: boolean; expired: boolean }>(
    `SELECT phone_id::text AS phone_id, cancelled_at IS NOT NULL AS cancelled, expires_at <= now() AS expired
       FROM public.phone_registration_code WHERE id = $1`,
    [codeId],
  );
  const r = rows[0];
  if (!r) return null;
  const state = r.phone_id ? "used" : r.cancelled ? "cancelled" : r.expired ? "expired" : "waiting";
  return { state, phoneId: r.phone_id };
}

/** Quiet when it is already used, cancelled or gone: the code no longer works either way. */
export async function cancelCode(tx: Queryable, codeId: string, actorSub: string): Promise<void> {
  const { rows } = await tx.query<{ phone_name: string }>(
    `UPDATE public.phone_registration_code SET cancelled_at = now()
      WHERE id = $1 AND used_at IS NULL AND cancelled_at IS NULL RETURNING phone_name`,
    [codeId],
  );
  if (rows[0]) await auditPhone(tx, actorSub, "phone.code_cancelled", { type: "phone_registration_code", id: codeId }, { name: rows[0].phone_name });
}

/** The caller has verified the request was signed by `publicKey` (`verifyNewPhone`). */
export async function registerPhone(
  tx: Queryable,
  input: Pick<PhoneRegisterRequest, "platform" | "model" | "osVersion" | "appVersion"> & { code: string; publicKey: Buffer },
): Promise<{ phoneId: string; name: string }> {
  const code = normalisePhoneCode(input.code);
  if (!code) throw new PhoneRefusalError("code_invalid");
  await withRegistryLock(tx);
  const { rows } = await tx.query<{ id: string; phone_name: string; created_by: string; creator_sub: string }>(
    `SELECT c.id::text AS id, c.phone_name, c.created_by::text AS created_by, st.cognito_sub AS creator_sub
       FROM public.phone_registration_code c JOIN admin.staff st ON st.id = c.created_by
      WHERE c.code_digest = $1 AND c.used_at IS NULL AND c.cancelled_at IS NULL AND c.expires_at > now()
      FOR UPDATE OF c`,
    [sha256(code)],
  );
  const found = rows[0];
  if (!found) return registerReviewPhone(tx, code, input);
  if (await nameIsTaken(tx, found.phone_name, null)) throw new PhoneRefusalError("phone_name_taken");
  const phone = await tx.query<{ id: string }>(
    `INSERT INTO public.shared_phone (name, public_key, platform, model, os_version, app_version, registered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text AS id`,
    [found.phone_name, input.publicKey, input.platform, short(input.model), short(input.osVersion), short(input.appVersion), found.created_by],
  );
  const phoneId = phone.rows[0]!.id;
  await tx.query(`UPDATE public.phone_registration_code SET used_at = now(), phone_id = $2 WHERE id = $1`, [found.id, phoneId]);
  // The staff member who made the code registered the phone: nobody is signed in on it.
  await auditPhone(tx, found.creator_sub, "phone.registered", { type: "shared_phone", id: phoneId }, { name: found.phone_name });
  emitMetric(PHONES_METRIC_NAMESPACE, "PhoneRegistered");
  return { phoneId, name: found.phone_name };
}

/**
 * 129 A (constitution v4.5.0; amendment B, v4.6.0): a review set's setup code, reusable while that set's access is on,
 * registers a store reviewer's own phone for THAT set as "Effy phone N", in the name of whoever set the code. At most
 * `REVIEW_PHONES_MAX` per set at once. Every refusal is `code_invalid`, as for a wrong single-use code: nothing tells a
 * guesser that a review code exists.
 */
async function registerReviewPhone(
  tx: Queryable,
  code: string,
  input: Pick<PhoneRegisterRequest, "platform" | "model" | "osVersion" | "appVersion"> & { publicKey: Buffer },
): Promise<{ phoneId: string; name: string }> {
  const { rows } = await tx.query<{ staff_id: string; set_by: string; set_key: ReviewSet }>(
    `SELECT rc.staff_id::text AS staff_id, rc.set_by, rc.set_key FROM public.review_phone_code rc
      WHERE rc.code_digest = $1 AND public.review_access_on(rc.set_key)`,
    [sha256(code)],
  );
  const setter = rows[0];
  if (!setter) throw new PhoneRefusalError("code_invalid");
  const live = await tx.query<{ name: string }>(`SELECT name FROM public.shared_phone WHERE removed_at IS NULL`);
  const reviewLive = await tx.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM public.shared_phone WHERE review_set = $1 AND removed_at IS NULL`,
    [setter.set_key],
  );
  if ((reviewLive.rows[0]?.n ?? 0) >= REVIEW_PHONES_MAX) {
    emitMetric(PHONES_METRIC_NAMESPACE, "ReviewPhoneLimit");
    throw new PhoneRefusalError("code_invalid");
  }
  const taken = new Set(live.rows.map((r) => r.name.toLowerCase()));
  let n = 1;
  while (taken.has(`${REVIEW_PHONE_NAME} ${n}`.toLowerCase())) n += 1;
  const name = `${REVIEW_PHONE_NAME} ${n}`;
  const phone = await tx.query<{ id: string }>(
    `INSERT INTO public.shared_phone (name, public_key, platform, model, os_version, app_version, registered_by, review_set)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::text AS id`,
    [name, input.publicKey, input.platform, short(input.model), short(input.osVersion), short(input.appVersion), setter.staff_id, setter.set_key],
  );
  const phoneId = phone.rows[0]!.id;
  await auditPhone(tx, setter.set_by, "phone.registered", { type: "shared_phone", id: phoneId }, { name, review: true, reviewSet: setter.set_key });
  emitMetric(PHONES_METRIC_NAMESPACE, "PhoneRegistered", 1, { review: "yes" });
  return { phoneId, name };
}

/**
 * A set's review access has ended (or is off): every one of THAT set's review phones is removed - it is told so at its
 * next request and forgets its registration - and whoever is signed in on one is signed out. The other set's phones are
 * untouched. In the name of whoever set the set's code. The caller ends their refresh tokens after commit (`finishSignOut`).
 */
export async function removeReviewPhones(tx: Queryable, set: ReviewSet): Promise<{ removed: number; signedOut: SignedOutDriver[] }> {
  const phones = await tx.query<{ id: string; name: string }>(
    `SELECT id::text AS id, name FROM public.shared_phone WHERE review_set = $1 AND removed_at IS NULL FOR UPDATE`,
    [set],
  );
  if (phones.rows.length === 0) return { removed: 0, signedOut: [] };
  const ids = phones.rows.map((p) => p.id);
  const open = await tx.query<{ driver_id: string }>(
    `SELECT DISTINCT driver_id::text AS driver_id FROM public.phone_session WHERE phone_id = ANY($1::uuid[]) AND ended_at IS NULL`,
    [ids],
  );
  const out = await endDriverSessions(tx, open.rows.map((r) => r.driver_id), "phone_removed");
  // Whoever set the code, else whoever registered the phone (the code may have been replaced since).
  await tx.query(
    `UPDATE public.shared_phone sp
        SET removed_at = now(), removed_reason = 'retired', revision = revision + 1,
            removed_by = COALESCE((SELECT rc.staff_id FROM public.review_phone_code rc WHERE rc.set_key = $2), sp.registered_by)
      WHERE sp.id = ANY($1::uuid[])`,
    [ids, set],
  );
  for (const p of phones.rows) {
    await auditPhone(tx, SYSTEM_124, "phone.removed", { type: "shared_phone", id: p.id }, { name: p.name, reason: "review_access_ended" });
  }
  emitMetric(PHONES_METRIC_NAMESPACE, "PhoneRemoved", ids.length);
  return { removed: ids.length, signedOut: out };
}

/** Display only, as the phone reports it: trimmed and bounded, never trusted. */
function short(v: string | undefined): string | null {
  const t = typeof v === "string" ? v.trim().slice(0, 80) : "";
  return t === "" ? null : t;
}

interface LockedPhone {
  name: string;
  revision: number;
  removed: boolean;
}

async function lockPhone(tx: Queryable, phoneId: string, revision: number | undefined): Promise<LockedPhone> {
  const { rows } = await tx.query<LockedPhone>(
    `SELECT name, revision, removed_at IS NOT NULL AS removed FROM public.shared_phone WHERE id = $1 FOR UPDATE`,
    [phoneId],
  );
  const row = rows[0];
  if (!row) throw new PhoneRefusalError("phone_not_found");
  if (row.removed) throw new PhoneRefusalError("phone_already_removed");
  if (revision !== undefined && row.revision !== revision) throw new PhoneRefusalError("stale");
  return row;
}

export async function renamePhone(tx: Queryable, input: { phoneId: string; name: unknown; revision?: number; actorSub: string }): Promise<void> {
  const name = cleanPhoneName(input.name);
  await withRegistryLock(tx);
  const row = await lockPhone(tx, input.phoneId, input.revision);
  if (row.name === name) return;
  if (await nameIsTaken(tx, name, input.phoneId)) throw new PhoneRefusalError("phone_name_taken");
  await tx.query(`UPDATE public.shared_phone SET name = $2, revision = revision + 1 WHERE id = $1`, [input.phoneId, name]);
  await auditPhone(tx, input.actorSub, "phone.renamed", { type: "shared_phone", id: input.phoneId }, { from: row.name, to: name });
}

/**
 * Nothing the phone sends is accepted again. Whoever is signed in on it is signed out of every phone: the caller ends
 * their refresh tokens and tells their apps after commit.
 */
export async function removePhone(
  tx: Queryable,
  input: { phoneId: string; reason: unknown; revision?: number; actorSub: string },
): Promise<SignedOutDriver[]> {
  const reason = REMOVED_REASONS.find((r) => r === input.reason);
  if (!reason) throw new PhoneRefusalError("reason_invalid");
  const row = await lockPhone(tx, input.phoneId, input.revision);
  const open = await tx.query<{ driver_id: string }>(
    `SELECT DISTINCT driver_id::text AS driver_id FROM public.phone_session WHERE phone_id = $1 AND ended_at IS NULL`,
    [input.phoneId],
  );
  const out = await endDriverSessions(tx, open.rows.map((r) => r.driver_id), "phone_removed");
  await tx.query(
    `UPDATE public.shared_phone SET removed_at = now(), removed_by = $2, removed_reason = $3, revision = revision + 1 WHERE id = $1`,
    [input.phoneId, await staffId(tx, input.actorSub), reason],
  );
  await auditPhone(tx, input.actorSub, "phone.removed", { type: "shared_phone", id: input.phoneId }, { name: row.name, reason, signedOut: out.length });
  emitMetric(PHONES_METRIC_NAMESPACE, "PhoneRemoved");
  return out;
}
