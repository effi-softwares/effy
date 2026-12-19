// 135: GET /driver/v1/history/{routeId} - one past route: stops with the suburb only (FR-032).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, pooled, problem, type AuthedEvent } from "@effy/edge-shared";

import { authenticate } from "../driver/guard";
import { historyRoute } from "../route/repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const routeId = event.pathParameters?.routeId ?? "";
  const found = UUID.test(routeId) ? await historyRoute(pooled, guard.driver.id, routeId) : null;
  if (!found) return problem(404, "not_found", "No such route", "that route isn't yours", guard.scope);
  return json(200, found, guard.scope);
};
