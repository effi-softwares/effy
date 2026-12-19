// Dispatch's refusals, in the problem shape (135): `code` is the type; a van limit names its field.
import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { problem, type RequestScope } from "@effy/edge-shared";
import { DispatchRefusal } from "@effy/edge-shared/routing";

const TITLES: Record<DispatchRefusal["code"], string> = {
  not_found: "Not found",
  not_a_drop: "That stop isn't a drop",
  route_started: "That route has started",
  different_run: "Those routes are in different runs",
  move_breaks_van: "That van can't take it",
  run_not_today: "That run isn't today's",
  run_scheduled: "That run's time hasn't come",
  quarters_not_set: "Drivers' quarters are not set",
  route_settled: "That route is already over",
};

export function dispatchProblem(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 | null {
  if (!(err instanceof DispatchRefusal)) return null;
  return problem(err.status, err.code, TITLES[err.code], TITLES[err.code], scope, err.fields.length > 0 ? err.fields : undefined);
}
