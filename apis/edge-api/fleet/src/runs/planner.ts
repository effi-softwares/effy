// The run planner (135, research R4): one pass a minute. Makes today's run rows on a delivery day, plans each run whose
// time has come - each once, under its row lock - marks an earlier day's unplanned run missed, and after midnight
// releases every route that never started (its orders become exceptions). After the day's last run time it tells the
// customers of orders still not on their way that they are running late, once (R11; exceptions.ts).

import { emitMetric, logger, type Queryable, type Transactor } from "@effy/edge-shared";
import { judgeDay, loadDayInputs } from "@effy/edge-shared/delivery";
import { announceDispatch } from "@effy/edge-shared/live";
import {
  claimDueRuns,
  ensureRuns,
  loadRoutingSettings,
  markCouldNotPlan,
  markMissedRuns,
  planRun,
  releaseRoute,
  type PlanResult,
} from "@effy/edge-shared/routing";
import { melbourneDate, OPERATING_TZ } from "@effy/shared-types";

import { raiseExceptions, type ExceptionsPass } from "../exceptions/raise";

export const FLEET_METRICS = "Effy/Fleet";

/** "HH:MM" on Effy's clock. */
export function effyTime(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: OPERATING_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

export interface PlannerPass {
  today: string;
  isDeliveryDay: boolean;
  released: number;
  missed: number;
  planned: Array<{ runId: string } & Pick<PlanResult, "status" | "reason" | "late" | "drops" | "leftovers">>;
  failed: string[];
  exceptions: ExceptionsPass;
}

/** Every route still planned (never started) from an earlier day - its drops back to waiting, its driver told. */
async function releaseYesterday(tx: Queryable, today: string): Promise<number> {
  const stale = (
    await tx.query<{ id: string }>(
      `SELECT r.id::text FROM public.route r JOIN public.delivery_run dr ON dr.id = r.run_id
        WHERE r.status = 'planned' AND dr.run_date < $1::date
        ORDER BY r.id FOR UPDATE OF r SKIP LOCKED`,
      [today],
    )
  ).rows;
  let n = 0;
  for (const r of stale) if (await releaseRoute(tx, r.id, "day_over")) n++;
  return n;
}

export async function plannerPass(transact: Transactor, now: Date): Promise<PlannerPass> {
  const today = melbourneDate(now);
  const nowTime = effyTime(now);

  const { released, missed, isDeliveryDay } = await transact(async (tx) => {
    const released = await releaseYesterday(tx, today);
    const missed = await markMissedRuns(tx, today);
    const settings = await loadRoutingSettings(tx);
    const inputs = await loadDayInputs(tx, [], now);
    const isDeliveryDay = judgeDay(today, inputs, { ignoreLimit: true }) === "open";
    if (isDeliveryDay && settings) await ensureRuns(tx, today, settings.runTimes);
    return { released, missed, isDeliveryDay };
  });

  const planned: PlannerPass["planned"] = [];
  const failed: string[] = [];
  for (;;) {
    let claimed: string | null = null;
    try {
      const result = await transact(async (tx) => {
        const [run] = await claimDueRuns(tx, today, nowTime);
        if (!run) return null;
        claimed = run.id;
        const r = await planRun(tx, run.id, now, null);
        return { runId: run.id, r };
      });
      if (!result) break;
      planned.push({ runId: result.runId, status: result.r.status, reason: result.r.reason, late: result.r.late, drops: result.r.drops, leftovers: result.r.leftovers });
      if (result.r.status === "planned") {
        emitMetric(FLEET_METRICS, "RunPlanned", 1, { late: String(result.r.late) });
        emitMetric(FLEET_METRICS, "RunDrops", result.r.drops);
        emitMetric(FLEET_METRICS, "PlanMillis", result.r.millis);
        for (const [reason, n] of Object.entries(result.r.leftovers)) emitMetric(FLEET_METRICS, "RunLeftovers", n ?? 0, { reason });
      } else {
        emitMetric(FLEET_METRICS, "RunPlanFailed", 1);
      }
      await announceDispatch(result.r.routes.map((x) => x.driverId));
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), runId: claimed }, "runs: a run could not be planned");
      emitMetric(FLEET_METRICS, "RunPlanFailed", 1);
      if (!claimed) throw err;
      const id: string = claimed;
      failed.push(id);
      await transact((tx) => markCouldNotPlan(tx, id, "failed"));
      await announceDispatch([]);
    }
  }

  const exceptions = await raiseExceptions(transact, today, nowTime);
  if (released > 0 || missed > 0) await announceDispatch([]);
  return { today, isDeliveryDay, released, missed, planned, failed, exceptions };
}
