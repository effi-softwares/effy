// A driver has signed in on a registered phone (124): token AND phone-signed. Says how the sign-in began - which the
// server decides - and whether the app must ask for a PIN.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, parseJsonBody, withTransaction, type AuthedEvent } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { startSession } from "@effy/edge-shared/phones";
import type { PhoneSessionStartResponse } from "@effy/shared-types";

import { authenticate, authTimeOf } from "../driver/guard";
import { phoneSigned, text } from "../phone/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  return phoneSigned(async (_event, phone, scope) => {
    const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
    const s = await withTransaction((tx) =>
      startSession(tx, { phoneId: phone.id, driverId: guard.driver.id, authTime: authTimeOf(event) ?? 0, appVersion: text(body, "appVersion", 80) }),
    );
    await announce([{ scope: "ops", kind: "phones" }]);
    const answer: PhoneSessionStartResponse = { sessionId: s.sessionId, endsAt: s.endsAt, needsPin: s.needsPin };
    return json(201, answer, scope);
  })(event, context);
};
