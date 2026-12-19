// 135: POST /driver/v1/location - the phone's latest position, kept only while on duty (FR-064-FR-066).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { parseJsonBody, problem, type AuthedEvent } from "@effy/edge-shared";

import { authenticate } from "../driver/guard";
import { reportLocation } from "../route/service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const result = await reportLocation(guard.driver, parseJsonBody(event.body).value);
  if (result === "invalid") return problem(422, "location_invalid", "That isn't a location", "lat and lng are required", guard.scope);
  return { statusCode: 204, headers: { "x-request-id": guard.scope.requestId } };
};
