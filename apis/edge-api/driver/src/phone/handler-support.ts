// The phone-signed half of the driver service (124): no token, the phone's signature is the credential.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { preamble, refused, unavailable, type RequestScope } from "@effy/edge-shared";
import { pooled } from "@effy/edge-shared";
import { PhoneRefusalError, PhoneRequestError, verifyPhoneRequest, type VerifiedPhone } from "@effy/edge-shared/phones";

type SignedHandler = (event: APIGatewayProxyEventV2, phone: VerifiedPhone, scope: RequestScope) => Promise<APIGatewayProxyStructuredResultV2>;

/** ⚠ Never 401 or 403: the app takes either to mean the driver's SIGN-IN is over, and only the guard may say that. */
export function phoneRefused(scope: RequestScope, err: PhoneRequestError): APIGatewayProxyStructuredResultV2 {
  return err.kind === "removed"
    ? refused(scope, 410, "phone_removed", "this phone is no longer set up as an Effy phone")
    : refused(scope, 412, "phone_unrecognised", "this phone was not recognised");
}

/** Verified before anything else, outside any transaction: the nonce stays spent even if the work rolls back. */
export function phoneSigned(handler: SignedHandler) {
  return async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
    const scope = preamble(event, context);
    let phone: VerifiedPhone;
    try {
      phone = await verifyPhoneRequest(pooled, event);
    } catch (err) {
      if (err instanceof PhoneRequestError) return phoneRefused(scope, err);
      scope.log.error({ err: name(err) }, "phone: request not verified");
      return unavailable(scope);
    }
    try {
      return await handler(event, phone, scope);
    } catch (err) {
      return mapPhoneError(err, scope);
    }
  };
}

/** Error names only: a database error's text can carry a row's values. */
function name(err: unknown): string {
  return err instanceof Error ? err.name : "UnknownError";
}

export function mapPhoneError(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 {
  if (err instanceof PhoneRefusalError) {
    const status = err.reason === "code_invalid" ? 400 : err.reason === "session_not_found" ? 404 : 409;
    return refused(scope, status, err.reason, "this could not be done");
  }
  scope.log.error({ err: name(err) }, "phone: request failed");
  return unavailable(scope);
}

/** A string field, or undefined. */
export function text(body: Record<string, unknown>, key: string, max = 4096): string | undefined {
  const v = body[key];
  return typeof v === "string" && v.length <= max ? v : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string | undefined): v is string => v !== undefined && UUID.test(v);
