// The one writer of runs, routes and stops (135, research R5; routes-writer.guard.test.ts). Every function runs in the
// caller's transaction; notifications go through notify() inside it; live announcements are queued for after commit.

import { OPERATING_TZ } from "@effy/shared-types";

import type { RouteFacts } from "../notifications/catalogue";
import { notify } from "../notifications/notify";
import type { Queryable } from "../lib/db";
import { planRoutes } from "./engine";
import { roadKm } from "./geo";
import { loadOnDutyDrivers, loadRoutingSettings, loadRunOrders, loadWarehouses, planDrivers, type RoutingSettings } from "./inputs";
import type { LeftoverReason, PlannedRoute, Point } from "./types";

export type RunFailure = "quarters_not_set" | "settings_missing" | "failed" | "missed";
export type RemovedReason =
  | "reopened" | "cancelled" | "day_changed" | "moved" | "bag_missing" | "route_ended" | "driver_off_duty" | "day_over";

// ── runs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Today's run rows, one per run time (ON CONFLICT: made once). A time no longer in settings loses its row while it is
 * still unplanned; a planned run stays.
 */
export async function ensureRuns(tx: Queryable, runDate: string, runTimes: readonly string[]): Promise<number> {
  const made = await tx.query(
    `INSERT INTO public.delivery_run (run_date, run_time)
     SELECT $1::date, t::time FROM unnest($2::text[]) t
     ON CONFLICT (run_date, run_time) DO NOTHING`,
    [runDate, runTimes],
  );
  await tx.query(
    `DELETE FROM public.delivery_run r
      WHERE r.run_date = $1::date AND r.status IN ('scheduled', 'could_not_plan')
        AND to_char(r.run_time, 'HH24:MI') <> ALL($2::text[])
        AND NOT EXISTS (SELECT 1 FROM public.route x WHERE x.run_id = r.id)`,
    [runDate, runTimes],
  );
  return made.rowCount ?? 0;
}

/** A run of an earlier day still waiting for its time: it is never planned on another day (FR-002). */
export async function markMissedRuns(tx: Queryable, today: string): Promise<number> {
  const r = await tx.query(
    `UPDATE public.delivery_run SET status = 'could_not_plan', reason = 'missed'
      WHERE run_date < $1::date AND status = 'scheduled'`,
    [today],
  );
  return r.rowCount ?? 0;
}

export interface DueRun {
  id: string;
  runDate: string;
  runTime: string;
}

/** Today's runs whose time has come, locked so two planners never plan one twice (FR-002). */
export async function claimDueRuns(tx: Queryable, today: string, nowTime: string): Promise<DueRun[]> {
  const r = await tx.query<{ id: string; run_date: string; run_time: string }>(
    `SELECT id::text, run_date::text, to_char(run_time, 'HH24:MI') AS run_time
       FROM public.delivery_run
      WHERE run_date = $1::date AND status = 'scheduled' AND run_time <= $2::time
      ORDER BY run_time
      FOR UPDATE SKIP LOCKED`,
    [today, nowTime],
  );
  return r.rows.map((x) => ({ id: x.id, runDate: x.run_date, runTime: x.run_time }));
}

export async function markCouldNotPlan(tx: Queryable, runId: string, reason: RunFailure): Promise<void> {
  await tx.query(
    `UPDATE public.delivery_run SET status = 'could_not_plan', reason = $2, planned_at = NULL WHERE id = $1`,
    [runId, reason],
  );
}

// ── routes and stops ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface NewStop {
  kind: "pickup" | "drop" | "return";
  shopId?: string;
  orderId?: string;
}

/** A new route and its stops, numbered next in its run (a demo route has no run). */
export async function insertRoute(
  tx: Queryable,
  r: {
    runId: string | null;
    driverId: string;
    vanId: string;
    start: Point;
    startKind: PlannedRoute["startKind"];
    lengthKm: number;
    minutes: number;
    grams: number;
    chilled: boolean;
    frozen: boolean;
    reviewSet?: "apple" | "google" | null;
    stops: readonly NewStop[];
  },
): Promise<{ id: string; number: number }> {
  const route = (
    await tx.query<{ id: string; number: number }>(
      `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, start_kind, start_latitude, start_longitude,
                                 length_km, minutes, grams, chilled, frozen, review_set)
       VALUES ($1, COALESCE((SELECT max(number) FROM public.route WHERE run_id IS NOT DISTINCT FROM $1::uuid
                             AND ($1::uuid IS NOT NULL OR driver_id = $2)), 0) + 1,
               $2, $3, $4, round($5::numeric, 6), round($6::numeric, 6), round($7::numeric, 2), $8, $9, $10, $11, $12)
       RETURNING id::text, number`,
      [r.runId, r.driverId, r.vanId, r.startKind, r.start.lat, r.start.lng, r.lengthKm, Math.round(r.minutes), Math.round(r.grams),
        r.chilled, r.frozen, r.reviewSet ?? null],
    )
  ).rows[0]!;
  if (r.stops.length > 0) {
    await tx.query(
      `INSERT INTO public.route_stop (route_id, seq, kind, shop_id, order_id)
       SELECT $1, s.seq, s.kind, s.shop_id, s.order_id
         FROM unnest($2::int[], $3::text[], $4::uuid[], $5::uuid[]) AS s(seq, kind, shop_id, order_id)`,
      [
        route.id,
        r.stops.map((_, i) => i + 1),
        r.stops.map((s) => s.kind),
        r.stops.map((s) => (s.kind === "drop" ? null : s.shopId!)),
        r.stops.map((s) => (s.kind === "drop" ? s.orderId! : null)),
      ],
    );
  }
  return route;
}

/** Removes a not-started route with its stops (re-plan, off duty, midnight). Nothing was handed over on it. */
export async function deleteRoute(tx: Queryable, routeId: string): Promise<void> {
  await tx.query(`DELETE FROM public.route WHERE id = $1 AND status = 'planned'`, [routeId]);
}

/** A drop or pickup taken off its route, with why. */
export async function removeStop(tx: Queryable, stopId: string, reason: RemovedReason): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.route_stop SET status = 'removed', removed_reason = $2, finished_at = now()
      WHERE id = $1 AND kind IN ('drop', 'pickup') AND status IN ('pending', 'arrived')`,
    [stopId, reason],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * A pickup the route no longer needs - no live drop of the route has a package at that warehouse still to pick up there
 * - is removed with the same reason.
 */
export async function removeUnneededPickups(tx: Queryable, routeId: string, reason: RemovedReason): Promise<number> {
  const r = await tx.query(
    `UPDATE public.route_stop p SET status = 'removed', removed_reason = $2, finished_at = now()
      WHERE p.route_id = $1 AND p.kind = 'pickup' AND p.status = 'pending'
        AND NOT EXISTS (SELECT 1 FROM public.route_stop d
                          JOIN public.shop_fulfillment sf ON sf.order_id = d.order_id AND sf.shop_id = p.shop_id
                         WHERE d.route_id = p.route_id AND d.kind = 'drop' AND d.status IN ('pending', 'arrived')
                           AND sf.status NOT IN ('cant_supply', 'withdrawn'))`,
    [routeId, reason],
  );
  return r.rowCount ?? 0;
}

/** The stop an arrival, a pickup or a deliver happened at. */
export async function markArrived(tx: Queryable, stopId: string): Promise<void> {
  await tx.query(`UPDATE public.route_stop SET status = 'arrived', arrived_at = COALESCE(arrived_at, now()) WHERE id = $1 AND status = 'pending'`, [stopId]);
}

/** A stop finished (`done`, or a drop `failed`) by one step (`changeId`). */
export async function finishStop(tx: Queryable, stopId: string, status: "done" | "failed", changeId: string | null): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.route_stop SET status = $2, change_id = $3, arrived_at = COALESCE(arrived_at, now()), finished_at = now()
      WHERE id = $1 AND status IN ('pending', 'arrived')`,
    [stopId, status, changeId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** The first arrival or pickup starts a route. */
export async function startRoute(tx: Queryable, routeId: string): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.route SET status = 'started', started_at = now() WHERE id = $1 AND status = 'planned'`,
    [routeId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** A started route whose every stop is settled is finished. */
export async function finishRouteIfSettled(tx: Queryable, routeId: string): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.route r SET status = 'finished', finished_at = now()
      WHERE r.id = $1 AND r.status = 'started'
        AND NOT EXISTS (SELECT 1 FROM public.route_stop s WHERE s.route_id = r.id AND s.status IN ('pending', 'arrived'))`,
    [routeId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Back-office ended a route (R8). */
export async function markRouteEnded(tx: Queryable, routeId: string, reason: string, bySub: string | null): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.route SET status = 'ended', ended_at = now(), ended_reason = $2, ended_by_sub = $3
      WHERE id = $1 AND status IN ('planned', 'started')`,
    [routeId, reason, bySub],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Adds a return stop for each warehouse unless the route already has an open one there; returns the new stops' ids. */
export async function addReturnStops(tx: Queryable, routeId: string, shopIds: readonly string[]): Promise<string[]> {
  const made: string[] = [];
  for (const shopId of [...new Set(shopIds)].sort()) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO public.route_stop (route_id, seq, kind, shop_id)
       SELECT $1, COALESCE((SELECT max(seq) FROM public.route_stop WHERE route_id = $1), 0) + 1, 'return', $2
        WHERE NOT EXISTS (SELECT 1 FROM public.route_stop
                           WHERE route_id = $1 AND kind = 'return' AND shop_id = $2 AND status IN ('pending', 'arrived'))
       RETURNING id::text`,
      [routeId, shopId],
    );
    if (r.rows[0]) made.push(r.rows[0].id);
  }
  if (made.length > 0) await orderReturnStops(tx, routeId);
  return made;
}

/** Open return stops go after the last drop, nearest-next from it (R10). */
async function orderReturnStops(tx: Queryable, routeId: string): Promise<void> {
  const rows = (
    await tx.query<{ id: string; kind: string; status: string; seq: number; lat: string | null; lng: string | null }>(
      `SELECT s.id::text, s.kind, s.status, s.seq,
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
  const point = (r: (typeof rows)[number]): Point | null => (r.lat !== null && r.lng !== null ? { lat: Number(r.lat), lng: Number(r.lng) } : null);
  const openReturns = rows.filter((r) => r.kind === "return" && (r.status === "pending" || r.status === "arrived"));
  const rest = rows.filter((r) => !openReturns.includes(r));
  const drops = rest.filter((r) => r.kind === "drop");
  let here = point(drops[drops.length - 1] ?? rest[rest.length - 1]!) ?? { lat: 0, lng: 0 };
  const left = [...openReturns];
  const ordered: typeof rows = [];
  while (left.length > 0) {
    left.sort((a, b) => {
      const pa = point(a);
      const pb = point(b);
      return (pa ? roadKm(here, pa, 1) : Infinity) - (pb ? roadKm(here, pb, 1) : Infinity) || (a.id < b.id ? -1 : 1);
    });
    const next = left.shift()!;
    ordered.push(next);
    here = point(next) ?? here;
  }
  await resequence(tx, routeId, [...rest.map((r) => r.id), ...ordered.map((r) => r.id)]);
}

/** Numbers the route's stops 1..n in the given order (seq is unique per route, checked at commit). */
export async function resequence(tx: Queryable, routeId: string, stopIds: readonly string[]): Promise<void> {
  await tx.query(`SET CONSTRAINTS public.route_stop_seq_uq DEFERRED`);
  await tx.query(
    `UPDATE public.route_stop s SET seq = x.n
       FROM unnest($2::uuid[]) WITH ORDINALITY AS x(id, n)
      WHERE s.id = x.id AND s.route_id = $1`,
    [routeId, stopIds],
  );
  await tx.query(`SET CONSTRAINTS public.route_stop_seq_uq IMMEDIATE`);
}

/** A route's length and time, as re-computed after a change. */
export async function setRouteFigures(tx: Queryable, routeId: string, f: { lengthKm: number; minutes: number; grams: number; chilled: boolean; frozen: boolean }): Promise<void> {
  await tx.query(
    `UPDATE public.route SET length_km = round($2::numeric, 2), minutes = $3, grams = $4, chilled = $5, frozen = $6 WHERE id = $1`,
    [routeId, f.lengthKm, Math.round(f.minutes), Math.round(f.grams), f.chilled, f.frozen],
  );
}

/** Appends a drop (and its missing pickups) to a not-started route; the caller re-sequences. */
export async function addStops(tx: Queryable, routeId: string, stops: readonly NewStop[]): Promise<void> {
  for (const s of stops) {
    await tx.query(
      `INSERT INTO public.route_stop (route_id, seq, kind, shop_id, order_id)
       VALUES ($1, COALESCE((SELECT max(seq) FROM public.route_stop WHERE route_id = $1), 0) + 1, $2, $3, $4)`,
      [routeId, s.kind, s.kind === "drop" ? null : s.shopId, s.kind === "drop" ? s.orderId : null],
    );
  }
}

// ── waiting ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type WaitingReason = LeftoverReason | "waiting_for_rest";

/** What a run could not place, and why: rewritten whole on each plan of the run. */
export async function writeWaiting(tx: Queryable, runId: string, rows: ReadonlyArray<{ orderId: string; reason: WaitingReason }>): Promise<void> {
  await tx.query(`DELETE FROM public.delivery_run_waiting WHERE run_id = $1`, [runId]);
  if (rows.length === 0) return;
  await tx.query(
    `INSERT INTO public.delivery_run_waiting (run_id, order_id, reason)
     SELECT $1, x.order_id, x.reason FROM unnest($2::uuid[], $3::text[]) AS x(order_id, reason)
     ON CONFLICT DO NOTHING`,
    [runId, rows.map((r) => r.orderId), rows.map((r) => r.reason)],
  );
}

/** Takes an order out of every run's waiting list (it is planned, cancelled, or has moved day). */
export async function clearWaiting(tx: Queryable, orderId: string): Promise<void> {
  await tx.query(`DELETE FROM public.delivery_run_waiting WHERE order_id = $1`, [orderId]);
}

// ── planning ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PlanResult {
  status: "planned" | "could_not_plan";
  reason: RunFailure | null;
  late: boolean;
  routes: Array<{ routeId: string; driverId: string; driverSub: string; drops: number }>;
  drops: number;
  leftovers: Partial<Record<WaitingReason, number>>;
  millis: number;
}

/** The words a route's driver is told: how many drops and where it starts. */
export async function routeFacts(tx: Queryable, routeId: string): Promise<RouteFacts> {
  const r = (
    await tx.query<{ drops: number; first: string | null }>(
      `SELECT (SELECT count(*)::int FROM public.route_stop WHERE route_id = $1 AND kind = 'drop' AND status IN ('pending', 'arrived')) AS drops,
              (SELECT sh.name FROM public.route_stop s JOIN public.shop sh ON sh.id = s.shop_id
                WHERE s.route_id = $1 AND s.kind = 'pickup' AND s.status IN ('pending', 'arrived') ORDER BY s.seq LIMIT 1) AS first`,
      [routeId],
    )
  ).rows[0];
  return { drops: r?.drops ?? 0, firstPickup: r?.first ?? null };
}

/** Tells a driver about their route (route_assigned / route_changed / route_withdrawn), once per occurrence. */
export async function tellDriver(
  tx: Queryable,
  driverSub: string,
  type: "route_assigned" | "route_changed" | "route_withdrawn",
  routeId: string,
  occurrence: string,
): Promise<void> {
  const route = type === "route_withdrawn" ? undefined : await routeFacts(tx, routeId);
  await notify(tx, {
    type,
    recipients: [{ sub: driverSub }],
    subject: { entityId: routeId, ...(route ? { route } : {}) },
    dedupeScope: `${routeId}:${occurrence}`,
    channels: ["push"],
  });
}

/**
 * Plans one run (research R5): its complete orders through the engine onto routes for the available drivers, the rest
 * into the waiting list with one reason each; the run marked planned (late if more than five minutes after its time).
 * Each driver is told. Re-planning keeps the run's started routes; their orders are not the run's any more.
 */
export async function planRun(tx: Queryable, runId: string, now: Date, actorSub: string | null): Promise<PlanResult> {
  const t0 = Date.now();
  const run = (
    await tx.query<{ run_date: string; late: boolean }>(
      `SELECT run_date::text,
              ($2::timestamptz - ((run_date + run_time) AT TIME ZONE $3)) > interval '5 minutes' AS late
         FROM public.delivery_run WHERE id = $1 FOR UPDATE`,
      [runId, now.toISOString(), OPERATING_TZ],
    )
  ).rows[0];
  if (!run) throw new Error(`planRun: run ${runId} not found`);
  const settings: RoutingSettings | null = await loadRoutingSettings(tx);
  const fail = async (reason: RunFailure): Promise<PlanResult> => {
    await markCouldNotPlan(tx, runId, reason);
    return { status: "could_not_plan", reason, late: false, routes: [], drops: 0, leftovers: {}, millis: Date.now() - t0 };
  };
  if (!settings) return fail("settings_missing");
  if (!settings.quarters) return fail("quarters_not_set");

  const orders = await loadRunOrders(tx, run.run_date);
  const drivers = await loadOnDutyDrivers(tx, now, run.run_date, settings.locationFreshMinutes);
  const warehouseIds = [...new Set(orders.complete.flatMap((o) => o.warehouseIds))];
  const warehouses = await loadWarehouses(tx, warehouseIds);
  const out = planRoutes({ orders: orders.complete, warehouses, drivers: planDrivers(drivers, settings.quarters), settings });

  const subOf = new Map(drivers.map((d) => [d.id, d.sub]));
  const routes: PlanResult["routes"] = [];
  for (const r of out.routes) {
    const made = await insertRoute(tx, {
      runId,
      driverId: r.driverId,
      vanId: r.vanId,
      start: r.start,
      startKind: r.startKind,
      lengthKm: r.lengthKm,
      minutes: r.minutes,
      grams: r.grams,
      chilled: r.chilled,
      frozen: r.frozen,
      stops: r.stops.map((s) => (s.kind === "pickup" ? { kind: "pickup" as const, shopId: s.warehouseId! } : { kind: "drop" as const, orderId: s.orderId! })),
    });
    const drops = r.stops.filter((s) => s.kind === "drop").length;
    routes.push({ routeId: made.id, driverId: r.driverId, driverSub: subOf.get(r.driverId) ?? "", drops });
  }

  const waiting: Array<{ orderId: string; reason: WaitingReason }> = [
    ...out.leftovers.map((l) => ({ orderId: l.orderId, reason: l.reason as WaitingReason })),
    ...orders.waitingForRest.map((w) => ({ orderId: w.orderId, reason: "waiting_for_rest" as const })),
  ];
  // A planned order waits nowhere any more (an earlier run's list included).
  for (const r of out.routes) for (const s of r.stops) if (s.kind === "drop") await clearWaiting(tx, s.orderId!);
  await writeWaiting(tx, runId, waiting);

  await tx.query(
    `UPDATE public.delivery_run SET status = 'planned', reason = NULL, planned_at = $2::timestamptz, late = $3, planned_by_sub = $4
      WHERE id = $1`,
    [runId, now.toISOString(), run.late, actorSub],
  );
  for (const r of routes) if (r.driverSub) await tellDriver(tx, r.driverSub, "route_assigned", r.routeId, "assigned");

  const leftovers: PlanResult["leftovers"] = {};
  for (const w of waiting) leftovers[w.reason] = (leftovers[w.reason] ?? 0) + 1;
  return {
    status: "planned",
    reason: null,
    late: run.late,
    routes,
    drops: routes.reduce((t, r) => t + r.drops, 0),
    leftovers,
    millis: Date.now() - t0,
  };
}
