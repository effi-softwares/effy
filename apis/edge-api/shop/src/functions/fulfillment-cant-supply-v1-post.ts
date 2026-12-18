// 134 (B-08): the warehouse cannot supply this package, so the WHOLE order is cancelled and refunded in full at once,
// with no back-office step. Managers and staff alike (operator rule). Money moves only through the one cancellation in
// @effy/edge-shared/payments; this handler checks the body, finds the order and maps the outcome.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, parseJsonBody, preamble, problem, ProblemType, query } from "@effy/edge-shared";
import {
  AlreadyCancelledError,
  createRefundRepository,
  createRefundService,
  NotCancellableError,
  ProviderRefusedError,
  RefundOrderNotFoundError,
  stripeGateway,
} from "@effy/edge-shared/payments";
import { CANT_SUPPLY_NOTE_MAX, isCantSupplyReason, WAREHOUSE_WORDS, type CantSupplyResultDTO } from "@effy/shared-types";

import { gate, mapFulfillmentError, problemType } from "../fulfillments/handler-support";
import { FulfillmentError } from "../fulfillments/types";

// The platform's one refund implementation, built once per container.
const refunds = createRefundService({ repo: createRefundRepository(), gateway: stripeGateway });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await gate(event, scope);
  if ("deny" in g) return g.deny;

  const id = event.pathParameters?.id ?? "";
  const parsed = parseJsonBody<Record<string, unknown>>(event.body);
  if (!parsed.value) {
    return problem(400, ProblemType.ValidationFailed, "Validation failed", "a JSON body is required", scope, parsed.errors);
  }
  const { reason } = parsed.value;
  const note = typeof parsed.value.note === "string" && parsed.value.note.trim() !== "" ? parsed.value.note.trim() : null;
  if (!isCantSupplyReason(reason)) {
    return problem(422, problemType("reason_invalid"), "Choose a reason", "choose why the order can't be supplied", scope, [
      { field: "reason", message: "supplier_out, damaged, discontinued or other" },
    ]);
  }
  if ((reason === "other" && note === null) || (note !== null && note.length > CANT_SUPPLY_NOTE_MAX)) {
    return problem(422, problemType("note_required"), "Say what happened", `a note of 1 to ${CANT_SUPPLY_NOTE_MAX} characters is needed with Other`, scope, [
      { field: "note", message: `1 to ${CANT_SUPPLY_NOTE_MAX} characters` },
    ]);
  }

  try {
    if (!UUID.test(id)) throw new FulfillmentError("not_found", "package not found");
    const owned = (
      await query<{ order_id: string }>(
        `SELECT order_id::text AS order_id FROM public.shop_fulfillment WHERE id = $1 AND shop_id = $2`,
        [id, g.actor.shopId],
      )
    ).rows[0];
    if (!owned) throw new FulfillmentError("not_found", "package not found");

    try {
      const result = await refunds.cancel({
        orderId: owned.order_id,
        customerId: null,
        actorKind: "shop",
        actorSub: g.actor.sub,
        cantSupply: { fulfillmentId: id, shopId: g.actor.shopId, staffId: g.actor.staffId, reason, note },
      });
      const body: CantSupplyResultDTO = { orderCancelled: true, refund: { status: result.status, amount: result.amount ?? null } };
      return json(200, body, scope);
    } catch (err) {
      // The order is cancelled; the refund itself failed at the provider and is a problem for Effy (seen in back-office).
      if (err instanceof ProviderRefusedError) {
        const body: CantSupplyResultDTO = { orderCancelled: true, refund: { status: "refused", amount: null } };
        return json(200, body, scope);
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof AlreadyCancelledError) {
      return problem(409, problemType("already_cancelled"), "Already cancelled", WAREHOUSE_WORDS.alreadyCancelled, scope);
    }
    if (err instanceof NotCancellableError) {
      return problem(409, problemType("already_left"), "Part of the order has left", WAREHOUSE_WORDS.alreadyLeft, scope);
    }
    if (err instanceof RefundOrderNotFoundError) return mapFulfillmentError(new FulfillmentError("not_found", "package not found"), scope);
    return mapFulfillmentError(err, scope);
  }
};
