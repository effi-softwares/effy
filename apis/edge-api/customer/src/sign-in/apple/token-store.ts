// 132: Apple's refresh token for a customer, encrypted (AES-256-GCM) under a key held in Secrets Manager. Kept only so
// that erasing the account can revoke Effy's Sign in with Apple authorization (Apple's rule). Read only by erasure.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

import { getSecretString, type Queryable } from "@effy/edge-shared"

async function key(env: NodeJS.ProcessEnv = process.env): Promise<Buffer> {
  const arn = env.APPLE_TOKEN_KEY_ARN
  if (!arn) throw new Error("apple: APPLE_TOKEN_KEY_ARN is not set")
  const k = Buffer.from((await getSecretString(arn)).trim(), "base64")
  if (k.length !== 32) throw new Error("apple: the token key must be 32 bytes, base64")
  return k
}

export async function seal(plain: string): Promise<Buffer> {
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", await key(), iv)
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body])
}

export async function open(sealed: Buffer): Promise<string> {
  const d = createDecipheriv("aes-256-gcm", await key(), sealed.subarray(0, 12))
  d.setAuthTag(sealed.subarray(12, 28))
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]).toString("utf8")
}

/**
 * Replaced on each native sign-in: the newest authorization is the one to revoke. Keyed by the sign-in id, because a
 * first sign-in comes before the customer's own record exists.
 */
export async function keepToken(q: Queryable, customerSub: string, appleSub: string, refreshToken: string): Promise<void> {
  await q.query(
    `INSERT INTO public.customer_apple_authorization (customer_sub, apple_sub, refresh_token_ciphertext)
     VALUES ($1, $2, $3)
     ON CONFLICT (customer_sub) DO UPDATE SET apple_sub = EXCLUDED.apple_sub, refresh_token_ciphertext = EXCLUDED.refresh_token_ciphertext,
       updated_at = now()`,
    [customerSub, appleSub, await seal(refreshToken)],
  )
}

/** The kept token for an erased account, or null. */
export async function tokenFor(q: Queryable, customerSub: string): Promise<string | null> {
  const r = await q.query<{ t: Buffer }>(`SELECT refresh_token_ciphertext AS t FROM public.customer_apple_authorization WHERE customer_sub = $1`, [customerSub])
  return r.rows[0] ? open(r.rows[0].t) : null
}

export async function forgetToken(q: Queryable, customerSub: string): Promise<void> {
  await q.query(`DELETE FROM public.customer_apple_authorization WHERE customer_sub = $1`, [customerSub])
}
