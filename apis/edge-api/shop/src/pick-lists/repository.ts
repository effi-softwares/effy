// Pack sheets (134 B-07, research R4): one sheet per package of a day's batch still in the warehouse, or one package's.
// No money, because sheets get left on benches. No cap: the console pages through every sheet and prints them at once.
import { query } from "@effy/edge-shared";
import { batchDaySql } from "@effy/edge-shared/delivery";
import { realOrderSql } from "@effy/edge-shared/review";
import type { StorageClass } from "@effy/shared-types";

import { DELIVERED_BY_SQL, type DeliveredBy } from "../lib/delivered-by";

/** One page of sheets; the console asks for the next until there is none. */
export const PACK_SHEET_PAGE = 250;

/** Packed or being packed, still in the warehouse: what a pack sheet is printed for. */
export const IN_WAREHOUSE = ["pending", "received", "picking", "ready_for_pickup", "returned"] as const;

export interface PickListRow {
  fulfillmentId: string;
  orderNumber: string;
  customerName: string;
  paidAt: Date;
  /** Who takes it away - never a day, a time or a fee. */
  deliveredBy: DeliveredBy;
  lines: Array<{
    name: string; variantLabel: string | null; variantCode: string | null; sku: string | null; quantity: number;
    toBuy: number | null; storageClass: StorageClass;
  }>;
}

/** Order number order (the batch's), keyset-paged on it. `$2` = the day or null, `$3` = one package or null. */
const SELECT_PACK_SHEETS = `
SELECT sf.id::text AS fulfillment_id,
       o.order_number,
       COALESCE(o.delivery_address ->> 'recipientName', '') AS customer_name,
       COALESCE(o.placed_at, o.created_at) AS paid_at,
       ${DELIVERED_BY_SQL} AS delivered_by,
       COALESCE(
         json_agg(
           -- The variant and its stock code AS SOLD; the sheet runs Ambient → Chilled → Frozen, cold last (099).
           json_build_object('name', oi.product_name, 'variantLabel', oi.variant_label, 'variantCode', oi.variant_code, 'sku', oi.sku,
                             'quantity', oi.quantity, 'toBuy', oi.to_buy_quantity, 'storageClass', oi.storage_class)
           ORDER BY CASE oi.storage_class WHEN 'ambient' THEN 0 WHEN 'chilled' THEN 1 ELSE 2 END, oi.product_name, oi.variant_label NULLS FIRST
         ) FILTER (WHERE oi.id IS NOT NULL),
         '[]'::json
       ) AS lines
  FROM public.shop_fulfillment sf
  JOIN public."order" o ON o.id = sf.order_id
  LEFT JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
 WHERE sf.shop_id = $1::uuid
   AND sf.status = ANY($5::text[])
   AND o.status = 'paid'
   AND ${realOrderSql("o")}
   AND ($2::date IS NULL OR ${batchDaySql("o")} = $2::date)
   AND ($3::uuid IS NULL OR sf.id = $3::uuid)
   AND ($4::text IS NULL OR o.order_number > $4::text)
 GROUP BY sf.id, o.id
 ORDER BY o.order_number ASC
 LIMIT ${PACK_SHEET_PAGE + 1}
`;

interface PickListDbRow {
  fulfillment_id: string;
  order_number: string;
  customer_name: string;
  paid_at: Date;
  delivered_by: DeliveredBy;
  lines: PickListRow["lines"];
}

export async function readPackSheets(
  shopId: string,
  scope: { date: string } | { fulfillmentId: string },
  after: string | null,
): Promise<{ lists: PickListRow[]; next: string | null }> {
  const res = await query<PickListDbRow>(SELECT_PACK_SHEETS, [
    shopId,
    "date" in scope ? scope.date : null,
    "fulfillmentId" in scope ? scope.fulfillmentId : null,
    after,
    IN_WAREHOUSE,
  ]);
  const page = res.rows.slice(0, PACK_SHEET_PAGE);
  return {
    lists: page.map((r) => ({
      fulfillmentId: r.fulfillment_id,
      orderNumber: r.order_number,
      customerName: r.customer_name,
      paidAt: r.paid_at,
      deliveredBy: r.delivered_by,
      lines: r.lines,
    })),
    next: res.rows.length > PACK_SHEET_PAGE ? page[page.length - 1]!.order_number : null,
  };
}
