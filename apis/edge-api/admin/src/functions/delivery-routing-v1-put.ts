// 135: PUT /admin/v1/delivery/routing - Settings › Routing.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { guard, mapDeliveryError } from "../delivery/handler-support";
import { putRouting } from "../delivery/routing.service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if ("deny" in g) return g.deny;
  try {
    return json(200, await putRouting(JSON.parse(event.body ?? "{}"), g.sub), scope);
  } catch (err) {
    return mapDeliveryError(err, scope);
  }
};
