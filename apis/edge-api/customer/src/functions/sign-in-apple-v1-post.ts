// 132 (constitution v4.7.0): PUBLIC - completes a native Apple sign-in from the iPhone app. Apple's identity token is
// the credential; this answers the Cognito username and a single-use ticket the app gives the auth challenge. A refusal
// is never 401 or 403 (the app's HTTP client would end a session on those): 422 with a code, words in sign-in-words.ts.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from "aws-lambda"

import { emitMetric, json, metricNamespace, preamble, refused, unavailable } from "@effy/edge-shared"

import { cognitoAdmin } from "../lib/cognito"
import { AppleSignInRefused, completeAppleSignIn } from "../sign-in/apple/service"

const MAX_TOKEN = 8_192

export const handler = async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(event.body ?? "{}") as Record<string, unknown>
  } catch {
    return refused(scope, 422, "apple_token_invalid", "Sign in with Apple didn't work. Continue with your email instead.", { code: "apple_token_invalid" })
  }
  const { identityToken, authorizationCode, rawNonce } = body
  if (
    typeof identityToken !== "string" || identityToken.length > MAX_TOKEN ||
    typeof authorizationCode !== "string" || authorizationCode.length > 1_024 ||
    typeof rawNonce !== "string" || rawNonce.length < 16 || rawNonce.length > 256
  ) {
    return refused(scope, 422, "apple_token_invalid", "Sign in with Apple didn't work. Continue with your email instead.", { code: "apple_token_invalid" })
  }
  const userPoolId = process.env.CUSTOMER_USER_POOL_ID ?? ""
  try {
    const out = await completeAppleSignIn({ identityToken, authorizationCode, rawNonce }, { admin: cognitoAdmin(), userPoolId })
    emitMetric(metricNamespace(), "FederatedSignIn", 1, { provider: "apple", outcome: "ticket" })
    return json(200, out, scope)
  } catch (err) {
    if (err instanceof AppleSignInRefused) {
      emitMetric(metricNamespace(), "FederatedSignIn", 1, { provider: "apple", outcome: err.code })
      const status = err.code === "apple_off" ? 404 : 422
      return refused(scope, status, err.code, err.code === "apple_email_unverified"
        ? "That Apple account's email isn't verified. Sign in with your email instead."
        : "Sign in with Apple didn't work. Continue with your email instead.", { code: err.code })
    }
    scope.log.error({ err: err instanceof Error ? err.name : "Error" }, "apple: sign-in failed")
    return unavailable(scope)
  }
}
