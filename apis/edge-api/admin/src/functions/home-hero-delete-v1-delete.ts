import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { noContent, preamble } from "@effy/edge-shared";

import { deleteSlide } from "../home-hero/service";
import { guard, mapPromoError } from "../promotions/handler-support";

/** 126 Home hero: deletes a slide and its picture's files. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if ("deny" in g) return g.deny;
  const id = event.pathParameters?.id ?? "";
  try {
    await deleteSlide(id, Number(event.queryStringParameters?.version), g.sub);
    return noContent(scope);
  } catch (err) {
    return mapPromoError(err, scope);
  }
};
