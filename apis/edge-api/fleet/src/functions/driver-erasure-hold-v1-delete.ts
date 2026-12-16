// 131: an administrator releases the hold on a departed driver's data; it is then erased on the next night's run.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { releaseHold } from "../retention/service";
import { denied, guard, mapFleetError } from "../shared/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "admin");
  if (denied(g)) return g.deny;
  try {
    return json(200, await releaseHold(event.pathParameters?.driverId ?? "", g.sub, scope), scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
