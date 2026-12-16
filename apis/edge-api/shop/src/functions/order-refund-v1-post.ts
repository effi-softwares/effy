import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import {
  emitMetric, forbidden, json, preamble, problem, ProblemType, subject, unavailable, validationFailed,
} from "@effy/edge-shared";
import {
  createRefundRepository, createRefundService, LinesNotYoursError, MONEY_METRIC_NAMESPACE, optionalText, parseRefundLines, refundProblem, REFUND_HELD,
  REFUND_SUBMITTED, stripeGateway, withoutPaymentSplit,
} from "@effy/edge-shared/payments";

import { shopMayRefundOrder } from "../staff/service";

// The platform's one refund implementation, with a differently authorized way in. Built once per container.
const refunds = createRefundService({ repo: createRefundRepository(), gateway: stripeGateway });

const denied = (reason: string) => emitMetric(MONEY_METRIC_NAMESPACE, "ShopRefundDenied", 1, { reason });

/**
 * A shop manager refunds their own portion. Authorization runs before line scoping, so a non-manager
 * learns nothing about which lines exist. The 403 is uniform; the reason is a metric only Effy reads.
 */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const sub = subject(event);
  if (!sub) {
    return problem(401, ProblemType.Unauthenticated, "Authentication required", "a valid access token for this audience is required", scope);
  }
  const orderId = event.pathParameters?.orderId ?? "";

  let shopId: string | null;
  try {
    shopId = await shopMayRefundOrder(sub, orderId);
  } catch (err) {
    scope.log.error({ err: err instanceof Error ? err.message : String(err), sub }, "shop refund: authorization check failed");
    return unavailable(scope);
  }
  if (!shopId) {
    denied("not_permitted");
    return forbidden(scope);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.body ?? "");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return validationFailed(scope, "a valid refund request is required");
  }
  const reason = optionalText(body.reason);
  const note = optionalText(body.note);
  const lines = parseRefundLines(body.lines);
  if (reason === null || note === null || lines === null || (body.restock != null && typeof body.restock !== "boolean")) {
    return validationFailed(scope, "a valid refund request is required");
  }
  if (lines.length === 0) return validationFailed(scope, "select at least one item to refund");

  try {
    // The whole request is refused if any line is another shop's.
    await refunds.repo.assertLinesBelongToShop(orderId, shopId, lines);
    // Returned without the refund split: a shop must not learn an order used points.
    return json(200, withoutPaymentSplit(await refunds.issue({
      orderId, lines, reason, note, amount: "",
      // Always `item`: a shop may not spend Effy's money on goodwill.
      kind: "item",
      actorSub: sub,
      actorKind: "shop",
      // Stock goes back only when the shop says the goods are fit to sell.
      skipStockReturn: body.restock !== true,
      // 130: on a disputed payment the refund waits for the bank - and the shop is never told there is a dispute.
      onDispute: "hold",
    }).then(shopView)), scope);
  } catch (err) {
    if (err instanceof LinesNotYoursError) {
      denied("not_your_lines");
      return validationFailed(scope, "those items are not part of your shop's portion of this order");
    }
    return refundProblem(scope, err, "shop issue");
  }
};

/** A held refund reads to the shop exactly as a submitted one (130 FR-020). */
export function shopView<T extends { status: string }>(result: T): T {
  return result.status === REFUND_HELD ? { ...result, status: REFUND_SUBMITTED } : result;
}
