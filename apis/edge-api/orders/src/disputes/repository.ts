// 130: back-office's reads of card disputes. Raw SQL; rows are mapped to the wire in `service.ts`. Writes go through
// `@effy/edge-shared/payments` only (`disputes.guard.test.ts`).
import { likePattern, limitOffsetClause, orderBy, query, runOffsetPage } from "@effy/edge-shared";
import type { DisputeStatus } from "@effy/shared-types";

import { DISPUTE_FILTER_SQL, DISPUTE_LIST, type DisputeListRequest } from "./list";

export interface DisputeRow {
  id: string;
  provider_dispute_id: string;
  order_id: string | null;
  order_number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  amount: string;
  currency: string;
  reason: string;
  status: DisputeStatus;
  evidence_due_by: Date | null;
  evidence_submitted: boolean;
  livemode: boolean;
  opened_at: Date;
  ended_at: Date | null;
}

const ORDER_NUMBER = /^EFY-[0-9A-Z]{4,}$/i;

// 113: an erased customer reads "Deleted customer" (their name is gone from the row itself).
const NAME = `NULLIF(btrim(concat_ws(' ', c.given_name, c.family_name)), '')`;

const SELECT = `
SELECT d.id::text AS id, d.provider_dispute_id, d.order_id::text AS order_id, o.order_number,
       o.customer_id::text AS customer_id, ${NAME} AS customer_name,
       d.amount::text AS amount, d.currency, d.reason, d.status, d.evidence_due_by, d.evidence_submitted, d.livemode,
       d.opened_at, d.ended_at
  FROM public.payment_dispute d
  LEFT JOIN public."order" o ON o.id = d.order_id
  LEFT JOIN public.customer c ON c.id = o.customer_id`;

export async function list(req: DisputeListRequest) {
  return runOffsetPage(req, async (read) => {
    const args: unknown[] = [];
    const where: string[] = [DISPUTE_FILTER_SQL[req.filters.status ?? "open"]];
    if (req.q && ORDER_NUMBER.test(req.q)) {
      args.push(req.q.toUpperCase());
      where.push(`o.order_number = $${args.length}`);
    } else if (req.q) {
      args.push(likePattern(req.q));
      where.push(`(${NAME} ILIKE $${args.length} OR c.email::text ILIKE $${args.length} OR d.provider_dispute_id ILIKE $${args.length})`);
    }
    const paging = limitOffsetClause(read, args);
    const res = await query<DisputeRow & { full_count: string }>(
      `${SELECT.replace("SELECT d.id::text AS id,", "SELECT count(*) OVER () AS full_count, d.id::text AS id,")}
        WHERE ${where.join(" AND ")}
        ${orderBy(DISPUTE_LIST, req)}
        ${paging}`,
      args,
    );
    return res.rows;
  });
}

export async function dispute(id: string): Promise<DisputeRow | null> {
  return (await query<DisputeRow>(`${SELECT} WHERE d.id = $1`, [id])).rows[0] ?? null;
}

export async function history(id: string) {
  return (
    await query<{ occurred_at: Date; from_status: DisputeStatus | null; to_status: DisputeStatus; evidence_submitted: boolean }>(
      `SELECT occurred_at, from_status, to_status, evidence_submitted
         FROM public.payment_dispute_event WHERE dispute_id = $1 ORDER BY occurred_at, id`,
      [id],
    )
  ).rows;
}

export async function movements(id: string) {
  return (
    await query<{ occurred_at: Date; direction: "taken" | "returned"; amount: string; fee: string; currency: string }>(
      `SELECT occurred_at, direction, amount::text AS amount, fee::text AS fee, currency
         FROM public.payment_dispute_movement WHERE dispute_id = $1 ORDER BY occurred_at, id`,
      [id],
    )
  ).rows;
}

/** A shop's refunds waiting for this dispute's order (130 FR-016). */
export async function heldRefunds(orderId: string) {
  return (
    await query<{ id: string; amount: string; created_at: Date; reason: string }>(
      `SELECT id::text AS id, amount::text AS amount, created_at, reason
         FROM public.refund WHERE order_id = $1 AND status = 'held' ORDER BY created_at, id`,
      [orderId],
    )
  ).rows;
}

/** The customer's paid orders and their disputes, all time. */
export async function customerHistory(customerId: string) {
  return (
    await query<{ paid_orders: number; disputes: number }>(
      `SELECT (SELECT count(*) FROM public."order" o WHERE o.customer_id = $1 AND o.placed_at IS NOT NULL)::int AS paid_orders,
              (SELECT count(*) FROM public.payment_dispute d JOIN public."order" o ON o.id = d.order_id
                WHERE o.customer_id = $1)::int AS disputes`,
      [customerId],
    )
  ).rows[0] ?? { paid_orders: 0, disputes: 0 };
}

/** The disputes on one order, newest first, for its page. */
export async function forOrder(orderId: string) {
  return (
    await query<{ id: string; status: DisputeStatus; evidence_due_by: Date | null; amount: string }>(
      `SELECT id::text AS id, status, evidence_due_by, amount::text AS amount
         FROM public.payment_dispute WHERE order_id = $1 ORDER BY opened_at DESC, id`,
      [orderId],
    )
  ).rows;
}
