// Resolves refunds whose submission to the provider never got an answer. Failures are thrown; the
// next run starts again from the database. 135 (R10): also refunds the items of every order that reached its delivery
// attempts limit - commerce holds the payment secret, so this is the only place that money moves.
import { logger } from "@effy/edge-shared";

import { refundService } from "../lib/wiring";

export const handler = async (): Promise<void> => {
  const outcome = await refundService.reconcile();
  const couldNotDeliver = await refundService.refundCouldNotDeliver();
  logger.info({ outcome, couldNotDeliver }, "refunds: reconcile pass complete");
  if (couldNotDeliver.failed > 0) throw new Error(`refunds: ${couldNotDeliver.failed} could-not-deliver refund(s) failed; the next pass retries`);
};
