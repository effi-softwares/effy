// POST /driver/v1/notifications/test (123): a test push to the signed-in driver's own phones, and nobody else's.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, preamble, refused, subject, unauthenticated, withTransaction, type AuthedEvent } from "@effy/edge-shared";
import type { DriverTestNotificationDTO } from "@effy/shared-types";

import { gated } from "../driver/guard";
import { sendTestNotification } from "../devices/test-notification";

export const handler = gated(async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const sub = subject(event);
  if (!sub) return unauthenticated(scope);
  const result = await withTransaction((tx) => sendTestNotification(tx, sub));
  if (result === "no_phone") return refused(scope, 409, "no_phone", "no phone is registered for this driver");
  if (result === "too_soon") return refused(scope, 429, "test_too_soon", "a test was sent less than a minute ago");
  const body: DriverTestNotificationDTO = { sent: true };
  return json(202, body, scope);
});
