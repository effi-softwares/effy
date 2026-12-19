// The exception lists (135, research R11), derived: "Not delivered today" (with why it wasn't planned), "Retrying" (a
// failed drop, or bags back from a route that ended or a bag missing at pickup) and "Could not deliver" (with its
// refund). Resolving one is changing the order: its day (orders' Change day) or a cancellation.

import { likePattern, limitOffsetClause, orderBy, pooled, runOffsetPage, type Queryable } from "@effy/edge-shared";
import type { ExceptionBags, ExceptionList, ExceptionReason, ExceptionRowDTO, RefundStatus, RetryWhy } from "@effy/shared-types";

import { COULD_NOT_DELIVER, LAST_RUN_PASSED, NOT_DELIVERED, RETRYING } from "./sql";
import { EXCEPTION_ORDER, type ExceptionListRequest } from "./list";

interface Row {
  full_count: string;
  id: string;
  order_number: string;
  delivery_date: string;
  suburb: string | null;
  waiting: ExceptionReason | null;
  packing: boolean;
  last_run_failed: boolean;
  attempts: number;
  attempts_limit: number;
  removed_reason: string | null;
  returning: boolean;
  returning_old: boolean;
  back: boolean;
  refund_status: RefundStatus | null;
  refund_amount: string | null;
}

const WHERE: Record<ExceptionList, (today: string, nowTime: string) => string> = {
  not_delivered: (t, n) => NOT_DELIVERED("o", t, LAST_RUN_PASSED(t, n)),
  retrying: () => RETRYING("o"),
  could_not_deliver: () => COULD_NOT_DELIVER("o"),
};

export async function listExceptions(
  req: ExceptionListRequest,
  today: string,
  nowTime: string,
  db: Queryable = pooled,
): Promise<{ items: ExceptionRowDTO[]; total: number; page: number }> {
  const list = req.filters.list ?? "not_delivered";
  const r = await runOffsetPage(req, async (read) => {
    const args: unknown[] = [today, nowTime];
    // $1 / $2 (Effy's today and time) are typed even for a list that does not need them.
    const where = [`$1::date IS NOT NULL AND $2::time IS NOT NULL`, WHERE[list]("$1", "$2")];
    if (req.q) {
      args.push(likePattern(req.q));
      where.push(`o.order_number ILIKE $${args.length}`);
    }
    const paging = limitOffsetClause(read, args);
    return (
      await db.query<Row>(
        `SELECT count(*) OVER () AS full_count, o.id::text, o.order_number, o.delivery_date::text AS delivery_date,
                o.delivery_address ->> 'city' AS suburb,
                (SELECT w.reason FROM public.delivery_run_waiting w WHERE w.order_id = o.id ORDER BY w.created_at DESC LIMIT 1) AS waiting,
                EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status IN ('pending', 'received', 'picking')) AS packing,
                COALESCE((SELECT dr.status = 'could_not_plan' FROM public.delivery_run dr WHERE dr.run_date = o.delivery_date
                           ORDER BY dr.run_time DESC LIMIT 1), false) AS last_run_failed,
                (SELECT count(*)::int FROM public.delivery_attempt a WHERE a.order_id = o.id) AS attempts,
                COALESCE((SELECT attempts_limit FROM public.delivery_settings WHERE id = 1), 3) AS attempts_limit,
                (SELECT s.removed_reason FROM public.route_stop s JOIN public.route rr ON rr.id = s.route_id
                  WHERE s.order_id = o.id AND s.kind = 'drop' AND s.removed_reason IN ('route_ended', 'bag_missing')
                  ORDER BY rr.created_at DESC LIMIT 1) AS removed_reason,
                EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status = 'returning') AS returning,
                EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status = 'returning'
                          AND sf.state_changed_at < now() - interval '24 hours') AS returning_old,
                EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status IN ('returned', 'could_not_deliver')) AS back,
                rf.status AS refund_status, rf.amount::text AS refund_amount
           FROM public."order" o
           LEFT JOIN public.refund rf ON rf.order_id = o.id AND rf.idempotency_key = 'cnd:' || o.id::text
          WHERE ${where.join(" AND ")}
          ${orderBy(EXCEPTION_ORDER, req)}
          ${paging}`,
        args,
      )
    ).rows;
  });
  return { items: r.rows.map((x) => toRow(x, list)), total: r.total, page: r.page };
}

function toRow(r: Row, list: ExceptionList): ExceptionRowDTO {
  const reason: ExceptionReason | null =
    list !== "not_delivered" ? null : r.packing ? "waiting_for_rest" : r.waiting ?? (r.last_run_failed ? "run_not_planned" : "became_complete_late");
  const why: RetryWhy | null = list !== "retrying" ? null : r.attempts > 0 && !r.removed_reason ? "failed_drop" : ((r.removed_reason as RetryWhy | null) ?? "failed_drop");
  const bags: ExceptionBags | null = list !== "retrying" ? null : r.returning_old ? "not_back" : r.returning ? "returning" : r.back ? "back" : null;
  return {
    orderId: r.id,
    orderNumber: r.order_number,
    deliveryDate: r.delivery_date,
    customerSuburb: r.suburb ?? "",
    list,
    reason,
    why,
    attempts: r.attempts,
    attemptsLimit: r.attempts_limit,
    bags,
    nextDate: list === "retrying" ? r.delivery_date : null,
    refund: list === "could_not_deliver" && r.refund_status && r.refund_amount ? { status: r.refund_status, amount: r.refund_amount } : null,
  };
}
