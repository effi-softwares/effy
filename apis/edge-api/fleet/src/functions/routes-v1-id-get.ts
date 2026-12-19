// 135: GET /fleet/v1/routes/{routeId} - a route and its stops (its activity is the drawer's). Any active staff.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, preamble, problem, type AuthedEvent } from "@effy/edge-shared";

import { detail } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "read");
  if (denied(g)) return g.deny;
  const routeId = event.pathParameters?.routeId ?? "";
  try {
    const route = UUID.test(routeId) ? await detail(routeId) : null;
    if (!route) return problem(404, "not_found", "Not found", "no such route", scope);
    return json(200, route, scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
