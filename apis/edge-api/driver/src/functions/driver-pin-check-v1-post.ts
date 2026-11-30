// Is this the signed-in driver's PIN (124)? After an email code on an Effy phone, and when a locked app has used up its
// offline tries. A miss counts exactly as at sign-in - and against the phone, when one signed the request.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { parseJsonBody, refused, withTransaction, type AuthedEvent } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { checkPin } from "@effy/edge-shared/phones";

import { authenticate } from "../driver/guard";
import { phoneSigned, text } from "../phone/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  return phoneSigned(async (_event, phone, scope) => {
    const pin = text(parseJsonBody<Record<string, unknown>>(event.body).value ?? {}, "pin", 16);
    if (!pin) return refused(scope, 400, "invalid_request", "a PIN is required");
    const out = await withTransaction((tx) => checkPin(tx, { driverId: guard.driver.id, pin, phoneId: phone.id }));
    switch (out.kind) {
      case "ok":
        return { statusCode: 204, headers: { "x-request-id": scope.requestId } };
      case "wrong":
        return refused(scope, 422, "pin_wrong", "that PIN is not right", { triesLeft: out.triesLeft });
      case "locked":
        await announce([{ scope: "ops", kind: "phones" }]);
        return refused(scope, 423, "pin_locked", "this PIN is locked");
      case "paused":
        return refused(scope, 429, "phone_paused", "PIN sign-in is paused on this phone", { until: out.until.toISOString() });
      case "not_set":
        return refused(scope, 409, "pin_not_set", "this driver has no PIN");
    }
  })(event, context);
};
