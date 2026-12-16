// 132: Apple's token endpoints - exchanging the native sheet's authorization code for a refresh token (kept, encrypted,
// so erasure can revoke it), and revoking it. The client secret is a short-lived ES256 JWT signed with Effy's Sign in
// with Apple key. Node crypto only; the key is read through the secrets extension.
import { createPrivateKey, createSign } from "node:crypto"

import { getSecretString } from "@effy/edge-shared"

import { APPLE_ISSUER } from "./verify"

const TIMEOUT_MS = 5_000

export interface AppleConfig {
  /** The iPhone app's bundle id: the native sheet's `client_id`. */
  clientId: string
  teamId: string
  keyId: string
  privateKeyArn: string
}

export function appleConfig(env: NodeJS.ProcessEnv = process.env): AppleConfig | null {
  if (env.APPLE_SIGN_IN !== "on") return null
  const clientId = env.APPLE_BUNDLE_ID ?? ""
  const teamId = env.APPLE_TEAM_ID ?? ""
  const keyId = env.APPLE_KEY_ID ?? ""
  const privateKeyArn = env.APPLE_PRIVATE_KEY_ARN ?? ""
  // Fail loudly: Apple switched on without its identifiers is a configuration error, never a guess.
  if (!clientId || !teamId || !keyId || !privateKeyArn) throw new Error("apple: APPLE_SIGN_IN is on but its identifiers are not set")
  return { clientId, teamId, keyId, privateKeyArn }
}

/** The client secret Apple asks for: ES256, five minutes. */
export async function clientSecret(c: AppleConfig, nowMs = Date.now()): Promise<string> {
  const key = createPrivateKey((await getSecretString(c.privateKeyArn)).trim())
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const iat = Math.floor(nowMs / 1000)
  const unsigned = `${enc({ alg: "ES256", kid: c.keyId })}.${enc({ iss: c.teamId, iat, exp: iat + 300, aud: APPLE_ISSUER, sub: c.clientId })}`
  const signature = createSign("SHA256").update(unsigned).sign({ key, dsaEncoding: "ieee-p1363" })
  return `${unsigned}.${signature.toString("base64url")}`
}

async function post(path: string, form: Record<string, string>, fetcher: typeof fetch): Promise<Response> {
  return fetcher(`${APPLE_ISSUER}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}

/** The refresh token for a just-made authorization; null when Apple gives none (the sign-in still goes ahead). */
export async function exchangeCode(c: AppleConfig, code: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const res = await post("/auth/token", { client_id: c.clientId, client_secret: await clientSecret(c), code, grant_type: "authorization_code" }, fetcher)
  if (!res.ok) return null
  const body = (await res.json().catch(() => ({}))) as { refresh_token?: unknown }
  return typeof body.refresh_token === "string" ? body.refresh_token : null
}

/** Apple's rule for apps that offer Sign in with Apple: an erased account's authorization is revoked. */
export async function revokeRefreshToken(c: AppleConfig, token: string, fetcher: typeof fetch = fetch): Promise<void> {
  const res = await post("/auth/revoke", { client_id: c.clientId, client_secret: await clientSecret(c), token, token_type_hint: "refresh_token" }, fetcher)
  if (!res.ok) throw Object.assign(new Error("apple refused the revocation"), { name: `AppleRevoke${res.status}` })
}
