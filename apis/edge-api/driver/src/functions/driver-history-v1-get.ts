// 135: GET /driver/v1/history?before=YYYY-MM-DD - past routes by day, newest first (FR-032).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, pooled, type AuthedEvent } from "@effy/edge-shared";
import { addDays, melbourneDate } from "@effy/shared-types";

import { authenticate } from "../driver/guard";
import { historyDays } from "../route/repository";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const before = event.queryStringParameters?.before;
  const from = before && DAY.test(before) ? before : addDays(melbourneDate(new Date()), 1);
  return json(200, await historyDays(pooled, guard.driver.id, from), guard.scope);
};
