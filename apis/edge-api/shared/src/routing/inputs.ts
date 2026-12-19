// What a run plans with (135, research R5/R6): the run's complete orders (locked), the warehouses they need, the
// drivers available and where each starts, and the routing settings. Read inside the planning transaction.

import { OPERATING_TZ } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { realDriverSql } from "../review/sql";
import type { PlanDriver, PlanOrder, PlanSettings, PlanWarehouse, Point, StartKind } from "./types";

/** A package still in its warehouse and ready to go (B's states): an order goes on a route only when every one is. */
export const PACKED_IN_WAREHOUSE = ["ready_for_pickup", "returned"] as const;
/** A package that is no longer coming (the order is cancelled or it went another way). */
export const NOT_COMING = ["cant_supply", "withdrawn"] as const;
/** A package still being prepared: its order waits for the rest. */
export const STILL_PACKING = ["pending", "received", "picking"] as const;

export interface RoutingSettings extends PlanSettings {
  quarters: Point | null;
  exceptionsAlertThreshold: number;
  locationFreshMinutes: number;
  attemptsLimit: number;
  runTimes: string[];
  vehicleCheckRequired: boolean;
}

export async function loadRoutingSettings(tx: Queryable): Promise<RoutingSettings | null> {
  const r = (
    await tx.query<{
      road_factor: string; average_speed_kmh: string; minutes_per_pickup: string; minutes_per_drop: string;
      max_stops_per_route: number; balance_weight: string; quarters_latitude: string | null; quarters_longitude: string | null;
      exceptions_alert_threshold: number; location_fresh_minutes: number; attempts_limit: number; run_times: string[];
      vehicle_check_required: boolean;
    }>(
      `SELECT road_factor::text, average_speed_kmh::text, minutes_per_pickup::text, minutes_per_drop::text,
              max_stops_per_route, balance_weight::text, quarters_latitude::text, quarters_longitude::text,
              exceptions_alert_threshold, location_fresh_minutes, attempts_limit,
              ARRAY(SELECT to_char(t, 'HH24:MI') FROM unnest(run_times) t ORDER BY t) AS run_times,
              vehicle_check_required
         FROM public.delivery_settings WHERE id = 1`,
    )
  ).rows[0];
  if (!r) return null;
  return {
    roadFactor: Number(r.road_factor),
    speedKmh: Number(r.average_speed_kmh),
    minutesPerPickup: Number(r.minutes_per_pickup),
    minutesPerDrop: Number(r.minutes_per_drop),
    maxStops: r.max_stops_per_route,
    balanceWeight: Number(r.balance_weight),
    quarters: r.quarters_latitude !== null && r.quarters_longitude !== null ? { lat: Number(r.quarters_latitude), lng: Number(r.quarters_longitude) } : null,
    exceptionsAlertThreshold: r.exceptions_alert_threshold,
    locationFreshMinutes: r.location_fresh_minutes,
    attemptsLimit: r.attempts_limit,
    runTimes: r.run_times,
    vehicleCheckRequired: r.vehicle_check_required,
  };
}

/** An order the run cannot place yet, and the warehouses still packing it. */
export interface WaitingForRest {
  orderId: string;
  stillPacking: string[];
}

export interface RunOrders {
  complete: PlanOrder[];
  waitingForRest: WaitingForRest[];
}

/**
 * Orders for the run's day (research R5): Effy, paid, real, not could-not-deliver, not on a live drop. Complete = every
 * package still coming is packed in its warehouse; any still preparing → waiting for the rest. Orders already with a
 * driver or on the way back are not the run's. Locked `FOR UPDATE SKIP LOCKED` - one being cancelled this instant waits
 * for the next run.
 */
export async function loadRunOrders(tx: Queryable, runDate: string): Promise<RunOrders> {
  const rows = (
    await tx.query<{
      id: string; number: string; postcode: string; lat: string | null; lng: string | null; grams: string;
      chilled: boolean; frozen: boolean; statuses: string[]; shop_ids: string[]; packing_names: string[];
    }>(
      `WITH o AS (
         SELECT o.id, o.order_number, btrim(o.delivery_address ->> 'postalCode') AS postcode
           FROM public."order" o
          WHERE o.delivery_type = 'effy' AND o.status = 'paid' AND o.review IS NULL AND o.delivery_date = $1::date
            AND o.could_not_deliver_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM public.route_stop rs
                             WHERE rs.order_id = o.id AND rs.kind = 'drop' AND rs.status IN ('pending', 'arrived'))
          ORDER BY o.id
          FOR UPDATE OF o SKIP LOCKED
       )
       SELECT o.id::text, o.order_number AS number, COALESCE(o.postcode, '') AS postcode,
              pp.latitude::text AS lat, pp.longitude::text AS lng,
              COALESCE((SELECT sum(oi.quantity * COALESCE(v.weight_grams, 0))
                          FROM public.order_item oi
                          JOIN public.shop_fulfillment sf ON sf.order_id = oi.order_id AND sf.shop_id = oi.shop_id
                          LEFT JOIN public.product_variant v ON v.id = oi.variant_id
                         WHERE oi.order_id = o.id AND sf.status <> ALL($2::text[])), 0)::text AS grams,
              EXISTS (SELECT 1 FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                       WHERE sf.order_id = o.id AND p.voided_at IS NULL AND p.zone = 'chilled' AND sf.status <> ALL($2::text[])) AS chilled,
              EXISTS (SELECT 1 FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                       WHERE sf.order_id = o.id AND p.voided_at IS NULL AND p.zone = 'frozen' AND sf.status <> ALL($2::text[])) AS frozen,
              ARRAY(SELECT sf.status FROM public.shop_fulfillment sf WHERE sf.order_id = o.id AND sf.status <> ALL($2::text[])) AS statuses,
              ARRAY(SELECT sf.shop_id::text FROM public.shop_fulfillment sf
                     WHERE sf.order_id = o.id AND sf.status <> ALL($2::text[]) ORDER BY sf.shop_id) AS shop_ids,
              ARRAY(SELECT s.name FROM public.shop_fulfillment sf JOIN public.shop s ON s.id = sf.shop_id
                     WHERE sf.order_id = o.id AND sf.status = ANY($3::text[]) ORDER BY s.name) AS packing_names
         FROM o
         LEFT JOIN LATERAL public.postcode_point(o.postcode) pp ON TRUE`,
      [runDate, [...NOT_COMING], [...STILL_PACKING]],
    )
  ).rows;
  const complete: PlanOrder[] = [];
  const waitingForRest: WaitingForRest[] = [];
  for (const r of rows) {
    if (r.statuses.length === 0) continue;
    if (r.statuses.every((s) => (PACKED_IN_WAREHOUSE as readonly string[]).includes(s))) {
      complete.push({
        id: r.id,
        number: r.number,
        postcode: r.postcode,
        point: r.lat !== null && r.lng !== null ? { lat: Number(r.lat), lng: Number(r.lng) } : null,
        grams: Number(r.grams),
        chilled: r.chilled,
        frozen: r.frozen,
        warehouseIds: r.shop_ids,
      });
    } else if (r.statuses.some((s) => (STILL_PACKING as readonly string[]).includes(s))) {
      waitingForRest.push({ orderId: r.id, stillPacking: r.packing_names });
    }
  }
  return { complete, waitingForRest };
}

/** The warehouses' own points (134: required while active). */
export async function loadWarehouses(tx: Queryable, ids: readonly string[]): Promise<PlanWarehouse[]> {
  if (ids.length === 0) return [];
  const rows = (
    await tx.query<{ id: string; lat: string; lng: string }>(
      `SELECT id::text, latitude::text AS lat, longitude::text AS lng FROM public.shop
        WHERE id = ANY($1::uuid[]) AND latitude IS NOT NULL ORDER BY id`,
      [ids],
    )
  ).rows;
  return rows.map((r) => ({ id: r.id, point: { lat: Number(r.lat), lng: Number(r.lng) } }));
}

/** Why an on-duty driver is not available (research R6), or `available`. */
export type Availability = "available" | "no_van" | "van_payload_missing" | "vehicle_check" | "on_route";

export interface DriverRow {
  id: string;
  sub: string;
  name: string;
  why: Availability;
  vanId: string | null;
  payloadGrams: number;
  chilled: boolean;
  frozen: boolean;
  shiftMinutesLeft: number | null;
  /** A location reported within the freshness limit. */
  fresh: Point | null;
  /** The point of the last stop they finished, if any. */
  lastStop: Point | null;
  /** They have had a route today (a finished or ended one). */
  routedToday: boolean;
}

/**
 * Every real, active, on-duty driver and whether they can take a route now (research R6): a van held, active, with a
 * payload; the day's vehicle check cleared when required; no live route. With where they would start from.
 */
export async function loadOnDutyDrivers(tx: Queryable, now: Date, runDate: string, freshMinutes: number): Promise<DriverRow[]> {
  const today = `($1::timestamptz AT TIME ZONE '${OPERATING_TZ}')::date`;
  const rows = (
    await tx.query<{
      id: string; sub: string; name: string; van_id: string | null; van_status: string | null; payload_kg: number | null;
      chilled: boolean | null; frozen: boolean | null; check_required: boolean; check_ok: boolean; live_route: boolean;
      shift_left: number | null; fresh_lat: string | null; fresh_lng: string | null; last_lat: string | null; last_lng: string | null;
      routed_today: boolean;
    }>(
      `SELECT d.id::text, d.cognito_sub AS sub, d.name,
              v.id::text AS van_id, v.status AS van_status, v.payload_kg, v.can_carry_chilled AS chilled, v.can_carry_frozen AS frozen,
              COALESCE((SELECT vehicle_check_required FROM public.delivery_settings WHERE id = 1), false) AS check_required,
              (v.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.vehicle_check vc
                                             WHERE vc.driver_id = d.id AND vc.vehicle_id = v.id AND vc.local_date = ${today}
                                               AND (NOT vc.unsafe OR vc.cleared_at IS NOT NULL))) AS check_ok,
              EXISTS (SELECT 1 FROM public.route r WHERE r.driver_id = d.id AND r.status IN ('planned', 'started')) AS live_route,
              CASE WHEN ds.expected_end_at IS NULL THEN NULL
                   ELSE GREATEST(0, floor(extract(epoch FROM (ds.expected_end_at - $1::timestamptz)) / 60))::int END AS shift_left,
              loc.latitude::text AS fresh_lat, loc.longitude::text AS fresh_lng,
              last.lat::text AS last_lat, last.lng::text AS last_lng,
              EXISTS (SELECT 1 FROM public.route r JOIN public.delivery_run dr ON dr.id = r.run_id
                       WHERE r.driver_id = d.id AND dr.run_date = $2::date AND r.status IN ('finished', 'ended')) AS routed_today
         FROM public.driver d
         JOIN public.driver_duty_session ds ON ds.driver_id = d.id AND ds.ended_at IS NULL
         LEFT JOIN public.vehicle_holding vh ON vh.driver_id = d.id AND vh.ended_at IS NULL
         LEFT JOIN public.vehicle v ON v.id = vh.vehicle_id
         LEFT JOIN public.driver_location loc ON loc.driver_id = d.id
               AND loc.recorded_at >= $1::timestamptz - make_interval(mins => $3)
         LEFT JOIN LATERAL (
              SELECT CASE WHEN rs.kind = 'drop' THEN pp.latitude ELSE s.latitude END AS lat,
                     CASE WHEN rs.kind = 'drop' THEN pp.longitude ELSE s.longitude END AS lng
                FROM public.route_stop rs
                JOIN public.route r ON r.id = rs.route_id
                LEFT JOIN public.shop s ON s.id = rs.shop_id
                LEFT JOIN public."order" o ON o.id = rs.order_id
                LEFT JOIN LATERAL public.postcode_point(btrim(o.delivery_address ->> 'postalCode')) pp ON rs.kind = 'drop'
               WHERE r.driver_id = d.id AND rs.status IN ('done', 'failed') AND rs.finished_at IS NOT NULL
               ORDER BY rs.finished_at DESC, rs.id
               LIMIT 1) last ON TRUE
        WHERE d.status = 'active' AND ${realDriverSql("d.id")}
        ORDER BY d.id`,
      [now.toISOString(), runDate, freshMinutes],
    )
  ).rows;
  return rows.map((r) => {
    let why: Availability = "available";
    if (r.live_route) why = "on_route";
    else if (r.van_id === null || r.van_status !== "active") why = "no_van";
    else if (r.payload_kg === null || r.payload_kg <= 0) why = "van_payload_missing";
    else if (r.check_required && !r.check_ok) why = "vehicle_check";
    return {
      id: r.id,
      sub: r.sub,
      name: r.name,
      why,
      vanId: r.van_id,
      payloadGrams: (r.payload_kg ?? 0) * 1000,
      chilled: r.chilled === true,
      frozen: r.frozen === true,
      shiftMinutesLeft: r.shift_left,
      fresh: r.fresh_lat !== null && r.fresh_lng !== null ? { lat: Number(r.fresh_lat), lng: Number(r.fresh_lng) } : null,
      lastStop: r.last_lat !== null && r.last_lng !== null ? { lat: Number(r.last_lat), lng: Number(r.last_lng) } : null,
      routedToday: r.routed_today,
    };
  });
}

/**
 * Where a route starts (FR-013a): the quarters for the driver's first route of the day; otherwise their location if
 * fresh; otherwise their last finished stop (Dispatch says "Location not shared").
 */
export function startOf(d: DriverRow, quarters: Point): { start: Point; startKind: StartKind } {
  if (!d.routedToday) return { start: quarters, startKind: "quarters" };
  if (d.fresh) return { start: d.fresh, startKind: "location" };
  return { start: d.lastStop ?? quarters, startKind: "last_stop" };
}

/** The available drivers as the engine takes them. */
export function planDrivers(rows: readonly DriverRow[], quarters: Point): PlanDriver[] {
  return rows
    .filter((d) => d.why === "available" && d.vanId !== null)
    .map((d) => ({
      id: d.id,
      vanId: d.vanId!,
      payloadGrams: d.payloadGrams,
      chilled: d.chilled,
      frozen: d.frozen,
      shiftMinutesLeft: d.shiftMinutesLeft,
      ...startOf(d, quarters),
    }));
}
