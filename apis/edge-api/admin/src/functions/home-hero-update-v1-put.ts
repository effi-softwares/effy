import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { updateSlide } from "../home-hero/service";
import { guard, mapPromoError } from "../promotions/handler-support";

/** 126 Home hero: a slide's words, colour, destination and schedule, from the version edited. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if ("deny" in g) return g.deny;
  const id = event.pathParameters?.id ?? "";
  const body = () => JSON.parse(event.body ?? "{}") as Record<string, unknown>;
  try {
    return json(200, await updateSlide(id, body(), g.sub), scope);
  } catch (err) {
    return mapPromoError(err, scope);
  }
};
