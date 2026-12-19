// Dispatch's day (135, research R8; contracts/staff-api.md): each run with its routes and waiting orders, and the
// on-duty drivers without a route and why. Real work only (review routes and orders are left out).

import type {
  DriverWithoutRouteDTO, RouteStartKind, RouteStatus, RouteSummaryDTO, RunDTO, RunPlanFailure, RunStatus, RunsDayDTO, WaitingReason,
} from "@effy/shared-types";
import { melbourneDate } from "@effy/shared-types";
import type { Queryable } from "@effy/edge-shared";
import { judgeDay, loadDayInputs } from "@effy/edge-shared/delivery";
import { loadOnDutyDrivers, loadRoutingSettings } from "@effy/edge-shared/routing";
import { realRouteSql } from "@effy/edge-shared/review";

interface SummaryRow {
  id: string;
  run_id: string | null;
  number: number;
  driver_id: string;
  driver_name: string;
  van_id: string;
  registration: string;
  payload_kg: number | null;
  van_chilled: boolean;
  van_frozen: boolean;
  status: RouteStatus;
  start_kind: RouteStartKind;
  pickups: number;
  drops: number;
  done: number;
  failed: number;
  length_km: string;
  minutes: number;
  grams: number;
  chilled: boolean;
  frozen: boolean;
}

export const ROUTE_SUMMARY = `
  SELECT r.id::text, r.run_id::text, r.number, d.id::text AS driver_id, d.name AS driver_name,
         v.id::text AS van_id, v.registration_plate AS registration, v.payload_kg, v.can_carry_chilled AS van_chilled,
         v.can_carry_frozen AS van_frozen, r.status, r.start_kind,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'pickup' AND s.status <> 'removed') AS pickups,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status <> 'removed') AS drops,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status = 'done') AS done,
         (SELECT count(*)::int FROM public.route_stop s WHERE s.route_id = r.id AND s.kind = 'drop' AND s.status = 'failed') AS failed,
         r.length_km::text, r.minutes, r.grams, r.chilled, r.frozen
    FROM public.route r
    JOIN public.driver d ON d.id = r.driver_id
    JOIN public.vehicle v ON v.id = r.vehicle_id`;

export function toSummary(r: SummaryRow): RouteSummaryDTO {
  return {
    routeId: r.id,
    number: r.number,
    driver: { id: r.driver_id, name: r.driver_name },
    van: { id: r.van_id, registration: r.registration, payloadKg: r.payload_kg ?? 0, chilled: r.van_chilled, frozen: r.van_frozen },
    status: r.status,
    startKind: r.start_kind,
    pickups: r.pickups,
    drops: r.drops,
    done: r.done,
    failed: r.failed,
    lengthKm: Number(r.length_km),
    minutes: r.minutes,
    kg: Math.round(r.grams / 100) / 10,
    chilled: r.chilled,
    frozen: r.frozen,
  };
}

export type { SummaryRow };

/** One day of runs. Before the planner made today's rows, the settings' run times show as "Not planned yet". */
export async function runsDay(db: Queryable, date: string, now: Date): Promise<RunsDayDTO> {
  const [settings, inputs] = await Promise.all([loadRoutingSettings(db), loadDayInputs(db, [], now)]);
  const isToday = date === melbourneDate(now);
  const isDeliveryDay = judgeDay(date, inputs, { ignoreLimit: true }) === "open";
  const runs = (
    await db.query<{ id: string; run_time: string; status: RunStatus; planned_at: Date | null; late: boolean; reason: RunPlanFailure | null }>(
      `SELECT id::text, to_char(run_time, 'HH24:MI') AS run_time, status, planned_at, late, reason
         FROM public.delivery_run WHERE run_date = $1::date ORDER BY run_time`,
      [date],
    )
  ).rows;
  const routes = (await db.query<SummaryRow>(
    `${ROUTE_SUMMARY} WHERE r.run_id = ANY($1::uuid[]) AND ${realRouteSql("r")} ORDER BY r.number`,
    [runs.map((r) => r.id)],
  )).rows;
  const waiting = (
    await db.query<{ run_id: string; order_id: string; order_number: string; postcode: string; reason: WaitingReason; packing: string[] }>(
      `SELECT w.run_id::text, o.id::text AS order_id, o.order_number, COALESCE(btrim(o.delivery_address ->> 'postalCode'), '') AS postcode,
              w.reason,
              ARRAY(SELECT s.name FROM public.shop_fulfillment sf JOIN public.shop s ON s.id = sf.shop_id
                     WHERE sf.order_id = o.id AND sf.status IN ('pending', 'received', 'picking') ORDER BY s.name) AS packing
         FROM public.delivery_run_waiting w JOIN public."order" o ON o.id = w.order_id
        WHERE w.run_id = ANY($1::uuid[]) AND o.review IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.route_stop s WHERE s.order_id = o.id AND s.kind = 'drop' AND s.status IN ('pending', 'arrived'))
        ORDER BY o.order_number`,
      [runs.map((r) => r.id)],
    )
  ).rows;
  const times = runs.length > 0 ? runs.map((r) => r.run_time) : isDeliveryDay ? settings?.runTimes ?? [] : [];
  const last = [...times].sort().at(-1);
  const runDTOs: RunDTO[] = times.map((t) => {
    const row = runs.find((r) => r.run_time === t);
    return {
      runId: row?.id ?? null,
      runTime: t,
      isLast: t === last,
      status: row?.status ?? "scheduled",
      plannedAt: row?.planned_at ? row.planned_at.toISOString() : null,
      late: row?.late ?? false,
      reason: row?.reason ?? null,
      routes: row ? routes.filter((r) => r.run_id === row.id).map(toSummary) : [],
      waiting: row ? waiting.filter((w) => w.run_id === row.id).map((w) => ({ orderId: w.order_id, orderNumber: w.order_number, postcode: w.postcode, reason: w.reason, stillPacking: w.packing })) : [],
    };
  });
  let driversWithoutRoute: DriverWithoutRouteDTO[] = [];
  if (isToday) {
    const drivers = await loadOnDutyDrivers(db, now, date, settings?.locationFreshMinutes ?? 15);
    driversWithoutRoute = drivers
      .filter((d) => d.why !== "on_route")
      .map((d) => ({ driverId: d.id, name: d.name, why: d.why, locationShared: d.fresh !== null }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  return { date, isDeliveryDay, runs: runDTOs, driversWithoutRoute };
}
