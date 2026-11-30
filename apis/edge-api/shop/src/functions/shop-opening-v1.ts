// Pilot fix 29: when this shop is selling. GET - any of its staff; PUT - a shop manager. The writer is
// `@effy/edge-shared` replaceOpening; a pause or day Effy set cannot be lifted here.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, parseJsonBody, pooled, preamble, problem, ProblemType, readOpening, refused, replaceOpening, ShopOpeningError, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";

import { gate, mapOrderError } from "../orders/handler-support";
import { requireManager } from "../team/service";

const db = pooled;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;
  try {
    if (event.requestContext.http.method === "GET") return json(200, await readOpening(db, g.actor.shopId), scope);

    await requireManager(g.actor.shopId, g.actor.sub);
    const parsed = parseJsonBody<Record<string, unknown>>(event.body);
    if (!parsed.value) return problem(400, ProblemType.ValidationFailed, "Validation failed", "a JSON body is required", scope, parsed.errors);
    const saved = await withTransaction((tx) => replaceOpening(tx, g.actor.shopId, parsed.value, { kind: "shop", sub: g.actor.sub }));
    // Its console and back-office re-read; the storefront reads availability live.
    await announce([{ scope: "shop", shopId: g.actor.shopId, kind: "orders" }, { scope: "ops", kind: "orders" }]);
    return json(200, saved, scope);
  } catch (err) {
    if (err instanceof ShopOpeningError) {
      return err.code === "validation_failed"
        ? problem(400, ProblemType.ValidationFailed, "Validation failed", err.message, scope, err.fields)
        : refused(scope, err.code === "not_found" ? 404 : 409, err.code, err.message, { code: err.code });
    }
    return mapOrderError(err, scope);
  }
};
