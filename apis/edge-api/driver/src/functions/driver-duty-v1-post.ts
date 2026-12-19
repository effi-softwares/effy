import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";


import { announce } from "@effy/edge-shared/live";
import type { AuthedEvent } from "@effy/edge-shared";
import { json, problem, ProblemType, RouteUnfinishedError, unavailable } from "@effy/edge-shared";
import type { DutyRequest } from "@effy/shared-types";

import { authenticate } from "../driver/guard";
import { setDuty } from "../driver/service";

export const handler = async (
  event: AuthedEvent,
  context: Context,
): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;

  let body: DutyRequest;
  try {
    body = JSON.parse(event.body ?? "{}") as DutyRequest;
  } catch {
    return problem(400, ProblemType.ValidationFailed, "Invalid request", "body must be JSON", guard.scope);
  }
  if (typeof body.onDuty !== "boolean") {
    return problem(400, ProblemType.ValidationFailed, "Invalid request", "onDuty (boolean) is required", guard.scope);
  }

  try {
    const result = await setDuty(guard.driver, body.onDuty, body.expectedEndAt);
    await announce([{ scope: "ops", kind: "dispatch" }, { scope: "driver", driverId: guard.driver.id, kind: "work" }]);
    return json(200, result, guard.scope);
  } catch (err) {
    // 135 FR-030: never off duty with bags on board - never 401/403 (the app ends a sign-in on those).
    if (err instanceof RouteUnfinishedError) {
      guard.scope.log.info({ driverId: guard.driver.id }, "driver.off_duty_refused_route_unfinished");
      return problem(409, "route_unfinished", "Finish your route first", err.message, guard.scope);
    }
    guard.scope.log.error({ err, driverId: guard.driver.id }, "duty: transition failed");
    return unavailable(guard.scope);
  }
};
