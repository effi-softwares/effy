// PUBLIC to the gateway, phone-signed (124): a driver's PIN. The answer is a ticket for Cognito, never a token.
import { json, parseJsonBody, refused } from "@effy/edge-shared";

import { isUuid, phoneSigned, text } from "../phone/handler-support";
import { signInByPin } from "../phone/service";

export const handler = phoneSigned(async (event, phone, scope) => {
  const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
  const driverId = text(body, "driverId", 64);
  const pin = text(body, "pin", 16);
  if (!isUuid(driverId) || !pin) return refused(scope, 400, "invalid_request", "a driver and a PIN are required");
  const out = await signInByPin(phone, { driverId, pin });
  switch (out.kind) {
    case "ok":
      return json(200, out.body, scope);
    case "wrong":
      return refused(scope, 422, "pin_wrong", "that PIN is not right", { triesLeft: out.triesLeft });
    case "locked":
      return refused(scope, 423, "pin_locked", "this PIN is locked");
    case "paused":
      return refused(scope, 429, "phone_paused", "PIN sign-in is paused on this phone", { until: out.until.toISOString() });
    case "not_set":
      return refused(scope, 409, "pin_not_set", "this driver has no PIN");
    case "unavailable":
      return refused(scope, 409, "driver_unavailable", "this driver cannot sign in on this phone");
  }
});
