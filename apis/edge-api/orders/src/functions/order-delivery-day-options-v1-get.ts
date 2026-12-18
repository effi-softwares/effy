import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, pooled, unavailable } from "@effy/edge-shared";

import { dayOptions, deliveryDayError } from "../delivery-day/service";
import { requireDayChanger } from "../lib/guard";

/** 133: the days staff may move an order to, a month at a time. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireDayChanger(event, context);
  if (!guard.ok) return guard.response;
  try {
    const q = event.queryStringParameters ?? {};
    return json(200, await dayOptions(event.pathParameters?.orderId ?? "", q.from, q.to, { db: pooled }), guard.scope);
  } catch (err) {
    const refusal = deliveryDayError(err, guard.scope);
    if (refusal) return refusal;
    guard.scope.log.error({ err }, "orders: delivery day options failed");
    return unavailable(guard.scope);
  }
};
