import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { internal, json, listProblem, parseListQuery } from "@effy/edge-shared";

import { DISPUTE_LIST_SPEC } from "../disputes/list";
import { listDisputes } from "../disputes/service";
import { requireWriter } from "../lib/guard";

/** 130: back-office › Orders › Disputes (103). Administrators and managers. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireWriter(event, context);
  if (!guard.ok) return guard.response;
  try {
    return json(200, await listDisputes(parseListQuery(event.queryStringParameters, DISPUTE_LIST_SPEC)), guard.scope);
  } catch (err) {
    const listed = listProblem(err, guard.scope);
    if (listed) return listed;
    guard.scope.log.error({ err }, "orders: dispute list failed");
    return internal(guard.scope);
  }
};
