// Pack sheets (134 B-07): a day's batch (`date`) or one package (`fulfillmentId`), paged by `after`. Paper for the
// shelves: no money and no payment state.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { emitMetric, json, metricNamespace, preamble, problem, ProblemType } from "@effy/edge-shared";

import { BatchDateError, batchDay } from "../batch/service";
import { readPackSheets } from "../pick-lists/repository";
import { gate, mapTodayError } from "../today/handler-support";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (
  event: AuthedEvent,
  context: Context,
): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;

  const q = event.queryStringParameters ?? {};
  try {
    const one = q.fulfillmentId;
    if (one !== undefined && !UUID.test(one)) {
      return problem(400, ProblemType.ValidationFailed, "Validation failed", "fulfillmentId must be a package id", scope);
    }
    const which = one ? { fulfillmentId: one } : { date: (await batchDay(q.date, new Date())).date };
    const { lists, next } = await readPackSheets(g.actor.shopId, which, q.after ?? null);
    if (!q.after) emitMetric(metricNamespace(), "PackSheetsPrinted", 1, { scope: one ? "one" : "batch" });
    return json(
      200,
      {
        lists: lists.map((l) => ({
          fulfillmentId: l.fulfillmentId,
          orderNumber: l.orderNumber,
          customerName: l.customerName,
          paidAt: l.paidAt.toISOString(),
          deliveredBy: l.deliveredBy,
          lines: l.lines,
        })),
        next,
      },
      scope,
    );
  } catch (err) {
    if (err instanceof BatchDateError) {
      return problem(422, ProblemType.ValidationFailed, "Day out of range", err.message, scope, [{ field: "date", message: err.message }]);
    }
    return mapTodayError(err, scope);
  }
};
