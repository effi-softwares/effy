// Back-office's changes to the planner's routes (135, research R8): move a drop between routes of a run that have not
// started (or back to waiting), re-plan a run, end a route. Writes through the store; runs in the caller's transaction;
// the caller audits and announces after commit.

import { OPERATING_TZ, melbourneDate } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { loadRoutingSettings } from "./inputs";
import { buildRoute } from "./route";
import {
  addStops,
  deleteRoute,
  markRouteEnded,
  planRun,
  removeStop,
  removeUnneededPickups,
  resequence,
  setRouteFigures,
  tellDriver,
  type PlanResult,
} from "./store";
import type { Point } from "./types";

export type DispatchRefusalCode =
  | "not_found"
  | "not_a_drop"
  | "route_started"
  | "different_run"
  | "move_breaks_van"
  | "run_not_today"
  | "run_scheduled"
  | "quarters_not_set"
  | "route_settled";

/** 404 `not_found`, else 409; `fields` names the van limit a move would break. */
export class DispatchRefusal extends Error {
  constructor(readonly code: DispatchRefusalCode, readonly fields: Array<{ field: string; message: string }> = []) {
    super(code);
    this.name = "DispatchRefusal";
  }
  get status(): number {
    return this.code === "not_found" ? 404 : 409;
  }
}

interface LiveStop {
  id: string;
  kind: "pickup" | "drop" | "return";
  status: string;
  shop_id: string | null;
  order_id: string | null;
  order_number: string | null;
  lat: string | null;
  lng: string | null;
}

/** A not-started route re-ordered (pickups nearest-next from its start, drops nearest-next + 2-opt) and re-measured. */
export async function reshapeRoute(tx: Queryable, routeId: string): Promise<void> {
  const settings = await loadRoutingSettings(tx);
  if (!settings) return;
  const r = (
    await tx.query<{ lat: string; lng: string }>(`SELECT start_latitude::text AS lat, start_longitude::text AS lng FROM public.route WHERE id = $1`, [routeId])
  ).rows[0];
  if (!r) return;
  const stops = (
    await tx.query<LiveStop>(
      `SELECT s.id::text, s.kind, s.status, s.shop_id::text, s.order_id::text, o.order_number,
              CASE WHEN s.kind = 'drop' THEN pp.latitude ELSE sh.latitude END::text AS lat,
              CASE WHEN s.kind = 'drop' THEN pp.longitude ELSE sh.longitude END::text AS lng
         FROM public.route_stop s
         LEFT JOIN public.shop sh ON sh.id = s.shop_id
         LEFT JOIN public."order" o ON o.id = s.order_id
         LEFT JOIN LATERAL public.postcode_point(btrim(o.delivery_address ->> 'postalCode')) pp ON s.kind = 'drop'
        WHERE s.route_id = $1
        ORDER BY s.seq`,
      [routeId],
    )
  ).rows;
  const live = stops.filter((s) => s.status === "pending" || s.status === "arrived");
  const point = (s: LiveStop): Point => ({ lat: Number(s.lat ?? 0), lng: Number(s.lng ?? 0) });
  const pickups = live.filter((s) => s.kind === "pickup");
  const drops = live.filter((s) => s.kind === "drop");
  const shape = buildRoute(
    { lat: Number(r.lat), lng: Number(r.lng) },
    pickups.map((p) => ({ id: p.id, point: point(p) })),
    drops.map((d) => ({ orderId: d.id, number: d.order_number ?? d.id, point: point(d) })),
    settings,
  );
  const rest = stops.filter((s) => !live.includes(s) || s.kind === "return");
  await resequence(tx, routeId, [...shape.pickups, ...shape.drops, ...rest.map((s) => s.id)]);
  const load = (
    await tx.query<{ grams: string; chilled: boolean; frozen: boolean }>(
      `SELECT COALESCE(sum(oi.quantity * COALESCE(v.weight_grams, 0)), 0)::text AS grams,
              COALESCE(bool_or(p.zone = 'chilled'), false) AS chilled, COALESCE(bool_or(p.zone = 'frozen'), false) AS frozen
         FROM public.route_stop d
         JOIN public.shop_fulfillment sf ON sf.order_id = d.order_id AND sf.status NOT IN ('cant_supply', 'withdrawn')
         LEFT JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
         LEFT JOIN public.product_variant v ON v.id = oi.variant_id
         LEFT JOIN public.package_parcel p ON p.shop_fulfillment_id = sf.id AND p.voided_at IS NULL
        WHERE d.route_id = $1 AND d.kind = 'drop' AND d.status IN ('pending', 'arrived')`,
      [routeId],
    )
  ).rows[0]!;
  await setRouteFigures(tx, routeId, { lengthKm: shape.lengthKm, minutes: shape.minutes, grams: Number(load.grams), chilled: load.chilled, frozen: load.frozen });
}

interface RouteHead {
  id: string;
  run_id: string | null;
  status: string;
  driver_id: string;
  driver_sub: string;
  payload_kg: number | null;
  chilled: boolean;
  frozen: boolean;
}

async function lockRoute(tx: Queryable, routeId: string): Promise<RouteHead> {
  const r = (
    await tx.query<RouteHead>(
      `SELECT r.id::text, r.run_id::text, r.status, r.driver_id::text, d.cognito_sub AS driver_sub,
              v.payload_kg, v.can_carry_chilled AS chilled, v.can_carry_frozen AS frozen
         FROM public.route r JOIN public.driver d ON d.id = r.driver_id JOIN public.vehicle v ON v.id = r.vehicle_id
        WHERE r.id = $1 AND r.review_set IS NULL
        FOR UPDATE OF r`,
      [routeId],
    )
  ).rows[0];
  if (!r) throw new DispatchRefusal("not_found");
  return r;
}

export interface DispatchOutcome {
  /** Drivers whose route changed (announce `work` to each). */
  driverIds: string[];
  runId: string | null;
}

/**
 * Moves a drop to another route of the same run (both not started) or back to waiting (`toRouteId` null). The source
 * loses any pickup it no longer needs; the target gains the warehouses it lacks, re-ordered; a target over its van's
 * payload, cold storage or stops is refused (409 `move_breaks_van`, naming which).
 */
export async function moveDrop(tx: Queryable, stopId: string, toRouteId: string | null): Promise<DispatchOutcome> {
  const stop = (
    await tx.query<{ route_id: string; kind: string; status: string; order_id: string | null }>(
      `SELECT route_id::text, kind, status, order_id::text FROM public.route_stop WHERE id = $1 FOR UPDATE`,
      [stopId],
    )
  ).rows[0];
  if (!stop) throw new DispatchRefusal("not_found");
  if (stop.kind !== "drop") throw new DispatchRefusal("not_a_drop");
  const from = await lockRoute(tx, stop.route_id);
  if (from.status !== "planned" || stop.status !== "pending") throw new DispatchRefusal("route_started");
  const to = toRouteId ? await lockRoute(tx, toRouteId) : null;
  if (to && to.id === from.id) return { driverIds: [], runId: from.run_id };
  if (to && to.status !== "planned") throw new DispatchRefusal("route_started");
  if (to && to.run_id !== from.run_id) throw new DispatchRefusal("different_run");

  if (to) {
    const settings = await loadRoutingSettings(tx);
    const need = (
      await tx.query<{ grams: string; chilled: boolean; frozen: boolean; drops: number; target_grams: string }>(
        `SELECT COALESCE((SELECT sum(oi.quantity * COALESCE(v.weight_grams, 0)) FROM public.order_item oi
                           JOIN public.shop_fulfillment sf ON sf.order_id = oi.order_id AND sf.shop_id = oi.shop_id
                           LEFT JOIN public.product_variant v ON v.id = oi.variant_id
                          WHERE oi.order_id = $1 AND sf.status NOT IN ('cant_supply', 'withdrawn')), 0)::text AS grams,
                EXISTS (SELECT 1 FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                         WHERE sf.order_id = $1 AND p.voided_at IS NULL AND p.zone = 'chilled') AS chilled,
                EXISTS (SELECT 1 FROM public.package_parcel p JOIN public.shop_fulfillment sf ON sf.id = p.shop_fulfillment_id
                         WHERE sf.order_id = $1 AND p.voided_at IS NULL AND p.zone = 'frozen') AS frozen,
                (SELECT count(*)::int FROM public.route_stop WHERE route_id = $2 AND kind = 'drop' AND status IN ('pending', 'arrived')) AS drops,
                (SELECT grams FROM public.route WHERE id = $2)::text AS target_grams`,
        [stop.order_id, to.id],
      )
    ).rows[0]!;
    const fields: Array<{ field: string; message: string }> = [];
    if (Number(need.grams) + Number(need.target_grams) > (to.payload_kg ?? 0) * 1000) fields.push({ field: "payload", message: "Over the van's payload" });
    if (need.chilled && !to.chilled) fields.push({ field: "chilled", message: "The van can't carry chilled goods" });
    if (need.frozen && !to.frozen) fields.push({ field: "frozen", message: "The van can't carry frozen goods" });
    if (need.drops + 1 > (settings?.maxStops ?? 25)) fields.push({ field: "stops", message: "Too many drops on that route" });
    if (fields.length > 0) throw new DispatchRefusal("move_breaks_van", fields);
  }

  await removeStop(tx, stopId, "moved");
  await removeUnneededPickups(tx, from.id, "moved");
  const driverIds = [from.driver_id];
  const left = (
    await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.route_stop WHERE route_id = $1 AND kind = 'drop' AND status IN ('pending', 'arrived')`, [from.id])
  ).rows[0]!.n;
  if (left === 0) {
    await tellDriver(tx, from.driver_sub, "route_withdrawn", from.id, `withdrawn:moved:${stopId}`);
    await deleteRoute(tx, from.id);
  } else {
    await reshapeRoute(tx, from.id);
    await tellDriver(tx, from.driver_sub, "route_changed", from.id, `moved-off:${stopId}`);
  }

  if (to) {
    const missing = (
      await tx.query<{ shop_id: string }>(
        `SELECT DISTINCT sf.shop_id::text FROM public.shop_fulfillment sf
          WHERE sf.order_id = $1 AND sf.status NOT IN ('cant_supply', 'withdrawn')
            AND NOT EXISTS (SELECT 1 FROM public.route_stop p WHERE p.route_id = $2 AND p.kind = 'pickup' AND p.shop_id = sf.shop_id AND p.status <> 'removed')
          ORDER BY 1`,
        [stop.order_id, to.id],
      )
    ).rows;
    await addStops(tx, to.id, [...missing.map((m) => ({ kind: "pickup" as const, shopId: m.shop_id })), { kind: "drop" as const, orderId: stop.order_id! }]);
    await reshapeRoute(tx, to.id);
    await tellDriver(tx, to.driver_sub, "route_changed", to.id, `moved-on:${stopId}`);
    driverIds.push(to.driver_id);
  }
  return { driverIds, runId: from.run_id };
}

/**
 * Re-plans a run of today (R8): its routes not yet started are withdrawn (their drivers told) and the run is planned
 * again with every unplanned order and the drivers now free; a run that could not be planned is planned now ("Plan now").
 */
export async function replanRun(tx: Queryable, runId: string, now: Date, actorSub: string): Promise<PlanResult & { withdrawn: string[] }> {
  const run = (
    await tx.query<{ run_date: string; status: string; due: boolean }>(
      `SELECT run_date::text, status, ((run_date + run_time) AT TIME ZONE $3) <= $2::timestamptz AS due
         FROM public.delivery_run WHERE id = $1 FOR UPDATE`,
      [runId, now.toISOString(), OPERATING_TZ],
    )
  ).rows[0];
  if (!run) throw new DispatchRefusal("not_found");
  if (run.run_date !== melbourneDate(now)) throw new DispatchRefusal("run_not_today");
  if (run.status === "scheduled" && !run.due) throw new DispatchRefusal("run_scheduled");
  const settings = await loadRoutingSettings(tx);
  if (!settings?.quarters) throw new DispatchRefusal("quarters_not_set");
  const planned = (
    await tx.query<{ id: string; driver_id: string; driver_sub: string }>(
      `SELECT r.id::text, r.driver_id::text, d.cognito_sub AS driver_sub FROM public.route r JOIN public.driver d ON d.id = r.driver_id
        WHERE r.run_id = $1 AND r.status = 'planned' ORDER BY r.number FOR UPDATE OF r`,
      [runId],
    )
  ).rows;
  for (const r of planned) {
    await tellDriver(tx, r.driver_sub, "route_withdrawn", r.id, `withdrawn:replan:${now.getTime()}`);
    await deleteRoute(tx, r.id);
  }
  const result = await planRun(tx, runId, now, actorSub);
  return { ...result, withdrawn: planned.map((r) => r.driver_id) };
}

/**
 * Ends a route (R8): drops whose bags were not picked up go back to waiting; bags with the driver go back to their
 * warehouse (`returning`, not an attempt - the return scan retries the order); pickups still to do are dropped. The
 * driver is told.
 */
export async function endRoute(tx: Queryable, routeId: string, reason: string, actorSub: string): Promise<DispatchOutcome & { moves: Array<{ fulfillmentId: string; from: string }> }> {
  const r = await lockRoute(tx, routeId);
  if (r.status !== "planned" && r.status !== "started") throw new DispatchRefusal("route_settled");
  const stops = (
    await tx.query<{ id: string; kind: string; order_id: string | null }>(
      `SELECT id::text, kind, order_id::text FROM public.route_stop WHERE route_id = $1 AND status IN ('pending', 'arrived') ORDER BY seq`,
      [routeId],
    )
  ).rows;
  const moves: Array<{ fulfillmentId: string; from: string }> = [];
  for (const s of stops) {
    if (s.kind === "pickup") await removeStop(tx, s.id, "route_ended");
    if (s.kind !== "drop") continue;
    await removeStop(tx, s.id, "route_ended");
    const back = (
      await tx.query<{ id: string }>(
        `UPDATE public.shop_fulfillment sf SET status = 'returning', state_changed_at = now(), updated_at = now()
          WHERE sf.order_id = $1 AND sf.status = 'with_driver'
            AND EXISTS (SELECT 1 FROM public.package_handover h WHERE h.shop_fulfillment_id = sf.id AND h.route_id = $2 AND h.step = 'pickup')
          RETURNING sf.id::text`,
        [s.order_id, routeId],
      )
    ).rows;
    for (const b of back) {
      await tx.query(
        `INSERT INTO public.fulfillment_event (shop_fulfillment_id, event_type, from_status, to_status, detail)
         VALUES ($1, 'state_changed', 'with_driver', 'returning', 'Route ended')`,
        [b.id],
      );
      moves.push({ fulfillmentId: b.id, from: "with_driver" });
    }
  }
  await markRouteEnded(tx, routeId, reason, actorSub);
  await tellDriver(tx, r.driver_sub, "route_withdrawn", routeId, "ended");
  return { driverIds: [r.driver_id], runId: r.run_id, moves };
}
