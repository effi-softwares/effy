// A driver chooses or changes their PIN (124). Without the current one only straight after an email code - which the
// server decides from its own record of PIN sign-ins, never from the app (research R7).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { parseJsonBody, refused, withTransaction, type AuthedEvent } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";

import { authenticate, authTimeOf } from "../driver/guard";
import { mapPhoneError, text } from "../phone/handler-support";
import { writePin } from "../phone/pin";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const { scope, driver } = guard;
  const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
  const next = text(body, "next", 16);
  if (next === undefined) return refused(scope, 400, "invalid_request", "a PIN is required");
  try {
    const out = await withTransaction((tx) => writePin(tx, driver, { next, current: text(body, "current", 16), authTime: authTimeOf(event) ?? 0 }));
    if (out.kind === "current_required") return refused(scope, 409, "current_pin_required", "enter your current PIN first");
    if (out.kind === "too_easy") return refused(scope, 422, "pin_too_easy", "choose a PIN that is harder to guess", { problem: out.problem });
    if (out.kind === "wrong") return refused(scope, 422, "pin_wrong", "that PIN is not right", { triesLeft: out.triesLeft });
    if (out.kind === "locked") {
      await announce([{ scope: "ops", kind: "phones" }]);
      return refused(scope, 423, "pin_locked", "this PIN is locked");
    }
    await announce([{ scope: "ops", kind: "phones" }]);
    return { statusCode: 204, headers: { "x-request-id": scope.requestId } };
  } catch (err) {
    return mapPhoneError(err, scope);
  }
};
