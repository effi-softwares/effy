// The stop routes share one shape (135): the driver check, a JSON body with a changeId, the step, its refusals.
import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { json, parseJsonBody, problem, type AuthedEvent } from "@effy/edge-shared";

import type { GuardOk } from "../driver/guard";
import { step, stepProblem, type StepName } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One stop step for an authenticated driver (each route's handler runs the driver check first). */
export function runStop(name: StepName, guard: GuardOk, event: AuthedEvent) {
  return (async (): Promise<APIGatewayProxyStructuredResultV2> => {
    const stopId = event.pathParameters?.stopId ?? "";
    if (!UUID.test(stopId)) return problem(404, "not_found", "That stop isn't on your route", "no such stop", guard.scope);
    const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
    if (name !== "arrive" && (typeof body.changeId !== "string" || !UUID.test(body.changeId))) {
      return problem(400, "invalid_request", "Missing changeId", "A changeId (UUID) is required.", guard.scope);
    }
    try {
      const route = await step(guard.driver, name, stopId, body);
      if (name === "arrive") return { statusCode: 204, headers: { "x-request-id": guard.scope.requestId } };
      return json(200, route, guard.scope);
    } catch (err) {
      const refused = stepProblem(err, guard.scope);
      if (refused) return refused;
      throw err;
    }
  })();
}
