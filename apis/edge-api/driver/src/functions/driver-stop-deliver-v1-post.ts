// 135: POST /driver/v1/stops/{stopId}/deliver - see contracts/driver-api.md.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";

import { authenticate } from "../driver/guard";
import { runStop } from "../route/handler";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  return runStop("deliver", guard, event);
};
