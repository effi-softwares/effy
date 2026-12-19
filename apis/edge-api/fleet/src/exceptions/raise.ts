// After the day's last run time (135, research R11): an order not delivered today is an exception. Its customer is told
// once that it is running late; the count is a metric and, past the threshold, an alarm.

import { emitMetric, type Transactor } from "@effy/edge-shared";
import { tellRunningLate } from "@effy/edge-shared/notifications";
import { loadRoutingSettings } from "@effy/edge-shared/routing";

import { LAST_RUN_PASSED, NOT_DELIVERED } from "./sql";

export interface ExceptionsPass {
  open: number;
  told: number;
  overThreshold: boolean;
}

/** `today` and `nowTime` ("HH:MM") on Effy's clock. Once per order and day (the notice's own dedupe). */
export async function raiseExceptions(transact: Transactor, today: string, nowTime: string): Promise<ExceptionsPass> {
  return transact(async (tx) => {
    const settings = await loadRoutingSettings(tx);
    const rows = (
      await tx.query<{ id: string; day: string }>(
        `SELECT o.id::text, o.delivery_date::text AS day
           FROM public."order" o
          WHERE ${NOT_DELIVERED("o", "$1", LAST_RUN_PASSED("$1", "$2"))}
          ORDER BY o.id`,
        [today, nowTime],
      )
    ).rows;
    let told = 0;
    for (const r of rows) told += await tellRunningLate(tx, r.id, r.day);
    const threshold = settings?.exceptionsAlertThreshold ?? 10;
    emitMetric("Effy/Fleet", "ExceptionsOpen", rows.length);
    emitMetric("Effy/Fleet", "ExceptionsOverThreshold", rows.length > threshold ? 1 : 0);
    return { open: rows.length, told, overThreshold: rows.length > threshold };
  });
}
