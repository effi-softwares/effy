// 135: POST /fleet/v1/runs/{runId}/replan - re-plan a run's routes not yet started, or Plan now. Admin/manager. Audited.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, preamble, problem, type AuthedEvent } from "@effy/edge-shared";

import { dispatchProblem } from "../runs/handler-support";
import { replan } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if (denied(g)) return g.deny;
  const runId = event.pathParameters?.runId ?? "";
  if (!UUID.test(runId)) return problem(404, "not_found", "Not found", "no such run", scope);
  try {
    return json(200, await replan(runId, g.sub), scope);
  } catch (err) {
    return dispatchProblem(err, scope) ?? mapFleetError(err, scope);
  }
};
