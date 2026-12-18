// 134 (B-12): bags coming back to this warehouse, and those returned recently. Managers and staff alike.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { gate, mapFulfillmentError } from "../fulfillments/handler-support";
import { list } from "../returns/service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;
  try {
    return json(200, await list(g.actor.shopId), scope);
  } catch (err) {
    return mapFulfillmentError(err, scope);
  }
};
