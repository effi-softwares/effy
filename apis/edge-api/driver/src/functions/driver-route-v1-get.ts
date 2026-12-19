// 135: GET /driver/v1/route - the next run, the live route, today's finished routes.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, type AuthedEvent } from "@effy/edge-shared";

import { authenticate } from "../driver/guard";
import { today } from "../route/service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  return json(200, await today(guard.driver), guard.scope);
};
