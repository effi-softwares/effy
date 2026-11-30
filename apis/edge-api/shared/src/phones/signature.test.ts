import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { Queryable } from "../lib/db";
import { canonicalString, p256, PHONE_CLOCK_SKEW_SECONDS, verifyNewPhone, verifyPhoneRequest } from "./signature";

const PHONE = "7c1d7c1e-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-03T02:00:00Z");
const T = String(Math.floor(NOW.getTime() / 1000));

function keys(curve = "prime256v1"): { priv: KeyObject; spki: Buffer } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: curve });
  return { priv: privateKey, spki: publicKey.export({ format: "der", type: "spki" }) as Buffer };
}
const good = keys();

/** One phone; nonces are remembered, as the table does. */
function db(opts: { spki?: Buffer; removed?: boolean } = {}): Queryable & { nonces: Set<string> } {
  const nonces = new Set<string>();
  return {
    nonces,
    query: (async (sql: string, values: unknown[] = []) => {
      if (sql.includes("FROM public.shared_phone")) {
        return { rows: values[0] === PHONE ? [{ id: PHONE, name: "Van 3 phone", public_key: opts.spki ?? good.spki, removed: opts.removed ?? false }] : [], rowCount: 1 };
      }
      if (sql.includes("phone_request_nonce")) {
        const key = `${(values[0] as Buffer).toString("hex")}:${String(values[1])}`;
        if (nonces.has(key)) return { rows: [], rowCount: 0 };
        nonces.add(key);
        return { rows: [{ ok: 1 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }) as unknown as Queryable["query"],
  };
}

interface Ev {
  headers: Record<string, string>;
  rawPath: string;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext: { http: { method: string } };
}

function event(over: Partial<{ phone: string; time: string; nonce: string; key: KeyObject; path: string; signedPath: string; body: string; sentBody: string; method: string }> = {}): Ev {
  const { phone = PHONE, time = T, nonce = "AAAAAAAAAAAAAAAAAAAAAA", key = good.priv, path = "/driver/v1/phone/sign-in", body = '{"pin":"482913"}', method = "POST" } = over;
  const canonical = canonicalString({ method, path: over.signedPath ?? path, body }, time, nonce);
  return {
    headers: { "x-effy-phone": phone, "x-effy-time": time, "x-effy-nonce": nonce, "x-effy-signature": sign("sha256", Buffer.from(canonical), { key, dsaEncoding: "der" }).toString("base64") },
    rawPath: path,
    body: over.sentBody ?? body,
    requestContext: { http: { method } },
  };
}

const refused = (kind: string) => expect.objectContaining({ kind });

describe("verifyPhoneRequest (124 R2)", () => {
  it("accepts the phone's own signature and names it", async () => {
    await expect(verifyPhoneRequest(db(), event(), NOW)).resolves.toEqual({ id: PHONE, name: "Van 3 phone" });
  });

  it.each([
    ["another phone's key", event({ key: keys().priv })],
    ["a changed body", event({ sentBody: '{"pin":"000001"}' })],
    ["another path", event({ signedPath: "/driver/v1/phone/roster" })],
    ["a phone Effy does not know", event({ phone: "7c1d7c1e-0000-4000-8000-0000000000ff" })],
    ["an id that is not one", event({ phone: "x' OR 1=1" })],
    ["a time too old", event({ time: String(Number(T) - PHONE_CLOCK_SKEW_SECONDS - 1) })],
    ["a time too far ahead", event({ time: String(Number(T) + PHONE_CLOCK_SKEW_SECONDS + 1) })],
    ["a short nonce", event({ nonce: "short" })],
  ])("refuses %s", async (_what, ev) => {
    await expect(verifyPhoneRequest(db(), ev, NOW)).rejects.toEqual(refused("unrecognised"));
  });

  it("refuses a request with no signature headers", async () => {
    await expect(verifyPhoneRequest(db(), { ...event(), headers: {} }, NOW)).rejects.toEqual(refused("unrecognised"));
  });

  it("refuses the same request twice", async () => {
    const d = db();
    await verifyPhoneRequest(d, event(), NOW);
    await expect(verifyPhoneRequest(d, event(), NOW)).rejects.toEqual(refused("unrecognised"));
  });

  it("says removed only to the removed phone itself, and never spends a stranger's nonce", async () => {
    await expect(verifyPhoneRequest(db({ removed: true }), event(), NOW)).rejects.toEqual(refused("removed"));
    const d = db({ removed: true });
    await expect(verifyPhoneRequest(d, event({ key: keys().priv }), NOW)).rejects.toEqual(refused("unrecognised"));
    expect(d.nonces.size).toBe(0);
  });

  it("reads a base64 body as the bytes that were signed", async () => {
    const ev = event();
    await expect(verifyPhoneRequest(db(), { ...ev, body: Buffer.from(ev.body!).toString("base64"), isBase64Encoded: true }, NOW)).resolves.toBeTruthy();
  });
});

describe("verifyNewPhone", () => {
  const ev = (key: KeyObject) => event({ phone: "new", path: "/driver/v1/phone/register", key });
  it("needs the key being registered to have signed the request", async () => {
    await expect(verifyNewPhone(db(), ev(good.priv), good.spki, NOW)).resolves.toBeUndefined();
    await expect(verifyNewPhone(db(), ev(keys().priv), good.spki, NOW)).rejects.toEqual(refused("unrecognised"));
  });

  it("takes P-256 only", async () => {
    const other = keys("secp384r1");
    expect(p256(other.spki)).toBeNull();
    expect(p256(Buffer.from("rubbish"))).toBeNull();
    await expect(verifyNewPhone(db(), ev(other.priv), other.spki, NOW)).rejects.toEqual(refused("unrecognised"));
  });
});

describe("the canonical string", () => {
  const fixtures = JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../packages/shared-types/src/shared-phones.fixtures.json"), "utf8"),
  ) as { canonical: { method: string; path: string; time: string; nonce: string; body: string; expected: string }[] };
  it.each(fixtures.canonical)("$method $path is the one the app signs", (c) => {
    expect(canonicalString(c, c.time, c.nonce)).toBe(c.expected);
  });
});
