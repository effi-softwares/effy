// 134 (B-09): a courier package handed to the courier, with one optional tracking link; on a package already sent it
// corrects the link (no second notification). Managers and staff alike.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { parseJsonBody, preamble, problem, ProblemType } from "@effy/edge-shared";

import { markSent } from "../courier/service";
import { gate, mapFulfillmentError } from "../fulfillments/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;
  const parsed = parseJsonBody<Record<string, unknown>>(event.body ?? "{}");
  if (!parsed.value) {
    return problem(400, ProblemType.ValidationFailed, "Validation failed", "a JSON body is required", scope, parsed.errors);
  }
  try {
    await markSent(g.actor, event.pathParameters?.id ?? "", parsed.value);
    return { statusCode: 204, headers: { "x-request-id": scope.requestId } };
  } catch (err) {
    return mapFulfillmentError(err, scope);
  }
};
