// 131: an administrator keeps a departed driver's data for now, with a reason.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { placeHold } from "../retention/service";
import { denied, guard, mapFleetError, parseBody } from "../shared/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "admin");
  if (denied(g)) return g.deny;
  try {
    const body = parseBody<{ reason?: string }>(event.body);
    return json(200, await placeHold(event.pathParameters?.driverId ?? "", body.reason ?? "", g.sub, scope), scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
