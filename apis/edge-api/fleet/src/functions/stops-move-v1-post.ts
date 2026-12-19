// 135: POST /fleet/v1/stops/{stopId}/move - a drop to another not-started route of its run, or back to waiting.
// Admin/manager. Audited.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, parseJsonBody, preamble, problem, type AuthedEvent } from "@effy/edge-shared";

import { dispatchProblem } from "../runs/handler-support";
import { move } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if (denied(g)) return g.deny;
  const stopId = event.pathParameters?.stopId ?? "";
  if (!UUID.test(stopId)) return problem(404, "not_found", "Not found", "no such stop", scope);
  const body = parseJsonBody<{ toRouteId?: unknown; reason?: unknown }>(event.body).value ?? {};
  const to = body.toRouteId === null || body.toRouteId === undefined ? null : typeof body.toRouteId === "string" && UUID.test(body.toRouteId) ? body.toRouteId : "bad";
  if (to === "bad") return problem(422, "validation_failed", "Choose a route", "toRouteId is a route id or null.", scope);
  const reason = typeof body.reason === "string" && body.reason.trim() !== "" ? body.reason.trim().slice(0, 300) : null;
  try {
    return json(200, await move(stopId, to, reason, g.sub), scope);
  } catch (err) {
    return dispatchProblem(err, scope) ?? mapFleetError(err, scope);
  }
};
