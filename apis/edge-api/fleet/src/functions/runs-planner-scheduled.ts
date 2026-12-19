// 135: every minute - today's runs planned at their times, missed runs marked, unstarted routes released after midnight,
// and exceptions raised after the last run (research R4, R11).
import { logger, withTransaction, type Transactor } from "@effy/edge-shared";

import { plannerPass } from "../runs/planner";

const transact: Transactor = (fn) => withTransaction(fn);

export const handler = async (): Promise<void> => {
  const out = await plannerPass(transact, new Date());
  logger.info(
    { today: out.today, planned: out.planned.length, failed: out.failed.length, released: out.released, missed: out.missed, exceptions: out.exceptions },
    "runs: planner pass",
  );
};
