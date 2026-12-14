// How a phone proves it is a registered Effy phone (124 research R2): an ECDSA P-256 signature by a key made on the
// phone that never leaves it. The canonical string is pinned to `phone-signature.fixtures.json` on both sides.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

import type { ReviewSet } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { PhoneRequestError } from "./errors";

export const PHONE_CLOCK_SKEW_SECONDS = 120;

/** What a phone sends; the gateway lower-cases header names. */
export interface PhoneHeaders {
  phoneId: string;
  time: string;
  nonce: string;
  signature: string;
}

/** The parts of a request a signature covers. */
export interface SignedParts {
  method: string;
  path: string;
  /** The exact body bytes as sent; "" when there is none. */
  body: string;
}

interface SignedEvent {
  headers?: Record<string, string | undefined>;
  rawPath: string;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext: { http: { method: string } };
}

const NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sha256(input: string | Buffer): Buffer {
  return createHash("sha256").update(input).digest();
}

/** Pinned: `phone-signature.fixtures.json`, and the app's `PhoneSigner.kt`. */
export function canonicalString(parts: SignedParts, time: string, nonce: string): string {
  return ["effy-phone-v1", parts.method.toUpperCase(), parts.path, time, nonce, sha256(parts.body).toString("hex")].join("\n");
}

export function partsOf(event: SignedEvent): SignedParts {
  const raw = event.body ?? "";
  return {
    method: event.requestContext.http.method,
    path: event.rawPath,
    body: event.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw,
  };
}

function headersOf(event: SignedEvent): PhoneHeaders | null {
  const h = event.headers ?? {};
  const phoneId = h["x-effy-phone"];
  const time = h["x-effy-time"];
  const nonce = h["x-effy-nonce"];
  const signature = h["x-effy-signature"];
  if (!phoneId || !time || !nonce || !signature) return null;
  if (!/^\d{10}$/.test(time) || !NONCE.test(nonce)) return null;
  return { phoneId, time, nonce, signature };
}

/** A P-256 public key, or null. Anything else (another curve, RSA, rubbish) is refused. */
export function p256(spkiDer: Buffer): KeyObject | null {
  try {
    const key = createPublicKey({ key: spkiDer, format: "der", type: "spki" });
    return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? key : null;
  } catch {
    return null;
  }
}

function signatureIsGood(key: KeyObject, headers: PhoneHeaders, parts: SignedParts): boolean {
  try {
    return verify(
      "sha256",
      Buffer.from(canonicalString(parts, headers.time, headers.nonce), "utf8"),
      { key, dsaEncoding: "der" },
      Buffer.from(headers.signature, "base64"),
    );
  } catch {
    return false;
  }
}

function timeIsNear(time: string, now: Date): boolean {
  return Math.abs(Math.floor(now.getTime() / 1000) - Number(time)) <= PHONE_CLOCK_SKEW_SECONDS;
}

/** True the first time a key uses a nonce. Written only AFTER the signature is good, so a stranger cannot fill it. */
async function firstUse(db: Queryable, spkiDer: Buffer, nonce: string): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO public.phone_request_nonce (phone_key_digest, nonce) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1 AS ok`,
    [sha256(spkiDer), nonce],
  );
  return res.rows.length === 1;
}

export interface VerifiedPhone {
  id: string;
  name: string;
  /** A store reviewer's phone (129 A) and its review set (amendment B): only that set's drivers sign in on it. Null: a real phone. */
  reviewSet: ReviewSet | null;
}

/**
 * The registered phone that signed this request. Throws `PhoneRequestError`: `removed` only when the signature is the
 * removed phone's own, `unrecognised` for everything else. Run it BEFORE the caller's transaction: the nonce must stay
 * spent even if the work rolls back.
 */
export async function verifyPhoneRequest(db: Queryable, event: SignedEvent, now: Date = new Date()): Promise<VerifiedPhone> {
  const headers = headersOf(event);
  if (!headers || !UUID.test(headers.phoneId) || !timeIsNear(headers.time, now)) throw new PhoneRequestError("unrecognised");
  const { rows } = await db.query<{ id: string; name: string; public_key: Buffer; removed: boolean; review_set: ReviewSet | null }>(
    `SELECT id::text AS id, name, public_key, removed_at IS NOT NULL AS removed, review_set FROM public.shared_phone WHERE id = $1`,
    [headers.phoneId],
  );
  const row = rows[0];
  const key = row ? p256(row.public_key) : null;
  if (!row || !key || !signatureIsGood(key, headers, partsOf(event))) throw new PhoneRequestError("unrecognised");
  if (row.removed) throw new PhoneRequestError("removed");
  if (!(await firstUse(db, row.public_key, headers.nonce))) throw new PhoneRequestError("unrecognised");
  await db.query(
    `UPDATE public.shared_phone SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '1 minute'`,
    [row.id],
  );
  return { id: row.id, name: row.name, reviewSet: row.review_set };
}

/** Registration: the request must be signed by the very key it registers, proving the phone holds it. */
export async function verifyNewPhone(db: Queryable, event: SignedEvent, spkiDer: Buffer, now: Date = new Date()): Promise<void> {
  const headers = headersOf(event);
  const key = p256(spkiDer);
  if (!headers || headers.phoneId !== "new" || !key || !timeIsNear(headers.time, now)) throw new PhoneRequestError("unrecognised");
  if (!signatureIsGood(key, headers, partsOf(event))) throw new PhoneRequestError("unrecognised");
  if (!(await firstUse(db, spkiDer, headers.nonce))) throw new PhoneRequestError("unrecognised");
}

/** Housekeeping: none of these outlives its window by more than a day. */
export async function purgePhoneTraces(db: Queryable): Promise<{ nonces: number; attempts: number; grants: number }> {
  const nonces = await db.query(`DELETE FROM public.phone_request_nonce WHERE seen_at < now() - interval '1 day'`);
  const attempts = await db.query(`DELETE FROM public.phone_pin_attempt WHERE at < now() - interval '1 day'`);
  const grants = await db.query(`DELETE FROM public.phone_pin_grant WHERE at < now() - interval '1 day'`);
  return { nonces: nonces.rowCount ?? 0, attempts: attempts.rowCount ?? 0, grants: grants.rowCount ?? 0 };
}
