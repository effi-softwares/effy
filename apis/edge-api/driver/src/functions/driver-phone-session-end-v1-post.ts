// The app's own ending of a session (124): End shift, Switch driver, overnight, or too many wrong PINs. Token AND
// phone-signed, and idempotent. Going off duty is its own route, called first by the app when asked.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { parseJsonBody, refused, unregisterDevice, withTransaction, type AuthedEvent } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { endSession } from "@effy/edge-shared/phones";

import { authenticate } from "../driver/guard";
import { isUuid, phoneSigned, text } from "../phone/handler-support";

const REASONS = ["end_shift", "switch_driver", "overnight", "pin_tries"] as const;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  return phoneSigned(async (_event, phone, scope) => {
    const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
    const sessionId = text(body, "sessionId", 64);
    const reason = REASONS.find((r) => r === body.reason);
    if (!isUuid(sessionId) || !reason) return refused(scope, 400, "invalid_request", "a session and a reason are required");
    await withTransaction((tx) => endSession(tx, { sessionId, phoneId: phone.id, driverId: guard.driver.id, reason }));
    // The app has normally unregistered already; this is for the time it could not.
    const fcmToken = text(body, "fcmToken");
    if (fcmToken) await unregisterDevice(guard.driver.subject, fcmToken);
    await announce([{ scope: "ops", kind: "phones" }]);
    return { statusCode: 204, headers: { "x-request-id": scope.requestId } };
  })(event, context);
};
