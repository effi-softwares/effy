// 134 (B-05): the warehouse's day - a live preview until the cut-off, then fixed at it. Managers and staff alike.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble, problem, ProblemType } from "@effy/edge-shared";

import { BatchDateError, readBatch } from "../batch/service";
import { gate, mapTodayError } from "../today/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;

  try {
    return json(200, await readBatch(g.actor.shopId, event.queryStringParameters?.date), scope);
  } catch (err) {
    if (err instanceof BatchDateError) {
      return problem(422, ProblemType.ValidationFailed, "Day out of range", err.message, scope, [{ field: "date", message: err.message }]);
    }
    return mapTodayError(err, scope);
  }
};
