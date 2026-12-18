// 134 (B-09): courier parcels to send by hand, and those sent recently. Managers and staff alike.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { readCourier } from "../courier/service";
import { gate, mapFulfillmentError } from "../fulfillments/handler-support";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;
  try {
    return json(200, await readCourier(g.actor.shopId), scope);
  } catch (err) {
    return mapFulfillmentError(err, scope);
  }
};
