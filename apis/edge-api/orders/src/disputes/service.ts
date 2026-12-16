// 130: back-office's card disputes - the list, one dispute, and the held refunds staff settle after a loss.
import { offsetListPage, withTransaction } from "@effy/edge-shared";
import { announce, announceOrder } from "@effy/edge-shared/live";
import {
  cancelHeldRefund, createRefundRepository, createRefundService, releaseHeldRefund, stripeGateway,
} from "@effy/edge-shared/payments";
import {
  isEndedDispute, type DisputeDetail, type DisputeListDTO, type DisputeListRow, type HeldRefundAction, type OrderDisputeSummary,
} from "@effy/shared-types";

import type { DisputeListRequest } from "./list";
import * as repo from "./repository";

export class DisputeNotFoundError extends Error {}
export class DisputeOpenError extends Error {}
export class HeldRefundChangedError extends Error {}

/** The dispute in the provider's dashboard, where evidence is sent. */
export function providerUrl(providerDisputeId: string, livemode: boolean): string {
  return `https://dashboard.stripe.com/${livemode ? "" : "test/"}disputes/${encodeURIComponent(providerDisputeId)}`;
}

function toRow(r: repo.DisputeRow): DisputeListRow {
  return {
    id: r.id,
    orderId: r.order_id,
    orderNumber: r.order_number,
    customerName: r.customer_name,
    amount: r.amount,
    currency: r.currency,
    reason: r.reason,
    status: r.status,
    dueBy: r.evidence_due_by ? r.evidence_due_by.toISOString() : null,
    evidenceSubmitted: r.evidence_submitted,
    openedAt: r.opened_at.toISOString(),
    endedAt: r.ended_at ? r.ended_at.toISOString() : null,
  };
}

export async function listDisputes(req: DisputeListRequest): Promise<DisputeListDTO> {
  const r = await repo.list(req);
  return offsetListPage(r.rows.map(toRow), req, r);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getDispute(id: string): Promise<DisputeDetail> {
  if (!UUID.test(id)) throw new DisputeNotFoundError();
  const d = await repo.dispute(id);
  if (!d) throw new DisputeNotFoundError();
  const [history, movements, held, customer] = await Promise.all([
    repo.history(id),
    repo.movements(id),
    d.order_id ? repo.heldRefunds(d.order_id) : Promise.resolve([]),
    d.customer_id ? repo.customerHistory(d.customer_id) : Promise.resolve(null),
  ]);
  return {
    ...toRow(d),
    providerUrl: providerUrl(d.provider_dispute_id, d.livemode),
    history: history.map((h) => ({ at: h.occurred_at.toISOString(), from: h.from_status, to: h.to_status, evidenceSubmitted: h.evidence_submitted })),
    movements: movements.map((m) => ({ at: m.occurred_at.toISOString(), direction: m.direction, amount: m.amount, fee: m.fee, currency: m.currency })),
    heldRefunds: held.map((h) => ({ refundId: h.id, amount: h.amount, createdAt: h.created_at.toISOString(), reason: h.reason })),
    customer: customer ? { paidOrders: customer.paid_orders, disputes: customer.disputes } : null,
  };
}

export async function disputesForOrder(orderId: string): Promise<OrderDisputeSummary[]> {
  return (await repo.forOrder(orderId)).map((d) => ({
    id: d.id, status: d.status, dueBy: d.evidence_due_by ? d.evidence_due_by.toISOString() : null, amount: d.amount,
  }));
}

/** Made on first use: the order page imports this module, and needs no payment provider. */
let refunds: ReturnType<typeof createRefundService> | undefined;
const refundService = () => (refunds ??= createRefundService({ repo: createRefundRepository(), gateway: stripeGateway }));

/**
 * After a lost dispute, staff send or call off each refund a shop made while it was open (130 FR-016). Refused while
 * the dispute is open, and when the amount differs from what the person saw.
 */
export async function settleHeldRefund(
  disputeId: string, refundId: string, action: HeldRefundAction, expectedAmount: string, actorSub: string,
): Promise<{ status: string }> {
  const d = await getDispute(disputeId);
  if (!isEndedDispute(d.status)) throw new DisputeOpenError();
  const held = d.heldRefunds.find((h) => h.refundId === refundId);
  if (!held || !d.orderId) throw new DisputeNotFoundError();
  if (held.amount !== expectedAmount) throw new HeldRefundChangedError();

  let status: string;
  const moved = await withTransaction(async (tx) => {
    const ok = action === "cancel" ? await cancelHeldRefund(tx, refundId) : await releaseHeldRefund(tx, refundId);
    if (ok) {
      await tx.query(
        `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail) VALUES ($1, $2, 'order', $3, $4::jsonb)`,
        [actorSub, action === "cancel" ? "dispute.held_refund_cancelled" : "dispute.held_refund_sent", d.orderId,
         JSON.stringify({ disputeId, refundId, amount: held.amount })],
      );
    }
    return ok;
  });
  if (!moved) throw new HeldRefundChangedError();
  if (action === "cancel") status = "refused";
  else status = (await refundService().submitRecorded(refundId, { tell: true })).status;
  await announceOrder(d.orderId);
  await announce([{ scope: "ops", kind: "disputes" }]);
  return { status };
}
