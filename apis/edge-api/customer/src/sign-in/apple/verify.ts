// 132 (constitution v4.7.0): Apple's identity token from the iPhone's native sheet. Verified here before anything else:
// signature against Apple's published keys, issuer, audience (the app's bundle id), expiry, and the nonce the app made
// (Apple carries its SHA-256). Node crypto only.
import { createHash, createPublicKey, createVerify, type JsonWebKey } from "node:crypto"

export const APPLE_ISSUER = "https://appleid.apple.com"
const KEYS_URL = "https://appleid.apple.com/auth/keys"
const TIMEOUT_MS = 3_000

export class AppleTokenInvalid extends Error {
  override name = "AppleTokenInvalid"
}

export interface AppleIdentity {
  /** Apple's stable id for this person and Effy's team: the same from the app and from the web. */
  sub: string
  email: string | null
  emailVerified: boolean
  /** A "Hide My Email" relay address. */
  privateEmail: boolean
}

interface AppleKey extends JsonWebKey {
  kid: string
}

let cachedKeys: { at: number; keys: AppleKey[] } | undefined

async function appleKeys(fetcher: typeof fetch, now: number, force = false): Promise<AppleKey[]> {
  if (!force && cachedKeys && now - cachedKeys.at < 3_600_000) return cachedKeys.keys
  const res = await fetcher(KEYS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`apple keys answered ${res.status}`)
  const body = (await res.json()) as { keys?: AppleKey[] }
  cachedKeys = { at: now, keys: body.keys ?? [] }
  return cachedKeys.keys
}

const b64 = (s: string) => Buffer.from(s, "base64url")
const truthy = (v: unknown) => v === true || v === "true"

export async function verifyAppleIdentityToken(
  token: string,
  expected: { audience: string; rawNonce: string },
  deps: { fetch?: typeof fetch; now?: () => number } = {},
): Promise<AppleIdentity> {
  const now = (deps.now ?? Date.now)()
  const parts = token.split(".")
  if (parts.length !== 3) throw new AppleTokenInvalid("not a JWT")
  const [h, p, sig] = parts as [string, string, string]
  let header: { kid?: string; alg?: string }
  let claims: Record<string, unknown>
  try {
    header = JSON.parse(b64(h).toString("utf8")) as typeof header
    claims = JSON.parse(b64(p).toString("utf8")) as Record<string, unknown>
  } catch {
    throw new AppleTokenInvalid("unreadable")
  }
  if (header.alg !== "RS256" || !header.kid) throw new AppleTokenInvalid("unexpected algorithm")

  const fetcher = deps.fetch ?? fetch
  let key = (await appleKeys(fetcher, now)).find((k) => k.kid === header.kid)
  // Apple rotates its keys: one we have never seen means read them again, once.
  if (!key) key = (await appleKeys(fetcher, now, true)).find((k) => k.kid === header.kid)
  if (!key) throw new AppleTokenInvalid("unknown key")

  const verifier = createVerify("RSA-SHA256")
  verifier.update(`${h}.${p}`)
  if (!verifier.verify(createPublicKey({ key, format: "jwk" }), b64(sig))) throw new AppleTokenInvalid("bad signature")

  if (claims.iss !== APPLE_ISSUER) throw new AppleTokenInvalid("wrong issuer")
  const aud = claims.aud
  if (aud !== expected.audience && !(Array.isArray(aud) && aud.includes(expected.audience))) throw new AppleTokenInvalid("wrong audience")
  if (typeof claims.exp !== "number" || claims.exp * 1000 < now) throw new AppleTokenInvalid("expired")
  const nonce = createHash("sha256").update(expected.rawNonce, "utf8").digest("hex")
  if (claims.nonce !== nonce) throw new AppleTokenInvalid("wrong nonce")
  if (typeof claims.sub !== "string" || claims.sub === "") throw new AppleTokenInvalid("no subject")

  return {
    sub: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    emailVerified: truthy(claims.email_verified),
    privateEmail: truthy(claims.is_private_email),
  }
}

/** Test seam. */
export function forgetAppleKeys(): void {
  cachedKeys = undefined
}
