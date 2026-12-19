// 135: GET /fleet/v1/exceptions?list=not_delivered|retrying|could_not_deliver - the derived exception lists (103 list).
// Any active staff.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, listProblem, offsetListPage, parseListQuery, preamble, type AuthedEvent } from "@effy/edge-shared";
import { melbourneDate } from "@effy/shared-types";

import { EXCEPTION_LIST_SPEC } from "../exceptions/list";
import { listExceptions } from "../exceptions/repository";
import { effyTime } from "../runs/planner";
import { denied, guard, mapFleetError } from "../shared/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "read");
  if (denied(g)) return g.deny;
  try {
    const req = parseListQuery(event.queryStringParameters, EXCEPTION_LIST_SPEC);
    const now = new Date();
    const page = await listExceptions(req, melbourneDate(now), effyTime(now));
    return json(200, offsetListPage(page.items, req, page), scope);
  } catch (err) {
    return listProblem(err, scope) ?? mapFleetError(err, scope);
  }
};
