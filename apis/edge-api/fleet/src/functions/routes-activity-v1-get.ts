// 135: GET /fleet/v1/routes/{routeId}/activity - the route's story in the activity drawer (104). Any active staff.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { activityResponse, preamble, type AuthedEvent } from "@effy/edge-shared";

import { routeActivitySource } from "../activity/sources";
import { denied, guard, mapFleetError } from "../shared/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "read");
  if (denied(g)) return g.deny;
  try {
    return await activityResponse(event.queryStringParameters, scope, "bo-route", async () => routeActivitySource(event.pathParameters?.routeId ?? ""));
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
