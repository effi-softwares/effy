// 132 (constitution v4.7.0): completing a native Apple sign-in. Apple's token is verified, the account found or made by
// THE linking rule (`lib/account-linking.ts`, the same one the pre-sign-up trigger uses: a provider-verified email, one
// person one `sub`), Apple's refresh token kept for revocation, and a single-use ticket issued that the auth challenge
// offers once in place of an emailed code (124's mechanism, extended to the customer pool).
import { issueTicket } from "@effy/edge-shared/phone-ticket"
import { logger, pooled, type Queryable } from "@effy/edge-shared"

import { linkFederatedIdentity, normaliseEmail, type CognitoAdmin } from "../../lib/account-linking"
import { appleConfig, exchangeCode, type AppleConfig } from "./apple-client"
import { keepToken } from "./token-store"
import { verifyAppleIdentityToken } from "./verify"

/** The provider's name on the pool (Terraform: `aws_cognito_identity_provider.apple`). */
export const APPLE_PROVIDER = "SignInWithApple"

export class AppleSignInRefused extends Error {
  constructor(readonly code: "apple_off" | "apple_token_invalid" | "apple_email_unverified") {
    super(code)
    this.name = "AppleSignInRefused"
  }
}

export interface AppleSignInInput {
  identityToken: string
  authorizationCode: string
  rawNonce: string
}

export interface AppleSignInDeps {
  admin: CognitoAdmin & { subOf(userPoolId: string, username: string): Promise<string> }
  userPoolId: string
  config?: AppleConfig | null
  db?: Queryable
  verify?: typeof verifyAppleIdentityToken
  exchange?: typeof exchangeCode
  issue?: typeof issueTicket
}

export async function completeAppleSignIn(input: AppleSignInInput, deps: AppleSignInDeps): Promise<{ username: string; ticket: string }> {
  const config = deps.config === undefined ? appleConfig() : deps.config
  if (!config) throw new AppleSignInRefused("apple_off")

  let identity: Awaited<ReturnType<typeof verifyAppleIdentityToken>>
  try {
    identity = await (deps.verify ?? verifyAppleIdentityToken)(input.identityToken, { audience: config.clientId, rawNonce: input.rawNonce })
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "apple: identity token refused")
    throw new AppleSignInRefused("apple_token_invalid")
  }
  if (!identity.email || !identity.emailVerified) throw new AppleSignInRefused("apple_email_unverified")

  // ONE rule for every federated route: the native profile with this verified email, else a new one; Apple linked into it.
  const linked = await linkFederatedIdentity(
    { userPoolId: deps.userPoolId, federatedUsername: `${APPLE_PROVIDER}_${identity.sub}`, email: identity.email, emailVerified: "true" },
    {
      ...deps.admin,
      // Linking twice (the person signed in with Apple before) is not an error.
      async linkProvider(i) {
        try {
          await deps.admin.linkProvider(i)
        } catch (err) {
          if (err instanceof Error && /already linked|exists/i.test(err.message)) return
          throw err
        }
      },
    },
  )
  if (linked.outcome === "refused") throw new AppleSignInRefused("apple_email_unverified")

  const username = (await deps.admin.findNativeUserByEmail(deps.userPoolId, normaliseEmail(identity.email))) ?? normaliseEmail(identity.email)
  const sub = await deps.admin.subOf(deps.userPoolId, username)

  // Best-effort: without the refresh token the sign-in still works; erasure then has nothing to revoke for this sign-in.
  try {
    const refresh = await (deps.exchange ?? exchangeCode)(config, input.authorizationCode)
    if (refresh) await keepToken(deps.db ?? pooled, sub, identity.sub, refresh)
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.name : "Error" }, "apple: the refresh token was not kept")
  }

  const ticket = await (deps.issue ?? issueTicket)({ userPoolId: deps.userPoolId, sub })
  return { username, ticket }
}
