import { ERASED_CUSTOMER_WORD, OPERATING_TZ } from "@effy/shared-types";
import type { DeliveryFeeBreakdownDTO, HandoverPreference, OrderAwaiting } from "@effy/shared-types";

import {
  cappedCountSql,
  dayRangeCondition,
  keysetColumns,
  keysetCondition,
  likePattern,
  orderBy,
  pageClause,
  PLACED_ORDER_SQL,
  query,
} from "@effy/edge-shared";

import { realOrderSql } from "@effy/edge-shared/review";

import { ORDER_LIST, type OrderListRequest, type OrderListView } from "./list";

export interface OrderSummaryRow {
  id: string;
  order_number: string;
  status: string;
  placed_at: Date | null;
  /** When the order row was written; the list orders and filters on it (placed_at is null before payment). */
  created_at: Date;
  customer_email: string;
  item_count: number;
  package_count: number;
  awaiting_arrival: number;
  grand_total_amount: string;
  currency: string;
  statuses: string[];
  /** Every package's id, for one more query on where each is. */
  package_ids: string[];
  delivery_type: "effy" | "courier";
  /** An Effy order's delivery day (yyyy-mm-dd); null for a courier order. */
  delivery_date: string | null;
}

/** The filters the list and its view counts share (everything but the view and the paging). */
export interface ListParams {
  q?: string;
  status?: string;
  deliveryType?: "effy" | "courier";
  /** 133: Effy orders for one delivery day (yyyy-mm-dd). */
  deliveryDay?: string;
  shopId?: string;
  placedFrom?: string;
  placedTo?: string;
}

/**
 * `awaiting` is derived from the absence of arrival rows, never stored. Keyset paging, so
 * orders arriving while paging cause no repeats. The non-view filters are shared with `viewCounts`.
 */
function baseWhere(params: ListParams): { where: string[]; args: unknown[] } {
  // 129: review orders, history and demo work are not Effy's business; Settings › Review access lists them.
  const where: string[] = [PLACED_ORDER_SQL("o"), realOrderSql("o")];
  const args: unknown[] = [];

  if (params.q) {
    args.push(likePattern(params.q));
    const like = args.length;
    // Or a package's label code exactly, upper-cased like its alphabet.
    args.push(params.q.trim().toUpperCase());
    const code = args.length;
    where.push(
      `(o.order_number ILIKE $${like} OR c.email::text ILIKE $${like}` +
      ` OR EXISTS (SELECT 1 FROM public.shop_fulfillment pc WHERE pc.order_id = o.id AND pc.package_code = $${code}))`,
    );
  }
  if (params.status) {
    args.push(params.status);
    where.push(`o.status = $${args.length}`);
  }
  if (params.deliveryType) {
    args.push(params.deliveryType);
    where.push(`o.delivery_type = $${args.length}`);
  }
  if (params.deliveryDay) {
    args.push(params.deliveryDay);
    where.push(`o.delivery_type = 'effy' AND o.delivery_date = $${args.length}::date`);
  }
  if (params.shopId) {
    // An order is in a shop's list when one of its packages is that shop's.
    args.push(params.shopId);
    where.push(`EXISTS (SELECT 1 FROM public.shop_fulfillment ps WHERE ps.order_id = o.id AND ps.shop_id = $${args.length}::uuid)`);
  }
  const placed = dayRangeCondition("o.created_at", { from: params.placedFrom, to: params.placedTo }, args);
  if (placed) where.push(placed);
  return { where, args };
}

/** A package still on its way to the customer (134: its own stored state says so - nothing else is asked). */
const STILL_ON_ITS_WAY = (sf: string) =>
  `${sf}.status NOT IN ('delivered', 'sent_by_courier', 'cant_supply', 'withdrawn')`;

/** Expressed against the projection's own counts, so filter and badge agree. */
const AWAITING_SQL: Record<OrderAwaiting, string> = {
  arrival: `EXISTS (
      SELECT 1 FROM public.shop_fulfillment sf
       WHERE sf.order_id = o.id AND ${STILL_ON_ITS_WAY("sf")}
    )`,
};

/** Each view counted under the other filters, with the list's own fragments. */
export interface ViewCountsRow {
  total: string;
  arrival: string;
}

export async function viewCounts(params: ListParams): Promise<ViewCountsRow> {
  const { where, args } = baseWhere(params);
  const res = await query<ViewCountsRow>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE ${AWAITING_SQL.arrival})::text AS arrival
       FROM public."order" o
       JOIN public.customer c ON c.id = o.customer_id
      WHERE ${where.join("\n        AND ")}`,
    args,
  );
  return res.rows[0]!;
}

/** What a view adds to the shared filters. */
function viewWhere(view: OrderListView | undefined): string | null {
  switch (view) {
    case "arrival":
      return AWAITING_SQL.arrival;
    default:
      return null;
  }
}

/** The shared filters of a list request (the view and paging are the list's own). */
export function baseOf(req: OrderListRequest): ListParams {
  const f = req.filters;
  return { q: req.q ?? undefined, status: f.status, deliveryType: f.deliveryType, deliveryDay: f.deliveryDay, shopId: f.shopId, placedFrom: f.placedFrom, placedTo: f.placedTo };
}

/** How many orders the list holds under its filters and view, counted to the cap ("10,000+"). */
export async function countList(req: OrderListRequest): Promise<number> {
  const { where, args } = baseWhere(baseOf(req));
  const v = viewWhere(req.filters.view);
  if (v) where.push(v);
  const res = await query<{ n: number }>(
    cappedCountSql(`SELECT 1 FROM public."order" o JOIN public.customer c ON c.id = o.customer_id WHERE ${where.join(" AND ")}`),
    args,
  );
  return res.rows[0]?.n ?? 0;
}

/** One page, newest first (or by total), `pageSize + 1` rows so the caller knows whether there is a next. */
export async function list(req: OrderListRequest): Promise<(OrderSummaryRow & { list_sort_key: string; list_row_id: string })[]> {
  const { where, args } = baseWhere(baseOf(req));
  const v = viewWhere(req.filters.view);
  if (v) where.push(v);
  const after = keysetCondition(ORDER_LIST, req, args);
  if (after) where.push(after);
  const paging = pageClause(req, args);

  const res = await query<OrderSummaryRow & { list_sort_key: string; list_row_id: string }>(
    `SELECT o.id,
            o.order_number,
            o.status,
            o.placed_at,
            o.created_at,
            -- 113: an erased customer has no address left; the list says ERASED_CUSTOMER_WORD.
            COALESCE(c.email::text, '${ERASED_CUSTOMER_WORD}') AS customer_email,
            o.grand_total_amount::text,
            o.currency,
            o.delivery_type,
            o.delivery_date::text AS delivery_date,
            ${keysetColumns(ORDER_LIST, req)},
            COALESCE((SELECT SUM(oi.quantity)::int FROM public.order_item oi WHERE oi.order_id = o.id), 0) AS item_count,
            COALESCE(p.package_count, 0)     AS package_count,
            COALESCE(p.awaiting_arrival, 0)  AS awaiting_arrival,
            COALESCE(p.statuses, ARRAY[]::text[]) AS statuses,
            COALESCE(p.package_ids, ARRAY[]::text[]) AS package_ids
       FROM public."order" o
       JOIN public.customer c ON c.id = o.customer_id
  LEFT JOIN LATERAL (
            SELECT count(*)::int AS package_count,
                   count(*) FILTER (WHERE ${STILL_ON_ITS_WAY("sf")})::int AS awaiting_arrival,
                   array_agg(sf.status ORDER BY sf.status) AS statuses,
                   array_agg(sf.id::text ORDER BY sf.id) AS package_ids
              FROM public.shop_fulfillment sf
             WHERE sf.order_id = o.id
            ) p ON TRUE
      WHERE ${where.join("\n        AND ")}
   ${orderBy(ORDER_LIST, req)}
      ${paging}`,
    args,
  );
  return res.rows;
}

export interface OrderDetailRow {
  id: string;
  order_number: string;
  status: string;
  placed_at: Date | null;
  created_at: Date;
  customer_id: string;
  /** Null once the customer was erased (113). */
  customer_email: string | null;
  customer_name: string | null;
  customer_erased: boolean;
  item_subtotal_amount: string;
  delivery_fee_amount: string;
  /** Staff only. */
  delivery_fee_breakdown: DeliveryFeeBreakdownDTO;
  discount_amount: string;
  promo_code: string | null;
  delivery_discount_amount: string;
  promotions: { headline: string | null; name: string; code: string | null; goods: string; delivery: string }[] | null;
  grand_total_amount: string;
  currency: string;
  delivery_address: Record<string, unknown>;
  billing_address: Record<string, unknown> | null;
  /** Columns on the order, not keys in `delivery_address`. */
  delivery_handover: HandoverPreference | null;
  delivery_note: string | null;
  delivery_type: "effy" | "courier";
  courier_estimate: string | null;
  delivery_date: string | null;
  delivery_choice: "next" | "chosen" | null;
  /** Some package of the order is on a driver's round (133: staff may then no longer change the day). */
  with_driver: boolean;
  /** Every package has arrived. */
  delivered: boolean;
  payment_status: string | null;
  method_type: string | null;
  method_brand: string | null;
  method_last4: string | null;
  points_used?: number;
  points_value_amount?: string;
  card_paid_amount?: string | null;
}

export async function findOrder(orderId: string): Promise<OrderDetailRow | null> {
  const res = await query<OrderDetailRow>(
    `SELECT o.id, o.order_number, o.status, o.placed_at, o.created_at,
            o.customer_id,
            c.email::text AS customer_email,
            -- ⚠ given_name/family_name, NOT first_name/last_name: Cognito's standard attributes.
            NULLIF(TRIM(CONCAT_WS(' ', c.given_name, c.family_name)), '') AS customer_name,
            (c.closure_state = 'erased') AS customer_erased,
            o.item_subtotal_amount::text,
            o.delivery_fee_amount::text,
            o.delivery_fee_breakdown,
            o.discount_amount::text,
            o.promo_code,
            o.delivery_discount_amount::text,
            (SELECT json_agg(json_build_object('headline', op.headline, 'name', op.name, 'code', op.code_text,
                                               'goods', op.goods_amount::text, 'delivery', op.delivery_amount::text) ORDER BY op.name)
               FROM public.order_promotion op WHERE op.order_id = o.id) AS promotions,
            o.grand_total_amount::text,
            o.currency,
            o.delivery_address,
            o.billing_address,
            o.delivery_handover,
            o.delivery_note,
            o.delivery_type, o.courier_estimate, o.delivery_date::text AS delivery_date, o.delivery_choice,
            EXISTS (SELECT 1 FROM public.shop_fulfillment wf
                     WHERE wf.order_id = o.id AND wf.status IN ('with_driver', 'delivered', 'returning', 'returned', 'could_not_deliver', 'sent_by_courier')) AS with_driver,
            (EXISTS (SELECT 1 FROM public.shop_fulfillment df WHERE df.order_id = o.id)
             AND NOT EXISTS (SELECT 1 FROM public.shop_fulfillment df
                              WHERE df.order_id = o.id AND df.status NOT IN ('withdrawn', 'cant_supply', 'delivered'))) AS delivered,
            pay.status AS payment_status,
            pay.method_type, pay.method_brand, pay.method_last4,
            o.points_used, o.points_value_amount::text AS points_value_amount, pay.amount::text AS card_paid_amount
       FROM public."order" o
       JOIN public.customer c ON c.id = o.customer_id
  LEFT JOIN public.payment pay ON pay.order_id = o.id
      -- 129: a review order is not found here, so no order tool (refund, change day, cancel) can act on it.
      WHERE o.id = $1 AND ${realOrderSql("o")}`,
    [orderId],
  );
  return res.rows[0] ?? null;
}

export interface OrderItemRow {
  order_item_id: string;
  product_id: string;
  /** As sold. */
  variant_id: string;
  variant_label: string | null;
  variant_code: string | null;
  sku: string | null;
  product_name: string;
  unit_price_amount: string;
  quantity: number;
  line_subtotal_amount: string;
  shop_id: string;
  /** The variant's picture, else the product's main one (as the shop's pick list chooses it). */
  image_key: string | null;
}

export async function items(orderId: string): Promise<OrderItemRow[]> {
  const res = await query<OrderItemRow>(
    `SELECT oi.id AS order_item_id, oi.product_id, oi.product_name,
            oi.variant_id::text AS variant_id, oi.variant_label, oi.variant_code, oi.sku,
            oi.unit_price_amount::text, oi.quantity, oi.line_subtotal_amount::text, oi.shop_id,
            pm.storage_key AS image_key
       FROM public.order_item oi
  LEFT JOIN public.product_variant pv ON pv.id = oi.variant_id
  LEFT JOIN LATERAL (
      SELECT m.storage_key FROM public.product_media m
       WHERE m.product_id = oi.product_id AND (m.id = pv.media_id OR m.is_primary)
       ORDER BY (m.id = pv.media_id) DESC LIMIT 1
  ) pm ON true
      WHERE oi.order_id = $1
   ORDER BY oi.product_name, oi.variant_label NULLS FIRST`,
    [orderId],
  );
  return res.rows;
}

export interface PackageRow {
  fulfillment_id: string;
  /** Printed on its label. */
  package_code: string;
  shop_id: string;
  shop_name: string;
  status: string;
  item_count: number;
  subtotal_amount: string;
  delivered_by: "effy" | "courier";
  /** 135: when it was handed over at the door (its first `deliver` hand-over). */
  arrival_at: Date | null;
  /** Pilot fix 23: the latest proof at this package's door, if a driver captured one. */
  proof_method: "photo" | "signature" | "code" | "contactless" | null;
  proof_media_key: string | null;
  proof_at: Date | null;
  proof_driver: string | null;
  proof_note: string | null;
  /** 134: why this warehouse could not supply it (the order was then cancelled), and who said so. */
  cant_supply_reason: string | null;
  cant_supply_note: string | null;
  cant_supply_by: string | null;
  cant_supply_at: Date | null;
  /** 134: sent by courier, by hand. */
  courier_sent_at: Date | null;
  courier_tracking_url: string | null;
  /** 135: the driver who picked it up, while it is with a driver. */
  driver_name: string | null;
}


export async function packages(orderId: string): Promise<PackageRow[]> {
  const res = await query<PackageRow>(
    `SELECT sf.id AS fulfillment_id, sf.package_code, sf.shop_id, s.name AS shop_name, sf.status,
            sf.item_count, sf.subtotal_amount::text,
            o.delivery_type AS delivered_by,
            (SELECT min(h.recorded_at) FROM public.package_handover h
              WHERE h.shop_fulfillment_id = sf.id AND h.step = 'deliver') AS arrival_at,
            pf.method AS proof_method, pf.media_key AS proof_media_key, pf.captured_at AS proof_at,
            pf.driver_name AS proof_driver, pf.note AS proof_note,
            sf.cant_supply_reason, sf.cant_supply_note,
            (SELECT ss.name FROM public.shop_staff ss WHERE ss.id = sf.cant_supply_by_staff_id) AS cant_supply_by,
            (SELECT max(fe.occurred_at) FROM public.fulfillment_event fe
              WHERE fe.shop_fulfillment_id = sf.id AND fe.event_type = 'cant_supply') AS cant_supply_at,
            sf.courier_sent_at, sf.courier_tracking_url,
            CASE WHEN sf.status = 'with_driver' THEN
              (SELECT d.name FROM public.package_handover h JOIN public.driver d ON d.id = h.driver_id
                WHERE h.shop_fulfillment_id = sf.id AND h.step = 'pickup'
                ORDER BY h.recorded_at DESC LIMIT 1) END AS driver_name
       FROM public.shop_fulfillment sf
       JOIN public."order" o ON o.id = sf.order_id
       JOIN public.shop s ON s.id = sf.shop_id
  LEFT JOIN LATERAL (
         SELECT dp.method, dp.media_key, dp.captured_at, dp.note, d.name AS driver_name
           FROM public.route_stop rs
           JOIN public.delivery_proof dp ON dp.stop_id = rs.id
      LEFT JOIN public.driver d ON d.id = dp.captured_by_driver_id
          WHERE rs.order_id = sf.order_id AND rs.kind = 'drop'
            AND sf.status = 'delivered'
          ORDER BY dp.captured_at DESC LIMIT 1) pf ON true
      WHERE sf.order_id = $1
   ORDER BY s.name`,
    [orderId],
  );
  return res.rows;
}

export interface DeliveryRow {
  route_id: string | null;
  route_number: number | null;
  driver_name: string | null;
  run_time: string | null;
  attempts: number;
  attempts_limit: number;
  could_not_deliver_at: Date | null;
}

/** 135: the order's live route (else its latest), its failed drops and whether it could not be delivered. */
export async function deliveryOf(orderId: string): Promise<DeliveryRow> {
  const res = await query<DeliveryRow>(
    `SELECT r.id::text AS route_id, r.number AS route_number, d.name AS driver_name,
            to_char(dr.run_time, 'HH24:MI') AS run_time,
            (SELECT count(*)::int FROM public.delivery_attempt a WHERE a.order_id = o.id) AS attempts,
            COALESCE((SELECT attempts_limit FROM public.delivery_settings WHERE id = 1), 3) AS attempts_limit,
            o.could_not_deliver_at
       FROM public."order" o
  LEFT JOIN LATERAL (
         SELECT rs.route_id FROM public.route_stop rs JOIN public.route rr ON rr.id = rs.route_id
          WHERE rs.order_id = o.id AND rs.kind = 'drop'
          ORDER BY (rs.status IN ('pending', 'arrived')) DESC, rr.created_at DESC
          LIMIT 1) last ON TRUE
  LEFT JOIN public.route r ON r.id = last.route_id AND r.review_set IS NULL
  LEFT JOIN public.driver d ON d.id = r.driver_id
  LEFT JOIN public.delivery_run dr ON dr.id = r.run_id
      WHERE o.id = $1`,
    [orderId],
  );
  return res.rows[0] ?? { route_id: null, route_number: null, driver_name: null, run_time: null, attempts: 0, attempts_limit: 3, could_not_deliver_at: null };
}

export interface MilestoneRow {
  package_id: string;
  placed_at: Date | null;
  ready_at: Date | null;
  with_driver_at: Date | null;
  delivered_at: Date | null;
  sent_at: Date | null;
}

/**
 * When each package reached each step, from the records that already say so - nothing is stored for it. Bags are
 * handed over one by one: a step counts from its first bag. "Ready" is the latest, since picking can be reopened.
 */
export async function milestones(packageIds: string[]): Promise<MilestoneRow[]> {
  if (packageIds.length === 0) return [];
  // 134: every step is the package's own state change.
  const reached = (to: string, agg: "min" | "max" = "min") =>
    `(SELECT ${agg}(fe.occurred_at) FROM public.fulfillment_event fe
       WHERE fe.shop_fulfillment_id = sf.id AND fe.event_type = 'state_changed' AND fe.to_status = '${to}')`;
  const res = await query<MilestoneRow>(
    `SELECT sf.id::text AS package_id,
            o.placed_at,
            ${reached("ready_for_pickup", "max")} AS ready_at,
            ${reached("with_driver")} AS with_driver_at,
            ${reached("delivered")} AS delivered_at,
            sf.courier_sent_at AS sent_at
       FROM public.shop_fulfillment sf
       JOIN public."order" o ON o.id = sf.order_id
      WHERE sf.id = ANY($1::uuid[])`,
    [packageIds],
  );
  return res.rows;
}

/** The customer's paid orders, for the order page's Customer section. */
export async function paidOrderCount(customerId: string): Promise<number> {
  const res = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM public."order" o WHERE o.customer_id = $1 AND o.status = 'paid' AND ${realOrderSql("o")}`,
    [customerId],
  );
  return res.rows[0]?.n ?? 0;
}

export interface ParcelRow {
  package_id: string;
  parcel_id: string;
  parcel_code: string;
  seq: number;
  of: number;
  zone: string;
  voided: boolean;
  print_count: number;
  last_step: string | null;
}

/** Voided ones included, with print count and latest step. */
export async function parcels(packageIds: string[]): Promise<ParcelRow[]> {
  if (packageIds.length === 0) return [];
  const res = await query<ParcelRow>(
    `SELECT p.shop_fulfillment_id::text AS package_id, p.id::text AS parcel_id, p.parcel_code, p.seq, p.zone,
            p.voided_at IS NOT NULL AS voided,
            (SELECT count(*) FROM public.package_parcel l
              WHERE l.shop_fulfillment_id = p.shop_fulfillment_id AND l.voided_at IS NULL)::int AS of,
            (SELECT count(*) FROM public.label_print lp WHERE lp.parcel_id = p.id)::int AS print_count,
            (SELECT h.step FROM public.package_handover h WHERE h.parcel_id = p.id
              ORDER BY h.recorded_at DESC, h.id DESC LIMIT 1) AS last_step
       FROM public.package_parcel p
      WHERE p.shop_fulfillment_id = ANY($1::uuid[])
      ORDER BY p.shop_fulfillment_id, p.voided_at IS NOT NULL, p.seq, p.numbered_at`,
    [packageIds],
  );
  return res.rows;
}

/**
 * "Today" is the Melbourne date. Orders count from `placed_at`; refunds on the day issued, in
 * `COUNTED_REFUND_STATUSES`.
 */
export interface TodayRow {
  date: string;
  effy: string;
  courier: string;
  refunded_orders: string;
  refunded_amount: string;
}

export async function today(countedRefundStatuses: readonly string[]): Promise<TodayRow> {
  const res = await query<TodayRow>(
    `WITH day AS (SELECT (now() AT TIME ZONE '${OPERATING_TZ}')::date AS d)
     SELECT day.d::text AS date,
            (SELECT count(*) FROM public."order" o
              WHERE ${PLACED_ORDER_SQL("o")} AND ${realOrderSql("o")}
                AND o.delivery_type = 'effy'
                AND (o.placed_at AT TIME ZONE '${OPERATING_TZ}')::date = day.d)::text AS effy,
            (SELECT count(*) FROM public."order" o
              WHERE ${PLACED_ORDER_SQL("o")} AND ${realOrderSql("o")}
                AND o.delivery_type = 'courier'
                AND (o.placed_at AT TIME ZONE '${OPERATING_TZ}')::date = day.d)::text AS courier,
            (SELECT count(DISTINCT r.order_id) FROM public.refund r
              WHERE r.status = ANY($1::text[]) AND EXISTS (SELECT 1 FROM public."order" ro WHERE ro.id = r.order_id AND ${realOrderSql("ro")})
                AND (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date = day.d)::text AS refunded_orders,
            (SELECT COALESCE(sum(r.amount), 0) FROM public.refund r
              WHERE r.status = ANY($1::text[]) AND EXISTS (SELECT 1 FROM public."order" ro WHERE ro.id = r.order_id AND ${realOrderSql("ro")})
                AND (r.created_at AT TIME ZONE '${OPERATING_TZ}')::date = day.d)::text AS refunded_amount
       FROM day`,
    [countedRefundStatuses],
  );
  return res.rows[0]!;
}

// The back-office Overview (2026-11-05). "Today" is Effy's clock; "last week" is the same weekday seven days back.
const TZ = OPERATING_TZ;
const DAY0 = `date_trunc('day', now() AT TIME ZONE '${TZ}')`;
const at = (local: string) => `((${local}) AT TIME ZONE '${TZ}')`;
const PLACED = `${PLACED_ORDER_SQL("o")} AND ${realOrderSql("o")}`;

export interface TodayFiguresRow {
  cancelled: string;
  sales: string;
  last_week_date: string;
  last_week_orders: string;
  last_week_sales: string;
}

/** Today's cancelled and sales, and last week's figures up to the same time of day. */
export async function todayFigures(): Promise<TodayFiguresRow> {
  const res = await query<TodayFiguresRow>(
    `SELECT (SELECT count(*) FROM public."order" o
              WHERE ${PLACED} AND o.status = 'canceled' AND o.placed_at >= ${at(DAY0)})::text AS cancelled,
            (SELECT COALESCE(sum(o.grand_total_amount), 0) FROM public."order" o
              WHERE ${PLACED} AND o.status = 'paid' AND o.placed_at >= ${at(DAY0)})::text AS sales,
            (${DAY0} - interval '7 days')::date::text AS last_week_date,
            (SELECT count(*) FROM public."order" o
              WHERE ${PLACED} AND o.placed_at >= ${at(`${DAY0} - interval '7 days'`)}
                AND o.placed_at <= now() - interval '7 days')::text AS last_week_orders,
            (SELECT COALESCE(sum(o.grand_total_amount), 0) FROM public."order" o
              WHERE ${PLACED} AND o.status = 'paid' AND o.placed_at >= ${at(`${DAY0} - interval '7 days'`)}
                AND o.placed_at <= now() - interval '7 days')::text AS last_week_sales`,
  );
  return res.rows[0]!;
}

export interface HourRow {
  hour: number;
  today: boolean;
  orders: string;
  sales: string;
}

/** Orders and sales per local hour, today and the whole of the same weekday last week. */
export async function todayHours(): Promise<HourRow[]> {
  const res = await query<HourRow>(
    `SELECT EXTRACT(HOUR FROM o.placed_at AT TIME ZONE '${TZ}')::int AS hour,
            (o.placed_at >= ${at(DAY0)}) AS today,
            count(*)::text AS orders,
            COALESCE(sum(o.grand_total_amount) FILTER (WHERE o.status = 'paid'), 0)::text AS sales
       FROM public."order" o
      WHERE ${PLACED}
        AND (o.placed_at >= ${at(DAY0)}
             OR (o.placed_at >= ${at(`${DAY0} - interval '7 days'`)} AND o.placed_at < ${at(`${DAY0} - interval '6 days'`)}))
      GROUP BY 1, 2`,
  );
  return res.rows;
}

/**
 * The packages on today's board: Effy packages for today's delivery day, and courier packages still at a warehouse
 * (or sent by courier today). Their words come from `packageStatuses`, never from here.
 */
export async function boardPackages(): Promise<{ id: string; delivered_by: "effy" | "courier" }[]> {
  const res = await query<{ id: string; delivered_by: "effy" | "courier" }>(
    `SELECT sf.id::text AS id, o.delivery_type AS delivered_by
       FROM public.shop_fulfillment sf
       JOIN public."order" o ON o.id = sf.order_id
      WHERE o.status IN ('paid', 'canceled')
        AND ${realOrderSql("o")}
        AND (
          (o.delivery_type = 'effy' AND o.delivery_date = (${DAY0})::date)
          OR (o.delivery_type = 'courier'
            AND ((sf.status = 'sent_by_courier' AND sf.courier_sent_at >= ${at(DAY0)})
                 OR (o.status = 'paid' AND ${STILL_ON_ITS_WAY("sf")})))
        )`,
  );
  return res.rows;
}
