// PUBLIC (124): a phone that is not registered yet. The code from back-office is the credential, and the request must be
// signed by the key being registered.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, parseJsonBody, pooled, preamble, refused, unavailable, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { PhoneRequestError, registerPhone, verifyNewPhone } from "@effy/edge-shared/phones";

import { mapPhoneError, phoneRefused, text } from "../phone/handler-support";

export const handler = async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
  const code = text(body, "code", 64);
  const publicKey = text(body, "publicKey", 512);
  const platform = body.platform === "android" || body.platform === "ios" ? body.platform : undefined;
  if (!code || !publicKey || !platform) return refused(scope, 400, "code_invalid", "a code, a key and a platform are required");
  const key = Buffer.from(publicKey, "base64");
  try {
    await verifyNewPhone(pooled, event, key);
  } catch (err) {
    if (err instanceof PhoneRequestError) return phoneRefused(scope, err);
    scope.log.error({ err: err instanceof Error ? err.name : "UnknownError" }, "phone: registration not verified");
    return unavailable(scope);
  }
  try {
    const made = await withTransaction((tx) =>
      registerPhone(tx, { code, publicKey: key, platform, model: text(body, "model", 200), osVersion: text(body, "osVersion", 200), appVersion: text(body, "appVersion", 200) }),
    );
    await announce([{ scope: "ops", kind: "phones" }]);
    return json(201, made, scope);
  } catch (err) {
    return mapPhoneError(err, scope);
  }
};
