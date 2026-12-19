// 135: GET /fleet/v1/runs?date= - Dispatch's day. Any active staff.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, preamble, type AuthedEvent } from "@effy/edge-shared";
import { melbourneDate } from "@effy/shared-types";

import { readDay } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "read");
  if (denied(g)) return g.deny;
  const date = event.queryStringParameters?.date;
  try {
    return json(200, await readDay(date && DAY.test(date) ? date : melbourneDate(new Date())), scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
