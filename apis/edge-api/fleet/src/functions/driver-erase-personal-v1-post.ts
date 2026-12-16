// 131: an administrator erases a departed driver's personal details now (a request, or no reason to wait).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { eraseNow } from "../retention/service";
import { denied, guard, mapFleetError, parseBody } from "../shared/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "admin");
  if (denied(g)) return g.deny;
  try {
    const body = parseBody<{ confirm?: string }>(event.body);
    return json(200, await eraseNow(event.pathParameters?.driverId ?? "", body.confirm ?? "", g.sub, scope), scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
