// Dispatch (135, research R8): the day, a drop moved, a run re-planned, a route ended, a drop's proof opened. Every
// change is audited in its transaction and announced after commit (ops `dispatch`, the drivers' `work`).

import { emitMetric, pooled, presignRead, withTransaction, type Queryable } from "@effy/edge-shared";
import { announceDispatch, announceMoves } from "@effy/edge-shared/live";
import { endRoute, moveDrop, replanRun } from "@effy/edge-shared/routing";
import type { RouteDetailDTO, RunsDayDTO, StopProofDTO } from "@effy/shared-types";
import { melbourneDate } from "@effy/shared-types";

import { recordAudit } from "../shared/audit";
import { FLEET_METRICS } from "./planner";
import * as routes from "../routes/repository";
import { runsDay } from "./repository";

const db: Queryable = pooled;

export async function readDay(date: string, now: Date = new Date(), q: Queryable = db): Promise<RunsDayDTO> {
  return runsDay(q, date, now);
}

const dayOfRun = async (q: Queryable, runId: string | null, now: Date): Promise<string> =>
  runId ? ((await q.query<{ d: string }>(`SELECT run_date::text AS d FROM public.delivery_run WHERE id = $1`, [runId])).rows[0]?.d ?? melbourneDate(now)) : melbourneDate(now);

export async function move(stopId: string, toRouteId: string | null, reason: string | null, sub: string, now: Date = new Date()): Promise<RunsDayDTO> {
  const out = await withTransaction(async (tx) => {
    const o = await moveDrop(tx, stopId, toRouteId);
    await recordAudit({ actorSub: sub, action: "dispatch.drop_moved", targetType: "route_stop", driverId: stopId, detail: { toRouteId, reason } }, tx);
    return { ...o, day: await dayOfRun(tx, o.runId, now) };
  });
  await announceDispatch(out.driverIds);
  emitMetric(FLEET_METRICS, "DropMoved", 1);
  return readDay(out.day, now);
}

export async function replan(runId: string, sub: string, now: Date = new Date()): Promise<RunsDayDTO> {
  const out = await withTransaction(async (tx) => {
    const r = await replanRun(tx, runId, now, sub);
    await recordAudit({ actorSub: sub, action: "dispatch.run_replanned", targetType: "delivery_run", driverId: runId, detail: { routes: r.routes.length, status: r.status } }, tx);
    return { ...r, day: await dayOfRun(tx, runId, now) };
  });
  await announceDispatch([...out.withdrawn, ...out.routes.map((r) => r.driverId)]);
  return readDay(out.day, now);
}

export async function end(routeId: string, reason: string, sub: string): Promise<RouteDetailDTO> {
  const out = await withTransaction(async (tx) => {
    const r = await endRoute(tx, routeId, reason, sub);
    await recordAudit({ actorSub: sub, action: "dispatch.route_ended", targetType: "route", driverId: routeId, detail: { reason } }, tx);
    return r;
  });
  await announceMoves(out.moves, { also: [{ scope: "ops", kind: "dispatch" }, ...out.driverIds.map((driverId) => ({ scope: "driver" as const, driverId, kind: "work" as const }))] });
  return (await routes.routeDetail(db, routeId))!;
}

export async function detail(routeId: string): Promise<RouteDetailDTO | null> {
  return routes.routeDetail(db, routeId);
}

/** A signed link to a drop's proof, five minutes; opening it is audited against the driver. */
export async function proof(stopId: string, sub: string): Promise<StopProofDTO | null> {
  const p = await routes.stopProof(db, stopId);
  if (!p) return null;
  await recordAudit({ actorSub: sub, action: "driver.proof.viewed", targetType: "driver", driverId: p.driverId, detail: { stopId } });
  return { url: p.key ? await presignRead(p.key) : null, method: p.method, capturedAt: p.capturedAt.toISOString() };
}
