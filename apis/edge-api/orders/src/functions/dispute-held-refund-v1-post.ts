import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { internal, json, notFound, refused, validationFailed } from "@effy/edge-shared";

import { DisputeNotFoundError, DisputeOpenError, HeldRefundChangedError, settleHeldRefund } from "../disputes/service";
import { requireWriter } from "../lib/guard";

/** 130: after a lost dispute, send or call off one refund a shop made while it was open. Administrators and managers. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireWriter(event, context);
  if (!guard.ok) return guard.response;
  let body: { action?: unknown; expectedAmount?: unknown };
  try {
    body = JSON.parse(event.body ?? "{}") as typeof body;
  } catch {
    return validationFailed(guard.scope, "the body must be JSON");
  }
  if ((body.action !== "send" && body.action !== "cancel") || typeof body.expectedAmount !== "string") {
    return validationFailed(guard.scope, "action is send or cancel, and expectedAmount is the amount you saw");
  }
  try {
    const out = await settleHeldRefund(
      event.pathParameters?.disputeId ?? "", event.pathParameters?.refundId ?? "", body.action, body.expectedAmount, guard.sub,
    );
    return json(200, out, guard.scope);
  } catch (err) {
    if (err instanceof DisputeNotFoundError) return notFound(guard.scope);
    if (err instanceof DisputeOpenError) {
      return refused(guard.scope, 409, "dispute_open", "The dispute is still open. The bank decides what is returned until it ends.", { code: "dispute_open" });
    }
    if (err instanceof HeldRefundChangedError) {
      return refused(guard.scope, 409, "refund_changed", "That refund changed since you looked. Check it and try again.", { code: "refund_changed" });
    }
    guard.scope.log.error({ err }, "orders: held refund not settled");
    return internal(guard.scope);
  }
};
