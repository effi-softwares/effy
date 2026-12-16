// 131: nightly - a departed driver's data, on the operator's periods.
import type { Context } from "aws-lambda";

import { analyticsDeleter, logger, pooled } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";

import { deleteDriverUser } from "../drivers/cognito";
import { runRetention } from "../retention/job";
import { remindHold } from "../retention/mail";

export const handler = async (_event: unknown, context?: Context): Promise<void> => {
  const out = await runRetention({
    db: pooled,
    deleteSignIn: deleteDriverUser,
    analytics: () => analyticsDeleter(),
    remindHold,
    timeLeft: () => context?.getRemainingTimeInMillis() ?? Number.POSITIVE_INFINITY,
  });
  logger.info(out, "retention: driver data");
  // A driver page open in back-office re-reads its dates and "Erased" fields.
  if (out.erased > 0 || out.anonymised > 0) await announce([{ scope: "ops", kind: "dispatch" }]);
};
