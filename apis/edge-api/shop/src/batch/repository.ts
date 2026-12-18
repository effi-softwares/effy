// A warehouse's day (134, research R2-R3): its batch and buy list, DERIVED on every read - nothing about a batch is
// stored. A package belongs to the batch of its batch day (`batchDaySql`: an Effy order's delivery day, or a courier
// order's first cut-off after payment). Every statement is keyed on `$1` = the caller's warehouse.

import { query } from "@effy/edge-shared";
import { batchDaySql } from "@effy/edge-shared/delivery";
import { realOrderSql } from "@effy/edge-shared/review";
import type { StorageClass } from "@effy/shared-types";

import { DELIVERED_BY_SQL, type DeliveredBy } from "../lib/delivered-by";
import { ACTIVE_STATUSES, PACKED_IN_WAREHOUSE, STILL_COMING } from "../fulfillments/types";

export interface BatchRow {
  fulfillment_id: string;
  order_number: string;
  delivered_by: DeliveredBy;
  status: string;
  paid_at: Date;
  /** Live bags once any label was printed; null before. */
  bag_count: number | null;
  waiting_for_rest: boolean;
  /** Moved to this day by a staff day change after its cut-off. */
  moved_in_after: boolean;
}

/** The day's packages (cancelled ones included, so the batch shows them as cancelled). */
const SELECT_BATCH = `
SELECT sf.id::text AS fulfillment_id, o.order_number, ${DELIVERED_BY_SQL} AS delivered_by, sf.status,
       COALESCE(o.placed_at, o.created_at) AS paid_at,
       CASE WHEN EXISTS (SELECT 1 FROM public.label_print lp JOIN public.package_parcel pp ON pp.id = lp.parcel_id
                          WHERE pp.shop_fulfillment_id = sf.id)
            THEN (SELECT count(*)::int FROM public.package_parcel pp WHERE pp.shop_fulfillment_id = sf.id AND pp.voided_at IS NULL)
       END AS bag_count,
       (sf.status = ANY($4::text[])
        AND EXISTS (SELECT 1 FROM public.shop_fulfillment o2
                     WHERE o2.order_id = sf.order_id AND o2.id <> sf.id AND o2.status = ANY($5::text[]))) AS waiting_for_rest,
       EXISTS (SELECT 1 FROM public.order_delivery_day_change c
                WHERE c.order_id = o.id AND c.to_date = $2::date AND c.actor_kind = 'staff' AND c.created_at > $3) AS moved_in_after
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
 WHERE sf.shop_id = $1::uuid
   AND o.status IN ('paid', 'canceled')
   AND ${realOrderSql("o")}
   AND ${batchDaySql("o")} = $2::date
 ORDER BY o.order_number, sf.id
`;

export async function readBatch(shopId: string, date: string, cutoffAt: Date): Promise<BatchRow[]> {
  const res = await query<BatchRow>(SELECT_BATCH, [shopId, date, cutoffAt, PACKED_IN_WAREHOUSE, ACTIVE_STATUSES]);
  return res.rows;
}

export interface MovedAwayRow {
  fulfillment_id: string;
  order_number: string;
  delivered_by: DeliveredBy;
  status: string;
  to_date: string;
}

/** Packages staff moved OFF this day after its cut-off fixed it: shown as moved, never silently gone. */
const SELECT_MOVED_AWAY = `
SELECT DISTINCT ON (sf.id) sf.id::text AS fulfillment_id, o.order_number, ${DELIVERED_BY_SQL} AS delivered_by, sf.status,
       o.delivery_date::text AS to_date
  FROM public.order_delivery_day_change c
  JOIN public."order" o ON o.id = c.order_id
  JOIN public.shop_fulfillment sf ON sf.order_id = o.id AND sf.shop_id = $1::uuid
 WHERE c.from_date = $2::date AND c.actor_kind = 'staff' AND c.created_at > $3
   AND o.delivery_date IS DISTINCT FROM $2::date
 ORDER BY sf.id, c.created_at DESC
`;

export async function readMovedAway(shopId: string, date: string, cutoffAt: Date): Promise<MovedAwayRow[]> {
  const res = await query<MovedAwayRow>(SELECT_MOVED_AWAY, [shopId, date, cutoffAt]);
  return res.rows;
}

/** This warehouse that day: one of its closed days, or paused across it. */
export async function readClosure(shopId: string, date: string): Promise<"closed_day" | "paused" | null> {
  const res = await query<{ closed: boolean; paused: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM public.shop_closed_day d WHERE d.shop_id = s.id AND d.day = $2::date) AS closed,
            (s.paused_at IS NOT NULL AND s.paused_at::date <= $2::date
             AND (s.paused_until IS NULL OR s.paused_until > $2::date)) AS paused
       FROM public.shop s WHERE s.id = $1::uuid`,
    [shopId, date],
  );
  const r = res.rows[0];
  if (!r) return null;
  return r.closed ? "closed_day" : r.paused ? "paused" : null;
}

export interface BuyListRow {
  variant_id: string;
  product_name: string;
  size_label: string | null;
  sku: string | null;
  storage: StorageClass;
  quantity: number;
  to_buy: number;
  unknown_lines: number;
}

/**
 * The buy list (R3): every still-coming line of the batch, summed by size AS SOLD. "To buy" is what payment recorded
 * the shelf could not cover; a line whose shelf count was not known is counted apart ("Check the shelf").
 */
const SELECT_BUY_LIST = `
SELECT oi.variant_id::text AS variant_id,
       min(oi.product_name) AS product_name,
       min(oi.variant_label) AS size_label,
       min(oi.sku) AS sku,
       min(oi.storage_class) AS storage,
       sum(oi.quantity)::int AS quantity,
       COALESCE(sum(oi.to_buy_quantity), 0)::int AS to_buy,
       count(*) FILTER (WHERE oi.to_buy_quantity IS NULL)::int AS unknown_lines
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
  JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
 WHERE sf.shop_id = $1::uuid
   AND sf.status = ANY($3::text[])
   AND o.status = 'paid'
   AND ${realOrderSql("o")}
   AND ${batchDaySql("o")} = $2::date
 GROUP BY oi.variant_id
HAVING NOT $4::boolean OR COALESCE(sum(oi.to_buy_quantity), 0) > 0 OR count(*) FILTER (WHERE oi.to_buy_quantity IS NULL) > 0
 ORDER BY CASE min(oi.storage_class) WHEN 'frozen' THEN 0 WHEN 'chilled' THEN 1 ELSE 2 END, min(oi.product_name), min(oi.variant_label) NULLS FIRST
`;

export async function readBuyList(shopId: string, date: string, toBuyOnly: boolean): Promise<BuyListRow[]> {
  const res = await query<BuyListRow>(SELECT_BUY_LIST, [shopId, date, STILL_COMING, toBuyOnly]);
  return res.rows;
}
