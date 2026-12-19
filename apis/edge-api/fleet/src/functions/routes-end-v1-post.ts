// 135: POST /fleet/v1/routes/{routeId}/end - end a route with a reason. Admin/manager. Audited.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, parseJsonBody, preamble, problem, type AuthedEvent } from "@effy/edge-shared";

import { dispatchProblem } from "../runs/handler-support";
import { end } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if (denied(g)) return g.deny;
  const routeId = event.pathParameters?.routeId ?? "";
  if (!UUID.test(routeId)) return problem(404, "not_found", "Not found", "no such route", scope);
  const body = parseJsonBody<{ reason?: unknown }>(event.body).value ?? {};
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 1 || reason.length > 300) {
    return problem(422, "validation_failed", "Say why", "A reason of 1 to 300 characters.", scope, [{ field: "reason", message: "1 to 300 characters." }]);
  }
  try {
    return json(200, await end(routeId, reason, g.sub), scope);
  } catch (err) {
    return dispatchProblem(err, scope) ?? mapFleetError(err, scope);
  }
};
