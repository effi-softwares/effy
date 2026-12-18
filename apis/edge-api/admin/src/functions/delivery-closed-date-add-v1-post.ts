import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { guard, mapDeliveryError } from "../delivery/handler-support";
import { addClosedDate } from "../delivery/service";

/** 133: close a day for Effy delivery. Answers with the paid orders already on it (they keep their day). */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if ("deny" in g) return g.deny;
  try {
    return json(201, await addClosedDate(JSON.parse(event.body ?? "{}"), g.sub), scope);
  } catch (err) {
    return mapDeliveryError(err, scope);
  }
};
