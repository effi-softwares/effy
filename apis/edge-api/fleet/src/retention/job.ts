// 131: every day - a departed driver's personal extras are erased 90 days after they left, and the work record stops
// naming them after 7 years, unless an administrator holds it. Each driver is its own unit and every step is resumable:
// the database part commits first, then the sign-in account and analytics are removed and stamped; a failure is left for
// the next run (FR-005), never reported done.
import { emitMetric, logger, metricNamespace, withTransaction, type DeletePerson, type Queryable, type Transactor } from "@effy/edge-shared";

import { recordAudit } from "../shared/audit";
import { RETENTION_PERIODS } from "./periods";
import * as repo from "./repository";

export interface RetentionDeps {
  db: Queryable;
  transact?: Transactor;
  deleteSignIn: (email: string) => Promise<void>;
  /** null: analytics deletion is not configured here - the step waits, as 122's does. */
  analytics: () => Promise<DeletePerson | null>;
  remindHold: (h: { driverId: string; name: string; reason: string; placedAt: Date }) => Promise<void>;
  timeLeft?: () => number;
}

export interface RetentionOutcome {
  erased: number;
  anonymised: number;
  outsideDone: number;
  failures: number;
  reminded: number;
}

/** Stop before the function's timeout, leaving the rest for tomorrow. */
const MIN_TIME_MS = 15_000;

export async function runRetention(deps: RetentionDeps): Promise<RetentionOutcome> {
  const transact = deps.transact ?? withTransaction;
  const timeLeft = deps.timeLeft ?? (() => Number.POSITIVE_INFINITY);
  const out: RetentionOutcome = { erased: 0, anonymised: 0, outsideDone: 0, failures: 0, reminded: 0 };
  const due = await repo.due(deps.db, RETENTION_PERIODS);

  for (const id of due.personal) {
    if (timeLeft() < MIN_TIME_MS) break;
    const done = await transact(async (tx) => {
      const ok = await repo.erasePersonal(tx, id, null);
      if (ok) await recordAudit({ actorSub: "system", action: "driver.personal_erased", driverId: id, detail: { days: String(RETENTION_PERIODS.personalDays) } }, tx as never);
      return ok;
    });
    if (done) out.erased++;
  }

  out.outsideDone += await finishOutside(deps, out);

  // Asked again: a driver whose personal part was erased just now may also be due to stop being named (7 years on).
  for (const id of (await repo.due(deps.db, RETENTION_PERIODS)).anonymise) {
    if (timeLeft() < MIN_TIME_MS) break;
    const done = await transact(async (tx) => {
      const ok = await repo.anonymise(tx, id);
      if (ok) await recordAudit({ actorSub: "system", action: "driver.anonymised", driverId: id, detail: {} }, tx as never);
      return ok;
    });
    if (done) out.anonymised++;
  }

  for (const hold of await repo.claimHoldReminders(deps.db)) {
    await deps.remindHold(hold);
    out.reminded++;
  }

  const ns = metricNamespace();
  if (out.erased) emitMetric(ns, "DriverPersonalErased", out.erased);
  if (out.anonymised) emitMetric(ns, "DriverAnonymised", out.anonymised);
  emitMetric(ns, "DriverErasureFailures", out.failures);
  return out;
}

/** The sign-in account and analytics of every driver whose database part is done. */
export async function finishOutside(deps: Pick<RetentionDeps, "db" | "deleteSignIn" | "analytics">, out?: RetentionOutcome): Promise<number> {
  let finished = 0;
  let send: DeletePerson | null | undefined;
  for (const p of await repo.pendingOutside(deps.db)) {
    try {
      if (!p.signinDone) {
        await deps.deleteSignIn(p.email);
        await repo.stampOutside(deps.db, p.driverId, "signin");
      }
      if (!p.analyticsDone) {
        if (send === undefined) send = await deps.analytics();
        if (send === null) continue; // not configured here: waits
        await send([p.sub]);
        await repo.stampOutside(deps.db, p.driverId, "analytics");
      }
      finished++;
    } catch (err) {
      const name = err instanceof Error ? err.name : "Error";
      logger.warn({ driverId: p.driverId, err: name }, "retention: an outside step failed; the next run finishes it");
      await repo.recordFailure(deps.db, p.driverId, name);
      if (out) out.failures++;
    }
  }
  return finished;
}
