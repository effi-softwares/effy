// 132: Apple's rule for apps offering Sign in with Apple - when an account is erased, Effy's authorization at Apple is
// revoked. Only a native sign-in from the iPhone app leaves a token to revoke (`customer_apple_authorization`).
import { logger, pooled, type Queryable } from "@effy/edge-shared"

import { appleConfig, revokeRefreshToken } from "../sign-in/apple/apple-client"
import { forgetToken, tokenFor } from "../sign-in/apple/token-store"

/** Throws when Apple refused or could not be reached: the erasure stops there and is tried again next run. */
export async function revokeAppleFor(sub: string, q: Queryable = pooled): Promise<void> {
  const token = await tokenFor(q, sub)
  if (!token) return
  const config = appleConfig()
  if (!config) {
    // Apple switched off since: nothing can sign the revocation. Kept (sealed) until it can, and said.
    logger.warn({}, "erasure: an Apple authorization is waiting - Sign in with Apple is switched off here")
    return
  }
  await revokeRefreshToken(config, token)
  await forgetToken(q, sub)
}
