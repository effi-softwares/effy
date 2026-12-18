// Today's board (redesign 2; 134): who is picking, courier parcels to send, bags coming back, what is selling and what
// the catalogue needs (the day's batch is the batch service's). Live rows, counted on each read, like
// the rest of Today. A shop's own rows only: every statement is keyed on `$1` = the shop.
import { query } from "@effy/edge-shared";
import { OPERATING_TZ, type DeliveredBy } from "@effy/shared-types";

import { DELIVERED_BY_SQL } from "../lib/delivered-by";
import { REVIEW_STATE_SQL } from "../products/repository";
import { realOrderSql } from "@effy/edge-shared/review";

/** The start of the shop's day, in SQL: the platform's zone (shops follow it). */
const DAY = `(date_trunc('day', now() AT TIME ZONE '${OPERATING_TZ}') AT TIME ZONE '${OPERATING_TZ}')`;

/** A colleague's name as the team sees it; their email's name when they never gave one. */
const STAFF_NAME = `COALESCE(NULLIF(btrim(st.name), ''), split_part(st.email, '@', 1))`;

/** Being picked now, longest first, with who started it. */
const SELECT_PICKING = `
SELECT sf.id::text AS fulfillment_id, o.order_number, ${DELIVERED_BY_SQL} AS delivered_by,
       (SELECT COALESCE(SUM(oi.quantity), 0) FROM public.order_item oi WHERE oi.order_id = o.id AND oi.shop_id = sf.shop_id)::int AS units,
       COALESCE(pe.occurred_at, sf.state_changed_at) AS started_at,
       ${STAFF_NAME} AS picker
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
  LEFT JOIN LATERAL (
    SELECT fe.occurred_at, fe.actor_staff_id
      FROM public.fulfillment_event fe
     WHERE fe.shop_fulfillment_id = sf.id AND fe.event_type = 'state_changed' AND fe.to_status = 'picking'
     ORDER BY fe.occurred_at DESC
     LIMIT 1
  ) pe ON true
  LEFT JOIN public.shop_staff st ON st.id = pe.actor_staff_id
 WHERE sf.shop_id = $1::uuid
   AND sf.status = 'picking'
 ORDER BY started_at
 LIMIT 20
`;

export interface PickingRow {
  fulfillmentId: string;
  orderNumber: string;
  units: number;
  startedAt: Date;
  picker: string | null;
  deliveredBy: DeliveredBy;
}

export async function readPicking(shopId: string): Promise<PickingRow[]> {
  const res = await query<{ fulfillment_id: string; order_number: string; delivered_by: DeliveredBy; units: number; started_at: Date; picker: string | null }>(SELECT_PICKING, [shopId]);
  return res.rows.map((r) => ({
    fulfillmentId: r.fulfillment_id,
    orderNumber: r.order_number,
    units: r.units,
    startedAt: r.started_at,
    picker: r.picker,
    deliveredBy: r.delivered_by,
  }));
}

/** Courier packages packed and waiting to be sent by hand (134), and bags coming back after a failed delivery. */
const SELECT_HAND_WORK = `
SELECT (SELECT count(*)::int FROM public.shop_fulfillment sf JOIN public."order" o ON o.id = sf.order_id
         WHERE sf.shop_id = $1::uuid AND sf.status = 'ready_for_pickup' AND o.delivery_type = 'courier') AS courier_to_send,
       (SELECT count(*)::int FROM public.package_parcel pp JOIN public.shop_fulfillment sf ON sf.id = pp.shop_fulfillment_id
         WHERE sf.shop_id = $1::uuid AND sf.status = 'returning' AND pp.voided_at IS NULL) AS bags_coming
`;

export async function readHandWork(shopId: string): Promise<{ courierToSend: number; bagsComing: number }> {
  const r = (await query<{ courier_to_send: number; bags_coming: number }>(SELECT_HAND_WORK, [shopId])).rows[0];
  return { courierToSend: r?.courier_to_send ?? 0, bagsComing: r?.bags_coming ?? 0 };
}

/** This shop's goods sold today, most first, with what it has left across its counted sizes. */
const SELECT_SELLING = `
SELECT p.id::text AS product_id, p.name, SUM(oi.quantity)::int AS units,
       (SELECT SUM(GREATEST(v.stock_on_hand, 0))::int FROM public.product_variant v
         WHERE v.product_id = p.id AND v.state <> 'removed' AND v.stock_tracked) AS stock_left
  FROM public."order" o
  JOIN public.order_item oi ON oi.order_id = o.id AND oi.shop_id = $1::uuid
  JOIN public.product p ON p.id = oi.product_id
 WHERE o.status = 'paid'
   AND ${realOrderSql("o")}
   AND COALESCE(o.placed_at, o.created_at) >= ${DAY}
 GROUP BY p.id, p.name
 ORDER BY SUM(oi.quantity) DESC, p.name
 LIMIT 5
`;

export async function readSelling(shopId: string): Promise<{ productId: string; name: string; units: number; stockLeft: number | null }[]> {
  const res = await query<{ product_id: string; name: string; units: number; stock_left: number | null }>(SELECT_SELLING, [shopId]);
  return res.rows.map((r) => ({ productId: r.product_id, name: r.name, units: r.units, stockLeft: r.stock_left }));
}

/** What the catalogue needs: the Catalog list's own Missing details and review filters, counted. */
const SELECT_CATALOG = `
SELECT COUNT(*) FILTER (WHERE p.status <> 'archived' AND EXISTS (SELECT 1 FROM public.product_missing_required(p.id)))::int AS missing,
       COUNT(*) FILTER (WHERE ${REVIEW_STATE_SQL} IN ('in_review', 'live_change_pending'))::int AS in_review,
       COUNT(*) FILTER (WHERE ${REVIEW_STATE_SQL} IN ('sent_back', 'live_change_sent_back'))::int AS sent_back
  FROM public.product p
  LEFT JOIN public.product_change pc ON pc.product_id = p.id
 WHERE p.shop_id = $1::uuid
`;

export async function readCatalogCounts(shopId: string): Promise<{ missingDetails: number; inReview: number; sentBack: number }> {
  const res = await query<{ missing: number; in_review: number; sent_back: number }>(SELECT_CATALOG, [shopId]);
  const r = res.rows[0];
  return { missingDetails: r?.missing ?? 0, inReview: r?.in_review ?? 0, sentBack: r?.sent_back ?? 0 };
}
