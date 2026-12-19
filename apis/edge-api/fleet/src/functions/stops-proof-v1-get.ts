// 135: GET /fleet/v1/stops/{stopId}/proof - a signed link to a drop's proof (five minutes); audited. Any active staff.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, preamble, problem, type AuthedEvent } from "@effy/edge-shared";

import { proof } from "../runs/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "read");
  if (denied(g)) return g.deny;
  const stopId = event.pathParameters?.stopId ?? "";
  try {
    const p = UUID.test(stopId) ? await proof(stopId, g.sub) : null;
    if (!p) return problem(404, "not_found", "Not found", "no proof for that stop", scope);
    return json(200, p, scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
