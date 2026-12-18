// 134 (B-06): what the day's batch needs, summed by size, and what to buy from a supplier. Managers and staff alike.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble, problem, ProblemType } from "@effy/edge-shared";

import { BatchDateError, readBuyList } from "../batch/service";
import { gate, mapTodayError } from "../today/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;

  const q = event.queryStringParameters ?? {};
  try {
    return json(200, await readBuyList(g.actor.shopId, q.date, q.toBuyOnly === "true"), scope);
  } catch (err) {
    if (err instanceof BatchDateError) {
      return problem(422, ProblemType.ValidationFailed, "Day out of range", err.message, scope, [{ field: "date", message: err.message }]);
    }
    return mapTodayError(err, scope);
  }
};
