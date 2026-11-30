import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, unavailable, validationFailed } from "@effy/edge-shared";

import { changeDeliveryDetails, deliveryDetailsError } from "../delivery-details/service";
import { requireWriter } from "../lib/guard";

/** Pilot fix 25: correct a paid order's address, phone and instructions. Admin/manager; every change kept. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireWriter(event, context);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.body ?? "");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return validationFailed(guard.scope, "a valid request is required");
  }

  try {
    return json(200, await changeDeliveryDetails(event.pathParameters?.orderId ?? "", body, guard.sub), guard.scope);
  } catch (err) {
    const refusal = deliveryDetailsError(err, guard.scope);
    if (refusal) return refusal;
    guard.scope.log.error({ err }, "orders: delivery details change failed");
    return unavailable(guard.scope);
  }
};
