// Resolves the authenticated, active driver from the token subject. Absent and non-active records
// get the same refusal: why someone is not working is between them and their employer.

import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent, RequestScope } from "@effy/edge-shared";
import { claim, preamble, problem, ProblemType, refused, subject, unavailable } from "@effy/edge-shared";

import { requireDriver } from "./service";
import { DriverAccessError, type DriverRecord } from "./types";

export interface GuardOk {
  ok: true;
  driver: DriverRecord;
  scope: RequestScope;
}
export interface GuardErr {
  ok: false;
  response: APIGatewayProxyStructuredResultV2;
}

/** When this sign-in began, in seconds; null when the token does not say. Kept across refreshes. */
export function authTimeOf(event: AuthedEvent): number | null {
  const n = Number(claim(event, "auth_time"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function authenticate(event: AuthedEvent, context: Context): Promise<GuardOk | GuardErr> {
  const scope = preamble(event, context);
  const sub = subject(event);
  if (!sub) {
    return {
      ok: false,
      response: problem(
        401,
        ProblemType.Unauthenticated,
        "Authentication required",
        "a valid access token for this audience is required",
        scope,
      ),
    };
  }

  try {
    const driver = await requireDriver(sub, authTimeOf(event));
    return { ok: true, driver, scope };
  } catch (err) {
    if (err instanceof DriverAccessError && err.kind === "signed_out") {
      // 401, not 403: the person may sign in again; this token may not be used again (124).
      return { ok: false, response: refused(scope, 401, "signed_out", "this sign-in was ended; sign in again") };
    }
    if (err instanceof DriverAccessError) {
      return {
        ok: false,
        response: problem(
          403,
          ProblemType.Forbidden,
          "Not an active driver",
          "this account is not an active Effy driver",
          scope,
        ),
      };
    }
    scope.log.error({ err, sub }, "driver guard: record lookup failed");
    return { ok: false, response: unavailable(scope) };
  }
}

type Handler = (event: AuthedEvent, context: Context) => Promise<APIGatewayProxyStructuredResultV2>;

/**
 * Puts the driver check in front of a handler that knows only the token's subject (the inbox, push registration, the
 * live channel - shared with other audiences). Without it a suspended driver, or a phone back-office removed, would
 * keep reading there for as long as the token lives.
 */
export function gated(handler: Handler): Handler {
  return async (event, context) => {
    const guard = await authenticate(event, context);
    return guard.ok ? handler(event, context) : guard.response;
  };
}
