// The review upkeep (129; contracts/review-access-api.md "Scheduled"): every five minutes, and once a day after 03:00 on
// Effy's clock. Each step commits on its own; a failed step is logged and counted (`review_upkeep_failed`, alarmed) and
// tried again on the next pass. Announces `reviewers` when anything changed.
import { emitMetric, logger, metricNamespace, pooled, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { removeReviewPhones } from "@effy/edge-shared/phones";
import { claimUpkeepPass, dailyUpkeepDue, logChange, noteEndedByDate, recordUpkeepOutcome, reviewAccessOn, syncAllGrants } from "@effy/edge-shared/review";

import { finishSignOut } from "../phones/service";
import { PHONES, REVIEWERS } from "./service";

export interface UpkeepStep {
  name: string;
  /** Returns how many things it changed. */
  run: (now: Date) => Promise<number>;
  /** Only in the daily part. */
  daily?: boolean;
}

const steps: UpkeepStep[] = [
  {
    name: "grants",
    run: async () => {
      const ended = await withTransaction((tx) => noteEndedByDate(tx));
      await syncAllGrants(pooled);
      return ended ? 1 : 0;
    },
  },
  {
    // 129 A: while review access is off (it ended by date, or was turned off), no review phone stays registered.
    name: "phones",
    run: async () => {
      if (await reviewAccessOn(pooled)) return 0;
      const out = await withTransaction(async (tx) => {
        const r = await removeReviewPhones(tx);
        if (r.removed > 0) await logChange(tx, { kind: "phones_removed", actorSub: null, detail: { count: r.removed } });
        return r;
      });
      await finishSignOut(out.signedOut);
      if (out.removed > 0) await announce([PHONES]);
      return out.removed;
    },
  },
  {
    // Days left before review access ends, while it is on: the `review-access-ending` alarm (Terraform) warns the operator a
    // week ahead, because a store that re-checks an app after its review account stops working may reject or remove it.
    // Changes nothing.
    name: "ending",
    run: async () => {
      const r = await pooled.query<{ days: string | null }>(
        `SELECT (EXTRACT(EPOCH FROM ra.ends_at - now()) / 86400)::numeric(8, 2)::text AS days
           FROM public.review_access ra WHERE ra.id = 1 AND public.review_access_on()`,
      );
      const days = r.rows[0]?.days;
      if (days != null) emitMetric(metricNamespace(), "review_access_days_left", Number(days));
      return 0;
    },
  },
];

/** Demo work (US2), review orders (US3) and history (US6) add their steps here. */
export function addUpkeepStep(step: UpkeepStep): void {
  if (!steps.some((s) => s.name === step.name)) steps.push(step);
}

/** One pass: the claim, then every step (the daily ones when due or forced). */
export async function runUpkeep(now = new Date(), opts: { forceDaily?: boolean } = {}): Promise<Record<string, number | string>> {
  if (!(await claimUpkeepPass(pooled))) return { skipped: "pass_in_progress" };
  const daily = opts.forceDaily === true || (await dailyUpkeepDue(pooled));
  const outcome: Record<string, number | string> = {};
  let changed = 0;
  for (const step of steps) {
    if (step.daily && !daily) continue;
    try {
      const n = await step.run(now);
      outcome[step.name] = n;
      changed += n;
    } catch (err) {
      outcome[step.name] = "failed";
      emitMetric(metricNamespace(), "review_upkeep_failed", 1, { step: step.name });
      logger.error({ err: err instanceof Error ? err.message : String(err), step: step.name }, "review upkeep: step failed");
    }
  }
  await recordUpkeepOutcome(pooled, outcome, daily);
  if (changed > 0) await announce([REVIEWERS]);
  return outcome;
}
