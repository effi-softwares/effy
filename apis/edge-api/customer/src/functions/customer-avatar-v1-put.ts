import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda"

import type { AuthedEvent } from "@effy/edge-shared"
import { json, parseJsonBody, preamble, problem, ProblemType, subject, unavailable } from "@effy/edge-shared"
import type { CustomerAvatarRequestDTO } from "@effy/shared-types"

import {
  AvatarNotOfferedError,
  chooseCustomerAvatar,
  CustomerBarredError,
  CustomerClosingError,
  CustomerNotFoundError,
} from "../customer/service"

/**
 * The customer chooses the picture they are shown as (2026-12-01; the driver app's 125). Only an offered avatar's id is
 * accepted; nothing else on the record changes. Answers with the fresh `CustomerDTO`.
 */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context)

  const sub = subject(event)
  if (!sub) {
    return problem(401, ProblemType.Unauthenticated, "Authentication required", "a valid token for the customer audience is required", scope)
  }

  const body = parseJsonBody<Partial<CustomerAvatarRequestDTO>>(event.body)
  if (body.errors.length > 0 || !body.value) {
    return problem(400, ProblemType.ValidationFailed, "Invalid request", body.errors[0]?.message ?? "the request body is not valid JSON", scope)
  }

  try {
    return json(200, await chooseCustomerAvatar(sub, body.value.avatar), scope)
  } catch (err) {
    if (err instanceof AvatarNotOfferedError) {
      return problem(400, ProblemType.ValidationFailed, "Not an avatar", "choose one of the avatars offered", scope)
    }
    if (err instanceof CustomerBarredError || err instanceof CustomerClosingError || err instanceof CustomerNotFoundError) {
      // One uniform refusal, as every profile write.
      scope.log.warn({ sub }, "avatar change refused")
      return problem(403, ProblemType.Forbidden, "Not permitted", "this account cannot be used", scope)
    }
    scope.log.error({ err, sub }, "avatar: not saved")
    return unavailable(scope)
  }
}
