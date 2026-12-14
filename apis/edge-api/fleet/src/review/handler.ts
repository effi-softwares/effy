import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { forbidden, hasStaffRole, listProblem, preamble, refused, type AuthedEvent, type RequestScope } from "@effy/edge-shared";
import { ReviewRefusal, type ReviewRefusalReason } from "@effy/edge-shared/review";

import { denied, guard, mapFleetError } from "../shared/handler-support";

const STATUS: Record<ReviewRefusalReason, number> = {
  end_too_far: 422,
  end_in_past: 422,
  end_invalid: 422,
  unknown_slot: 404,
  unknown_set: 404,
  no_account: 404,
  already_marked: 409,
  not_marked: 409,
};

type Run = (event: AuthedEvent, scope: RequestScope, sub: string) => Promise<APIGatewayProxyStructuredResultV2>;

/**
 * Settings › Review access (129): `read` for every active back-office person; `admin` for an Administrator only (from the
 * staff record, 119) - review access weakens driver sign-in, so a Manager may look and not change it.
 */
export function reviewHandler(level: "read" | "admin", run: Run) {
  return async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
    const scope = preamble(event, context);
    const g = await guard(event, scope, "read");
    if (denied(g)) return g.deny;
    if (level === "admin" && !(await hasStaffRole(g.sub, ["admin"]))) return forbidden(scope);
    try {
      return await run(event, scope, g.sub);
    } catch (err) {
      if (err instanceof ReviewRefusal) return refused(scope, STATUS[err.reason], err.reason, err.message);
      return listProblem(err, scope) ?? mapFleetError(err, scope);
    }
  };
}

/** The slot in the path, as given; the writer refuses an unknown one. */
export function slotOf(event: AuthedEvent): string {
  return event.pathParameters?.["slot"] ?? "";
}

/** The review set in the path (amendment B), as given; the writer refuses an unknown one. */
export function setParamOf(event: AuthedEvent): string {
  return event.pathParameters?.["set"] ?? "";
}
