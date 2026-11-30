// Registering, renaming and removing Effy phones (124): the one writer of public.shared_phone and
// public.phone_registration_code.
import { randomInt } from "node:crypto";

import {
  normalisePhoneCode, PHONE_CODE_ALPHABET, PHONE_CODE_LENGTH, PHONE_QR_PREFIX,
  type PhoneCodeCreated, type PhoneCodeState, type PhoneRegisterRequest, type PhoneRemovedReason,
} from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { emitMetric } from "../lib/metrics";
import { auditPhone } from "./audit";
import { PhoneRefusalError } from "./errors";
import { PHONES_METRIC_NAMESPACE } from "./pin";
import { endDriverSessions, type SignedOutDriver } from "./sessions";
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

function newCode(): string {
  let code = "";
  for (let i = 0; i < PHONE_CODE_LENGTH; i++) code += PHONE_CODE_ALPHABET[randomInt(PHONE_CODE_ALPHABET.length)];
  return code;
}

/** The code is returned once and kept only as a digest. */
export async function createCode(tx: Queryable, input: { name: unknown; actorSub: string }): Promise<PhoneCodeCreated> {
  const name = cleanPhoneName(input.name);
  await withRegistryLock(tx);
  if (await nameIsTaken(tx, name, null)) throw new PhoneRefusalError("phone_name_taken");
  const code = newCode();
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
  if (!found) throw new PhoneRefusalError("code_invalid");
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
