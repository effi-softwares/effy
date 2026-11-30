import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { listProblem, preamble, refused, type AuthedEvent, type RequestScope } from "@effy/edge-shared";
import { PhoneRefusalError } from "@effy/edge-shared/phones";

import { FleetError } from "../shared/errors";
import { denied, guard, mapFleetError, type GuardLevel } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path id, or "not found": a malformed id and an unknown one answer alike. */
export function pathId(event: AuthedEvent, key: string): string {
  const v = event.pathParameters?.[key] ?? "";
  if (!UUID.test(v)) throw new FleetError("not_found", "not found");
  return v;
}

/** The version the screen was read with, when it sends one. */
export function revisionOf(body: Record<string, unknown>): number | undefined {
  return typeof body.revision === "number" && Number.isInteger(body.revision) ? body.revision : undefined;
}

export const noContent = (scope: RequestScope): APIGatewayProxyStructuredResultV2 => ({ statusCode: 204, headers: { "x-request-id": scope.requestId } });

const STATUS: Partial<Record<PhoneRefusalError["reason"], number>> = { phone_not_found: 404, driver_not_found: 404, name_invalid: 400, reason_invalid: 400 };

type Run = (event: AuthedEvent, scope: RequestScope, sub: string) => Promise<APIGatewayProxyStructuredResultV2>;

/** Role first (`read`: any active staff; `mutate`: Administrator or Manager), then the work, then one error mapping. */
export function phonesHandler(level: GuardLevel, run: Run) {
  return async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
    const scope = preamble(event, context);
    const g = await guard(event, scope, level);
    if (denied(g)) return g.deny;
    try {
      return await run(event, scope, g.sub);
    } catch (err) {
      if (err instanceof PhoneRefusalError) return refused(scope, STATUS[err.reason] ?? 409, err.reason, "this could not be done");
      return listProblem(err, scope) ?? mapFleetError(err, scope);
    }
  };
}
