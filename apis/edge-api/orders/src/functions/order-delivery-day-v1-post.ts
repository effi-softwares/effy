import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, unavailable, validationFailed } from "@effy/edge-shared";

import { changeOrderDay, deliveryDayError } from "../delivery-day/service";
import { requireDayChanger } from "../lib/guard";
import { getOrder } from "../orders/service";

/** 133: change a paid Effy order's delivery day. Admin, manager or csa; a reason is required and kept. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireDayChanger(event, context);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.body ?? "");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return validationFailed(guard.scope, "a valid request is required");
  }

  const orderId = event.pathParameters?.orderId ?? "";
  try {
    await changeOrderDay(orderId, body, guard.sub);
    return json(200, await getOrder(orderId), guard.scope);
  } catch (err) {
    const refusal = deliveryDayError(err, guard.scope);
    if (refusal) return refusal;
    guard.scope.log.error({ err }, "orders: delivery day change failed");
    return unavailable(guard.scope);
  }
};
