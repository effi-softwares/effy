import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { preamble } from "@effy/edge-shared";

import { guard, mapDeliveryError } from "../delivery/handler-support";
import { removeClosedDate } from "../delivery/service";

/** 133: reopen a closed day. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if ("deny" in g) return g.deny;
  try {
    await removeClosedDate(event.pathParameters?.day ?? "", g.sub);
    return { statusCode: 204, body: "" };
  } catch (err) {
    return mapDeliveryError(err, scope);
  }
};
