// Pilot fix 29: when a shop is selling, as Effy sees and sets it. GET - any active staff; PUT - admin/manager, and Effy
// may lift what the shop set. Every change is in the audit log.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, parseJsonBody, pooled, preamble, problem, ProblemType, readOpening, refused, replaceOpening, ShopOpeningError, withTransaction } from "@effy/edge-shared";

import { guard } from "../shops/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const get = event.requestContext.http.method === "GET";
  const g = await guard(event, scope, get ? "read" : "mutate");
  if ("deny" in g) return g.deny;
  const shopId = event.pathParameters?.shopId ?? "";
  if (!UUID.test(shopId)) return refused(scope, 404, "not_found", "no such warehouse", { code: "not_found" });
  try {
    if (get) return json(200, await readOpening(pooled, shopId), scope);
    const parsed = parseJsonBody<Record<string, unknown>>(event.body);
    if (!parsed.value) return problem(400, ProblemType.ValidationFailed, "Validation failed", "a JSON body is required", scope, parsed.errors);
    const saved = await withTransaction(async (tx) => {
      const after = await replaceOpening(tx, shopId, parsed.value, { kind: "effy", sub: g.sub });
      await tx.query(
        `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail) VALUES ($1, 'shop.opening_changed', 'shop', $2, $3::jsonb)`,
        [g.sub, shopId, JSON.stringify({ pause: after.pause, closedDays: after.closedDays.map((d) => d.day) })],
      );
      return after;
    });
    return json(200, saved, scope);
  } catch (err) {
    if (err instanceof ShopOpeningError) {
      return err.code === "validation_failed"
        ? problem(400, ProblemType.ValidationFailed, "Validation failed", err.message, scope, err.fields)
        : refused(scope, err.code === "not_found" ? 404 : 409, err.code, err.message, { code: err.code });
    }
    scope.log.error({ err, shopId }, "admin: shop opening failed");
    return problem(503, ProblemType.Unavailable, "Unavailable", "try again", scope);
  }
};
