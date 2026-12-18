// Every read is scoped to the owner at the first statement; nothing here selects a shop.
import { orderStages, pooled, renditionWidthsSql, type Queryable } from "@effy/edge-shared";
import type { OrderStage } from "@effy/shared-types";
import { notDemoWorkSql } from "@effy/edge-shared/review";

export interface SummaryRow {
  id: string;
  order_number: string;
  status: string;
  placed_at: string | null;
  item_count: number;
  grand_total_amount: string;
  currency: string;
  delivery_type: "effy" | "courier";
  /** Effy: the delivery day (yyyy-mm-dd). */
  delivery_date?: string | null;
  courier_estimate?: string | null;
  /** Input to the stage word; never sent to a client. */
  portion_statuses?: string[] | null;
  /** The first four lines' pictures, keys and widths from one subquery so they cannot mispair. */
  image_refs?: { key: string | null; widths: number[] | null }[] | null;
  delivered_at?: string | null;
  refunds?: Pick<RefundRow, "amount" | "status" | "settled_at">[] | null;
}

export interface OrderRow {
  id: string;
  order_number: string;
  status: string;
  placed_at: string | null;
  delivery_address: Record<string, unknown> | null;
  billing_address: Record<string, unknown> | null;
  delivery_handover: string | null;
  delivery_note: string | null;
  item_subtotal_amount: string;
  discount_amount: string;
  promo_code: string | null;
  delivery_discount_amount: string;
  promotions: { headline: string | null; name: string; code: string | null; goods: string; delivery: string }[] | null;
  delivery_fee_amount: string;
  /** Only `->'lines'`: the rest holds distance and plan prices a customer must never see. */
  delivery_fee_lines: { kind: string; amount: string }[];
  grand_total_amount: string;
  currency: string;
  payment_status: string | null;
  points_used?: number;
  points_value_amount?: string;
  card_paid_amount?: string | null;
  delivery_type: "effy" | "courier";
  /** Effy: the delivery day (yyyy-mm-dd). */
  delivery_date?: string | null;
  courier_estimate?: string | null;
}

export interface ItemRow {
  order_item_id: string;
  product_id: string;
  variant_id: string;
  product_name: string;
  /** As sold. */
  variant_label: string | null;
  age_restricted: boolean;
  unit_price_amount: string;
  quantity: number;
  line_subtotal_amount: string;
  discount_amount: string;
  image_key: string | null;
  image_widths: number[] | null;
}

export interface FulfillmentRow {
  /** Only to attach shortfalls; never reaches the wire. */
  id: string;
  status: string;
  item_count: number;
  subtotal_amount: string;
}

export interface ShortfallRow {
  shop_fulfillment_id: string;
  product_name: string;
  quantity: number;
}

export interface MethodRow {
  method_type: string | null;
  method_brand: string | null;
  method_last4: string | null;
}

/** No `failure_reason`: the provider's words are for staff. */
export interface RefundRow {
  amount: string;
  status: string;
  settled_at: string | null;
  card_amount?: string;
  points_returned?: number;
}

export interface OrdersRepository {
  list(customerId: string): Promise<SummaryRow[]>;
  get(customerId: string, orderId: string): Promise<OrderRow | null>;
  items(orderId: string): Promise<ItemRow[]>;
  fulfillments(orderId: string): Promise<FulfillmentRow[]>;
  shortfalls(orderId: string): Promise<ShortfallRow[]>;
  paymentMethod(orderId: string): Promise<MethodRow | null>;
  refunds(orderId: string): Promise<RefundRow[]>;
  /** Pilot fix 24: the door photos of this order's drops, newest last; keys only (signed by the service). */
  deliveryPhotos(orderId: string): Promise<{ media_key: string; captured_at: Date }[]>;
  /** Each order's word for the customer (pilot fix 16), from where its packages really are. */
  stages(orderIds: readonly string[]): Promise<Map<string, OrderStage>>;
}

export function createOrdersRepository(db: Queryable = pooled): OrdersRepository {
  const rows = async <R extends object>(sql: string, args: unknown[]) => (await db.query<R & Record<string, unknown>>(sql, args)).rows as R[];

  return {
    stages: (orderIds) => orderStages(db, orderIds),

    deliveryPhotos: (orderId) =>
      rows<{ media_key: string; captured_at: Date }>(
        `SELECT DISTINCT ON (rs.id) dp.media_key, dp.captured_at
           FROM public.round_stop rs
           JOIN public.delivery_proof dp ON dp.stop_id = rs.id
          WHERE rs.order_id = $1 AND rs.kind = 'customer_drop'
            AND dp.method IN ('photo', 'contactless') AND dp.media_key IS NOT NULL
          ORDER BY rs.id, dp.captured_at DESC`,
        [orderId],
      ),

    list: (customerId) =>
      rows<SummaryRow>(
        `
SELECT o.id::text AS id, o.order_number AS order_number, o.status AS status,
       -- ISO 8601 in UTC, as every client parses it (a plain ::text cast gave Postgres's own "2026-12-02 05:21:38.46166+00").
       to_char(o.placed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS placed_at,
       COALESCE((SELECT SUM(quantity) FROM public.order_item WHERE order_id = o.id), 0)::int AS item_count,
       o.grand_total_amount::text AS grand_total_amount, o.currency AS currency,
       o.delivery_type AS delivery_type, o.delivery_date::text AS delivery_date, o.courier_estimate AS courier_estimate,
       -- The order list's pictures, stage and status line. ⚠ Each is the SAME read the receipt
       -- makes (same tables, same order), gathered per order; nothing here selects a shop.
       ARRAY(SELECT sf.status FROM public.shop_fulfillment sf WHERE sf.order_id = o.id) AS portion_statuses,
       (SELECT json_agg(json_build_object('key', x.k, 'widths', x.w))
          FROM (SELECT pm.storage_key AS k, ${renditionWidthsSql("pm.storage_key")} AS w
                  FROM public.order_item oi
                  LEFT JOIN public.product_media pm ON pm.product_id = oi.product_id AND pm.is_primary
                 WHERE oi.order_id = o.id
                 ORDER BY oi.created_at ASC
                 LIMIT 4) x) AS image_refs,
       (SELECT max(pa.arrived_at)
          FROM public.package_arrival pa
          JOIN public.shop_fulfillment sf ON sf.id = pa.shop_fulfillment_id
         WHERE sf.order_id = o.id)::text AS delivered_at,
       (SELECT json_agg(json_build_object('amount', r.amount::text, 'status', r.status, 'settled_at', r.settled_at::text))
          -- 130: a refund held for a dispute is not shown until it is sent (the customer is told nothing of the dispute).
          FROM public.refund r WHERE r.order_id = o.id AND r.status <> 'held') AS refunds
FROM public."order" o
WHERE o.customer_id = $1
  -- 129: demo work for a review driver is under a review customer's name, never theirs to see.
  AND ${notDemoWorkSql("o")}
  -- 113 FR-004: an order that ended unpaid (abandoned or failed) never was an order; one still awaiting payment shows.
  AND (o.placed_at IS NOT NULL OR o.status = 'pending_payment')
ORDER BY o.created_at DESC`,
        [customerId],
      ),

    async get(customerId, orderId) {
      return (
        (
          await rows<OrderRow>(
            `
SELECT o.id::text AS id, o.order_number AS order_number, o.status AS status,
       to_char(o.placed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS placed_at, o.delivery_address AS delivery_address,
       o.billing_address AS billing_address,
       o.delivery_handover AS delivery_handover, o.delivery_note AS delivery_note,
       o.item_subtotal_amount::text AS item_subtotal_amount,
       o.discount_amount::text AS discount_amount, o.promo_code AS promo_code,
       o.delivery_discount_amount::text AS delivery_discount_amount,
       (SELECT json_agg(json_build_object('headline', op.headline, 'name', op.name, 'code', op.code_text,
                                          'goods', op.goods_amount::text, 'delivery', op.delivery_amount::text) ORDER BY op.name)
          FROM public.order_promotion op WHERE op.order_id = o.id) AS promotions,
       o.delivery_fee_amount::text AS delivery_fee_amount,
       o.delivery_fee_breakdown -> 'lines' AS delivery_fee_lines,
       o.grand_total_amount::text AS grand_total_amount, o.currency AS currency,
       (SELECT status FROM public.payment WHERE order_id = o.id) AS payment_status,
       o.points_used AS points_used, o.points_value_amount::text AS points_value_amount,
       (SELECT amount::text FROM public.payment WHERE order_id = o.id) AS card_paid_amount,
       o.delivery_type AS delivery_type, o.delivery_date::text AS delivery_date, o.courier_estimate AS courier_estimate
FROM public."order" o
WHERE o.id = $1 AND o.customer_id = $2 AND ${notDemoWorkSql("o")}
  AND (o.placed_at IS NOT NULL OR o.status = 'pending_payment')`,
            [orderId, customerId],
          )
        )[0] ?? null
      );
    },

    // The picture comes from the live catalogue while everything else is the order's snapshot. Left
    // join: a product without a picture still produces its line.
    items: (orderId) =>
      rows<ItemRow>(
        `
SELECT oi.id::text AS order_item_id,
       oi.product_id::text AS product_id, oi.product_name AS product_name,
       oi.variant_id::text AS variant_id, oi.variant_label AS variant_label,
       COALESCE((SELECT p.age_restricted FROM public.product p WHERE p.id = oi.product_id), false) AS age_restricted,
       oi.unit_price_amount::text AS unit_price_amount, oi.quantity AS quantity,
       oi.line_subtotal_amount::text AS line_subtotal_amount,
       oi.discount_amount::text AS discount_amount,
       pm.storage_key AS image_key,
       ${renditionWidthsSql("pm.storage_key")} AS image_widths
FROM public.order_item oi
LEFT JOIN public.product_media pm ON pm.product_id = oi.product_id AND pm.is_primary
WHERE oi.order_id = $1 ORDER BY oi.created_at ASC`,
        [orderId],
      ),

    fulfillments: (orderId) =>
      rows<FulfillmentRow>(
        `
SELECT id::text AS id, status AS status, item_count AS item_count, subtotal_amount::text AS subtotal_amount
FROM public.shop_fulfillment WHERE order_id = $1 ORDER BY created_at ASC`,
        [orderId],
      ),

    // Only settled shortfalls, so an item flagged and un-flagged never flickers for the customer. A package packed short
    // lists what it lacked (still listed once delivered - pilot fix 15: they used to vanish at delivery); a package the
    // shop could not supply at all lists every item it held, in full.
    shortfalls: (orderId) =>
      rows<ShortfallRow>(
        `
SELECT shop_fulfillment_id, product_name, quantity FROM (
  SELECT fi.shop_fulfillment_id::text AS shop_fulfillment_id,
         -- A shortfall names what was SOLD, label included ("Basmati Rice - 1 kg").
         CASE WHEN oi.variant_label IS NULL THEN oi.product_name ELSE oi.product_name || ' - ' || oi.variant_label END AS product_name,
         fi.unavailable_quantity      AS quantity
  FROM public.fulfillment_item fi
  JOIN public.shop_fulfillment sf ON sf.id = fi.shop_fulfillment_id
  JOIN public.order_item oi       ON oi.id = fi.order_item_id
  WHERE sf.order_id = $1
    AND sf.status IN ('ready_for_pickup', 'collected', 'delivered')
    AND fi.unavailable_quantity > 0
  UNION ALL
  SELECT sf.id::text,
         CASE WHEN oi.variant_label IS NULL THEN oi.product_name ELSE oi.product_name || ' - ' || oi.variant_label END,
         oi.quantity
  FROM public.shop_fulfillment sf
  JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
  WHERE sf.order_id = $1 AND sf.status = 'unfulfillable'
) s
ORDER BY product_name ASC`,
        [orderId],
      ),

    async paymentMethod(orderId) {
      return (
        (await rows<MethodRow>(
          `SELECT method_type AS method_type, method_brand AS method_brand, method_last4 AS method_last4
             FROM public.payment WHERE order_id = $1`,
          [orderId],
        ))[0] ?? null
      );
    },

    // Includes `submitting`, unlike the ceiling: a requested refund is something the shopper sees.
    refunds: (orderId) =>
      rows<RefundRow>(
        `
SELECT amount::text        AS amount,
       status              AS status,
       settled_at::text    AS settled_at,
       -- How it was made up. NULL card_amount (a refund issued outside Effy) went entirely to the card.
       COALESCE(card_amount, amount)::text AS card_amount,
       points_returned     AS points_returned
FROM public.refund
WHERE order_id = $1 AND status <> 'held'
ORDER BY created_at DESC, id DESC`,
        [orderId],
      ),
  };
}
