// The rollup job: drain the dirty queue and recompute those buckets from source, never increment (a
// refund can be rejected thirty days later, so figures move backwards). Recomputing is idempotent. The
// dirty table is the queue; what is monitored is the age of its oldest row.
import { OPERATING_TZ } from "@effy/shared-types";
import { query, withTransaction } from "@effy/edge-shared";
import { realOrderSql } from "@effy/edge-shared/review";

/** Bounded so a backlog drains steadily instead of in one long lock. */
export const CLAIM_LIMIT = 500;

export interface RollupResult {
  buckets: number;
  shops: number;
  /** The backlog-age alarm's input. */
  oldestBacklogMs: number;
}

interface DirtyRow {
  shop_id: string;
  bucket_start: Date;
  marked_at: Date;
  timezone: string;
}

/** `FOR UPDATE SKIP LOCKED`, so overlapping runs never fight; the worst case is wasted work. */
const CLAIM = `
SELECT d.shop_id::text, d.bucket_start, d.marked_at, s.timezone
  FROM public.insights_dirty d
  JOIN public.shop s ON s.id = d.shop_id
 ORDER BY d.marked_at
 LIMIT $1
   FOR UPDATE OF d SKIP LOCKED
`;

/**
 * Recomputes every claimed bucket for one shop in one statement, for the hours in `$2`:
 *  • gross_goods / orders / units: this shop's lines on orders paid in the bucket (`canceled` counts:
 *  it was paid, and its money returns as a refund).
 *  • refunds: issued in the bucket and attributed to this shop. An item refund is the sum of its
 *  lines; a cancellation is the shop's goods on the order less what was already refunded, floored at
 *  zero. Goodwill and external refunds are never a shop's. Only `submitted` and `succeeded` count.
 *  • cant_supply / cancelled: from the append-only `fulfillment_event`, not the overwritten status.
 */
const RECOMPUTE = `
INSERT INTO public.shop_sales_hour AS t (
  shop_id, bucket_start, gross_goods, refunds, refunded_orders, orders, units,
  cant_supply, cant_supply_units, cancelled,
  finished_orders, finished_units_ordered, finished_units_supplied, ready_orders, ready_seconds, ready_spread,
  effy_orders, courier_orders, returning_orders, size_spread,
  computed_at)
SELECT $1::uuid,
       b.bucket_start,
       COALESCE(sales.gross, 0),
       COALESCE(ref.amount, 0),
       COALESCE(ref.orders, 0),
       COALESCE(sales.orders, 0),
       COALESCE(sales.units, 0),
       COALESCE(ev.cant_supply, 0),
       COALESCE(ev.cant_supply_units, 0),
       COALESCE(ev.cancelled, 0),
       COALESCE(q.finished_orders, 0),
       COALESCE(q.units_ordered, 0),
       COALESCE(q.units_supplied, 0),
       COALESCE(q.ready_orders, 0),
       COALESCE(q.ready_seconds, 0),
       q.ready_spread,
       COALESCE(mix.effy_orders, 0),
       COALESCE(mix.courier_orders, 0),
       COALESCE(mix.returning_orders, 0),
       COALESCE(mix.size_spread, '{0,0,0,0,0}'),
       now()
  FROM unnest($2::timestamptz[]) AS b(bucket_start)
  LEFT JOIN LATERAL (
    -- ⚠ a shop's sales are what the SHOP is owed — its own prices — not what customers paid.
    SELECT SUM(oi.shop_line_subtotal_amount) AS gross,
           SUM(oi.quantity)::int        AS units,
           COUNT(DISTINCT sf.id)::int   AS orders
      FROM public."order" o
      JOIN public.order_item oi ON oi.order_id = o.id AND oi.shop_id = $1::uuid
      JOIN public.shop_fulfillment sf ON sf.order_id = o.id AND sf.shop_id = $1::uuid
     WHERE o.status IN ('paid', 'canceled') AND ${realOrderSql("o")}
       AND public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) = b.bucket_start
  ) sales ON true
  LEFT JOIN LATERAL (
    SELECT SUM(share.amount) AS amount, COUNT(DISTINCT share.order_id)::int AS orders
      FROM (
        SELECT r.order_id,
               CASE WHEN r.kind = 'cancellation'
                    THEN GREATEST(0, (
                           SELECT COALESCE(SUM(oi.shop_line_subtotal_amount), 0)
                             FROM public.order_item oi
                            WHERE oi.order_id = r.order_id AND oi.shop_id = $1::uuid
                         ) - (
                           -- What was already refunded from this shop's goods, AT THE SHOP'S
                           -- PRICE. refund_line.amount is customer money (what went back to the
                           -- card); the shop's share of it is the units times its own unit price.
                           SELECT COALESCE(SUM(rl2.quantity * COALESCE(oi2.shop_unit_price_amount, oi2.unit_price_amount)), 0)
                             FROM public.refund_line rl2
                             JOIN public.refund r2 ON r2.id = rl2.refund_id
                             JOIN public.order_item oi2 ON oi2.id = rl2.order_item_id
                            WHERE r2.order_id = r.order_id
                              AND oi2.shop_id = $1::uuid
                              AND r2.status IN ('submitted', 'succeeded', 'held')
                         ))
                    ELSE (
                           SELECT COALESCE(SUM(rl.quantity * COALESCE(oi3.shop_unit_price_amount, oi3.unit_price_amount)), 0)
                             FROM public.refund_line rl
                             JOIN public.order_item oi3 ON oi3.id = rl.order_item_id
                            WHERE rl.refund_id = r.id AND oi3.shop_id = $1::uuid
                         )
               END AS amount
          FROM public.refund r
         WHERE r.status IN ('submitted', 'succeeded', 'held')
           AND r.kind IN ('item', 'cancellation')
           AND public.shop_local_hour(r.created_at, $3) = b.bucket_start
      ) share
     WHERE share.amount > 0
  ) ref ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE fe.to_status = 'unfulfillable')::int AS cant_supply,
           COUNT(*) FILTER (WHERE fe.to_status = 'withdrawn')::int     AS cancelled,
           COALESCE(SUM(
             CASE WHEN fe.to_status = 'unfulfillable'
                  THEN (SELECT COALESCE(SUM(fi.unavailable_quantity), 0)
                          FROM public.fulfillment_item fi
                         WHERE fi.shop_fulfillment_id = fe.shop_fulfillment_id)
                  ELSE 0 END), 0)::int AS cant_supply_units
      FROM public.fulfillment_event fe
      JOIN public.shop_fulfillment sf ON sf.id = fe.shop_fulfillment_id AND sf.shop_id = $1::uuid
     WHERE fe.to_status IN ('unfulfillable', 'withdrawn')
       AND public.shop_local_hour(fe.occurred_at, $3) = b.bucket_start
  ) ev ON true
  LEFT JOIN LATERAL (
    -- 099 quality: the portions that FINISHED in the bucket — at their first ready_for_pickup or their
    -- unfulfillable event, whichever came first (reopened picking is not counted twice). A portion the
    -- customer cancelled never counts. Supplied units are what went in the bag.
    SELECT COUNT(*)::int                                                         AS finished_orders,
           COALESCE(SUM(f.ordered), 0)::int                                      AS units_ordered,
           COALESCE(SUM(f.supplied), 0)::int                                     AS units_supplied,
           COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup')::int         AS ready_orders,
           COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (f.occurred_at - f.paid_at))))
                    FILTER (WHERE f.to_status = 'ready_for_pickup'), 0)::bigint AS ready_seconds,
           ARRAY[
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited < interval '10 minutes'),
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited >= interval '10 minutes' AND f.waited < interval '20 minutes'),
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited >= interval '20 minutes' AND f.waited < interval '30 minutes'),
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited >= interval '30 minutes' AND f.waited < interval '40 minutes'),
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited >= interval '40 minutes' AND f.waited < interval '60 minutes'),
             COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup' AND f.waited >= interval '60 minutes')
           ]::integer[] AS ready_spread
      FROM (
        SELECT fe.to_status,
               fe.occurred_at,
               COALESCE(o.placed_at, o.created_at) AS paid_at,
               fe.occurred_at - COALESCE(o.placed_at, o.created_at) AS waited,
               (SELECT COALESCE(SUM(fi.ordered_quantity), 0)
                  FROM public.fulfillment_item fi WHERE fi.shop_fulfillment_id = sf.id) AS ordered,
               (SELECT COALESCE(SUM(fi.gathered_quantity), 0)
                  FROM public.fulfillment_item fi WHERE fi.shop_fulfillment_id = sf.id) AS supplied
          FROM public.fulfillment_event fe
          JOIN public.shop_fulfillment sf ON sf.id = fe.shop_fulfillment_id AND sf.shop_id = $1::uuid
          JOIN public."order" o ON o.id = sf.order_id
         WHERE fe.event_type = 'state_changed'
           AND fe.to_status IN ('ready_for_pickup', 'unfulfillable')
           AND sf.status <> 'withdrawn'
           AND public.shop_local_hour(fe.occurred_at, $3) = b.bucket_start
           AND NOT EXISTS (
                 SELECT 1 FROM public.fulfillment_event e2
                  WHERE e2.shop_fulfillment_id = fe.shop_fulfillment_id
                    AND e2.event_type = 'state_changed'
                    AND e2.to_status IN ('ready_for_pickup', 'unfulfillable')
                    AND (e2.occurred_at < fe.occurred_at OR (e2.occurred_at = fe.occurred_at AND e2.id < fe.id)))
      ) f
  ) q ON true
  LEFT JOIN LATERAL (
    -- The bucket's orders by who takes them, whether the customer had bought this shop's goods before (counted,
    -- never named), and how many of this shop's units each held.
    SELECT COUNT(*) FILTER (WHERE x.delivery_type = 'effy')::int    AS effy_orders,
           COUNT(*) FILTER (WHERE x.delivery_type = 'courier')::int AS courier_orders,
           COUNT(*) FILTER (WHERE x.returning)::int                 AS returning_orders,
           ARRAY[
             COUNT(*) FILTER (WHERE x.units <= 2),
             COUNT(*) FILTER (WHERE x.units BETWEEN 3 AND 5),
             COUNT(*) FILTER (WHERE x.units BETWEEN 6 AND 10),
             COUNT(*) FILTER (WHERE x.units BETWEEN 11 AND 20),
             COUNT(*) FILTER (WHERE x.units > 20)
           ]::integer[] AS size_spread
      FROM (
        SELECT o.delivery_type,
               (SELECT COALESCE(SUM(oi.quantity), 0)
                  FROM public.order_item oi WHERE oi.order_id = o.id AND oi.shop_id = $1::uuid) AS units,
               EXISTS (
                 SELECT 1
                   FROM public."order" o2
                   JOIN public.order_item oi2 ON oi2.order_id = o2.id AND oi2.shop_id = $1::uuid
                  WHERE o2.customer_id = o.customer_id
                    AND o2.id <> o.id
                    AND o2.status IN ('paid', 'canceled') AND ${realOrderSql("o2")}
                    AND COALESCE(o2.placed_at, o2.created_at) < COALESCE(o.placed_at, o.created_at)) AS returning
          FROM public."order" o
         WHERE o.status IN ('paid', 'canceled') AND ${realOrderSql("o")}
           AND EXISTS (SELECT 1 FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.shop_id = $1::uuid)
           AND public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) = b.bucket_start
      ) x
  ) mix ON true
ON CONFLICT (shop_id, bucket_start) DO UPDATE SET
  gross_goods       = EXCLUDED.gross_goods,
  refunds           = EXCLUDED.refunds,
  refunded_orders   = EXCLUDED.refunded_orders,
  orders            = EXCLUDED.orders,
  units             = EXCLUDED.units,
  cant_supply       = EXCLUDED.cant_supply,
  cant_supply_units = EXCLUDED.cant_supply_units,
  cancelled         = EXCLUDED.cancelled,
  finished_orders         = EXCLUDED.finished_orders,
  finished_units_ordered  = EXCLUDED.finished_units_ordered,
  finished_units_supplied = EXCLUDED.finished_units_supplied,
  ready_orders            = EXCLUDED.ready_orders,
  ready_seconds           = EXCLUDED.ready_seconds,
  ready_spread            = EXCLUDED.ready_spread,
  effy_orders       = EXCLUDED.effy_orders,
  courier_orders    = EXCLUDED.courier_orders,
  returning_orders  = EXCLUDED.returning_orders,
  size_spread       = EXCLUDED.size_spread,
  computed_at       = EXCLUDED.computed_at
`;

/**
 * The local dates a recompute touches: each hour's own, and the day before. An order sold last night and short-picked
 * this morning dirties this morning's hour, and what could not be supplied is kept on the day it sold.
 */
const TOUCHED_DAYS = `
SELECT DISTINCT d.local_date
  FROM unnest($2::timestamptz[]) AS b(bucket_start)
 CROSS JOIN LATERAL (VALUES ((b.bucket_start AT TIME ZONE $3)::date), ((b.bucket_start AT TIME ZONE $3)::date - 1)) AS d(local_date)
`;

/**
 * Wipes the product rows for the local dates being recomputed, so a product can drop out of a day. A
 * separate statement: as a CTE on the INSERT, both share a snapshot and the insert hits the pkey.
 */
const WIPE_PRODUCTS = `
DELETE FROM public.shop_product_sales_day p
 USING (${TOUCHED_DAYS}) d
 WHERE p.shop_id = $1::uuid AND p.local_date = d.local_date
`;

/** For the local dates the recomputed hours fall in. */
const RECOMPUTE_PRODUCTS = `
WITH days AS (${TOUCHED_DAYS})
INSERT INTO public.shop_product_sales_day (shop_id, local_date, product_id, units, gross_goods, unavailable_units)
SELECT $1::uuid,
       (public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) AT TIME ZONE $3)::date,
       oi.product_id,
       SUM(oi.quantity)::int,
       SUM(oi.shop_line_subtotal_amount),
       COALESCE(SUM(fi.unavailable_quantity), 0)::int
  FROM public."order" o
  JOIN public.order_item oi ON oi.order_id = o.id AND oi.shop_id = $1::uuid
  LEFT JOIN public.fulfillment_item fi ON fi.order_item_id = oi.id
 WHERE o.status IN ('paid', 'canceled') AND ${realOrderSql("o")}
   AND (public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) AT TIME ZONE $3)::date
       IN (SELECT local_date FROM days)
 GROUP BY 2, 3
`;

/**
 * Each Effy collection run that came to this shop on the touched days: the packages its driver came for, and those
 * that were ready (anything but `not_available`). Wiped first, so a run cancelled since drops out.
 */
const WIPE_RUNS = `
DELETE FROM public.shop_run_figures r
 USING (${TOUCHED_DAYS}) d
 WHERE r.shop_id = $1::uuid AND (r.run_at AT TIME ZONE $3)::date = d.local_date
`;

const RECOMPUTE_RUNS = `
WITH days AS (${TOUCHED_DAYS})
INSERT INTO public.shop_run_figures (shop_id, run_at, due, ready, computed_at)
SELECT $1::uuid,
       dr.deadline_at,
       COUNT(*)::int,
       COUNT(*) FILTER (WHERE rp.state <> 'not_available')::int,
       now()
  FROM public.round_stop rs
  JOIN public.driver_round dr ON dr.id = rs.round_id
  JOIN public.round_package rp ON rp.stop_id = rs.id
 WHERE rs.kind = 'shop_pickup'
   AND rs.shop_id = $1::uuid
   AND rs.status = 'done'
   AND dr.kind = 'collection'
   AND dr.status <> 'cancelled'
   AND rp.state <> 'assigned'
   AND (dr.deadline_at AT TIME ZONE $3)::date IN (SELECT local_date FROM days)
 GROUP BY dr.deadline_at
`;

/**
 * Who finished the touched days' portions: the colleague who moved each to picking first. A portion nobody started on
 * the console (moved straight to ready) has no picker and is not counted here.
 */
const WIPE_PICKERS = `
DELETE FROM public.shop_picker_day p
 USING (${TOUCHED_DAYS}) d
 WHERE p.shop_id = $1::uuid AND p.local_date = d.local_date
`;

const RECOMPUTE_PICKERS = `
WITH days AS (${TOUCHED_DAYS}),
finished AS (
  SELECT fe.to_status,
         (fe.occurred_at AT TIME ZONE $3)::date AS local_date,
         GREATEST(0, EXTRACT(EPOCH FROM (fe.occurred_at - COALESCE(o.placed_at, o.created_at)))) AS seconds,
         (SELECT pe.actor_staff_id
            FROM public.fulfillment_event pe
           WHERE pe.shop_fulfillment_id = sf.id
             AND pe.event_type = 'state_changed'
             AND pe.to_status = 'picking'
             AND pe.actor_staff_id IS NOT NULL
           ORDER BY pe.occurred_at, pe.id
           LIMIT 1) AS staff_id,
         (SELECT COALESCE(SUM(fi.unavailable_quantity), 0)
            FROM public.fulfillment_item fi WHERE fi.shop_fulfillment_id = sf.id) AS cant_units
    FROM public.fulfillment_event fe
    JOIN public.shop_fulfillment sf ON sf.id = fe.shop_fulfillment_id AND sf.shop_id = $1::uuid
    JOIN public."order" o ON o.id = sf.order_id
   WHERE fe.event_type = 'state_changed'
     AND fe.to_status IN ('ready_for_pickup', 'unfulfillable')
     AND sf.status <> 'withdrawn'
     AND (fe.occurred_at AT TIME ZONE $3)::date IN (SELECT local_date FROM days)
     AND NOT EXISTS (
           SELECT 1 FROM public.fulfillment_event e2
            WHERE e2.shop_fulfillment_id = fe.shop_fulfillment_id
              AND e2.event_type = 'state_changed'
              AND e2.to_status IN ('ready_for_pickup', 'unfulfillable')
              AND (e2.occurred_at < fe.occurred_at OR (e2.occurred_at = fe.occurred_at AND e2.id < fe.id)))
)
INSERT INTO public.shop_picker_day (shop_id, local_date, staff_id, orders, ready_orders, ready_seconds, cant_units)
SELECT $1::uuid,
       f.local_date,
       f.staff_id,
       COUNT(*)::int,
       COUNT(*) FILTER (WHERE f.to_status = 'ready_for_pickup')::int,
       COALESCE(SUM(f.seconds) FILTER (WHERE f.to_status = 'ready_for_pickup'), 0)::bigint,
       COALESCE(SUM(f.cant_units), 0)::int
  FROM finished f
 WHERE f.staff_id IS NOT NULL
 GROUP BY f.local_date, f.staff_id
`;

/** Pairs of this shop's products in the same order, by the day it was paid. */
const WIPE_PAIRS = `
DELETE FROM public.shop_product_pair_day p
 USING (${TOUCHED_DAYS}) d
 WHERE p.shop_id = $1::uuid AND p.local_date = d.local_date
`;

const RECOMPUTE_PAIRS = `
WITH days AS (${TOUCHED_DAYS}),
lines AS (
  SELECT DISTINCT o.id AS order_id,
         oi.product_id,
         (public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) AT TIME ZONE $3)::date AS local_date
    FROM public."order" o
    JOIN public.order_item oi ON oi.order_id = o.id AND oi.shop_id = $1::uuid
   WHERE o.status IN ('paid', 'canceled') AND ${realOrderSql("o")}
     AND (public.shop_local_hour(COALESCE(o.placed_at, o.created_at), $3) AT TIME ZONE $3)::date
         IN (SELECT local_date FROM days)
)
INSERT INTO public.shop_product_pair_day (shop_id, local_date, product_a, product_b, orders)
SELECT $1::uuid, a.local_date, a.product_id, b.product_id, COUNT(*)::int
  FROM lines a
  JOIN lines b ON b.order_id = a.order_id AND a.product_id < b.product_id
 GROUP BY a.local_date, a.product_id, b.product_id
`;

const CLEAR_CLAIMED = `
DELETE FROM public.insights_dirty
 WHERE shop_id = $1::uuid AND bucket_start = ANY($2::timestamptz[])
`;

const TOUCH_STATE = `
INSERT INTO public.insights_state (shop_id, timezone, computed_at)
VALUES ($1::uuid, $2, now())
ON CONFLICT (shop_id) DO UPDATE SET timezone = EXCLUDED.timezone, computed_at = EXCLUDED.computed_at
`;

/** Claim, recompute, clear and advance the watermark in one transaction, or a correction could be lost. */
export async function runRollup(limit = CLAIM_LIMIT): Promise<RollupResult> {
  return withTransaction(async (tx) => {
    const claimed = await tx.query<DirtyRow>(CLAIM, [limit]);
    if (claimed.rows.length === 0) {
      return { buckets: 0, shops: 0, oldestBacklogMs: 0 };
    }

    const byShop = new Map<string, { timezone: string; buckets: Date[] }>();
    let oldest = claimed.rows[0]!.marked_at;
    for (const row of claimed.rows) {
      const entry = byShop.get(row.shop_id) ?? { timezone: row.timezone, buckets: [] };
      entry.buckets.push(row.bucket_start);
      byShop.set(row.shop_id, entry);
      if (row.marked_at < oldest) oldest = row.marked_at;
    }

    for (const [shopId, { timezone, buckets }] of byShop) {
      await tx.query(RECOMPUTE, [shopId, buckets, timezone]);
      await tx.query(WIPE_PRODUCTS, [shopId, buckets, timezone]);
      await tx.query(RECOMPUTE_PRODUCTS, [shopId, buckets, timezone]);
      for (const sql of [WIPE_RUNS, RECOMPUTE_RUNS, WIPE_PICKERS, RECOMPUTE_PICKERS, WIPE_PAIRS, RECOMPUTE_PAIRS]) {
        await tx.query(sql, [shopId, buckets, timezone]);
      }
      await tx.query(CLEAR_CLAIMED, [shopId, buckets]);
      await tx.query(TOUCH_STATE, [shopId, timezone]);
    }

    return {
      buckets: claimed.rows.length,
      shops: byShop.size,
      oldestBacklogMs: Date.now() - oldest.getTime(),
    };
  });
}

/**
 * A shop's zone is the platform's: nothing else sets `shop.timezone`, and the triggers that bucket a shop's
 * figures read it there. Runs every minute, so a changed zone needs no step of its own; the nightly reconcile
 * then rebuilds the buckets it moved.
 */
export async function followOperatingZone(): Promise<number> {
  const res = await query(`UPDATE public.shop SET timezone = $1 WHERE timezone <> $1`, [OPERATING_TZ]);
  return res.rowCount ?? 0;
}

/** Keeps the current hour fresh, so "nothing sold since" is distinguishable from "figures stopped". */
export async function markCurrentHours(): Promise<number> {
  const res = await query(
    `INSERT INTO public.insights_dirty (shop_id, bucket_start)
     SELECT s.id, public.shop_local_hour(now(), s.timezone)
       FROM public.shop s
      WHERE s.status = 'active'
        AND EXISTS (
              SELECT 1 FROM public.order_item oi
                JOIN public."order" o ON o.id = oi.order_id
               WHERE oi.shop_id = s.id
                 AND o.status IN ('paid','canceled') AND ${realOrderSql("o")}
                 AND COALESCE(o.placed_at, o.created_at) >= now() - interval '1 hour')
     ON CONFLICT DO NOTHING`,
    [],
  );
  return res.rowCount ?? 0;
}
