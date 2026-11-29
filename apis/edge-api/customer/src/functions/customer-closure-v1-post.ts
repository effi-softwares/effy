import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda"

import type { AuthedEvent } from "@effy/edge-shared"
import {
  json,
  parseJsonBody,
  preamble,
  problem,
  ProblemType,
  refused,
  unavailable,
} from "@effy/edge-shared"

import {
  ClosureAlreadyRequestedError,
  ClosureBlockedError,
  CustomerRecordMissingError,
  PaymentInProgressError,
  requestClosure,
} from "../closure/service"
import { requireCaller, TokenMismatchError } from "../password/identity"

/**
 * Closes the account immediately; erasure follows automatically on the date given, with no human step
 * and no deactivate option (113's hourly `accountErasure`). Unpaid checkouts close with it.
 */
export const handler = async (
  event: AuthedEvent,
  context: Context,
): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context)

  let caller
  try {
    caller = requireCaller(event)
  } catch (err) {
    if (err instanceof TokenMismatchError) {
      scope.log.warn({ reason: err.message }, "closure: refused at the identity guard")
      return problem(
        401,
        ProblemType.Unauthenticated,
        "Authentication required",
        "a valid customer session is required",
        scope,
      )
    }
    throw err
  }

  const body = parseJsonBody<{ code?: unknown }>(event.body)
  if (body.errors.length > 0 || !body.value) {
    return problem(
      400,
      ProblemType.ValidationFailed,
      "Invalid request",
      body.errors[0]?.message ?? "the request body is not valid JSON",
      scope,
    )
  }

  const code = typeof body.value.code === "string" ? body.value.code.trim() : ""
  if (code === "") {
    return problem(
      400,
      ProblemType.ValidationFailed,
      "Invalid request",
      "a verification code is required - a valid session alone is not sufficient",
      scope,
    )
  }

  try {
    const result = await requestClosure(caller.sub, caller.accessToken, code)
    scope.log.info(
      { sub: caller.sub, eraseOn: result.eraseOn },
      "account closure requested",
    )
    return json(200, result, scope)
  } catch (err) {
    return mapError(err, caller.sub, scope)
  }
}

function mapError(
  err: unknown,
  sub: string,
  scope: ReturnType<typeof preamble>,
): APIGatewayProxyStructuredResultV2 {
  // Each failure is distinct: a new code, an order to resolve, or nothing to do.
  if (err instanceof ClosureBlockedError) {
    // The client reads the preview again and shows the order (122 R13).
    return refused(scope, 409, "closure_blocked", "an order is on its way")
  }
  if (err instanceof PaymentInProgressError) {
    // 113: the client says "A payment for order {number} is going through. Try again in a few minutes."
    return refused(scope, 409, "payment_in_progress", "a payment for an unpaid order is going through - try again shortly", {
      errors: [{ field: "orderNumber", message: err.orderNumber }],
    })
  }
  if (err instanceof ClosureAlreadyRequestedError) {
    return refused(scope, 409, "closure_requested", "this account is already scheduled for deletion")
  }
  if (err instanceof CustomerRecordMissingError) {
    return problem(403, ProblemType.Forbidden, "Not permitted", "this account cannot be used", scope)
  }

  const name = (err as { name?: string })?.name
  if (name === "CodeMismatchException" || name === "ExpiredCodeException") {
    return problem(
      400,
      ProblemType.ValidationFailed,
      "That code did not work",
      "the code is incorrect or has expired - request a new one",
      scope,
    )
  }
  if (name === "LimitExceededException" || name === "TooManyRequestsException") {
    return problem(
      429,
      ProblemType.RateLimited,
      "Too many attempts",
      "wait a few minutes and try again",
      scope,
    )
  }

  scope.log.error({ err, sub }, "account closure failed")
  return unavailable(scope)
}
