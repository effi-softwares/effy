// Hourly (124): closes the record of a sign-in whose phone never came back after 03:00 to close it - the phone ends
// itself when it is next opened - and clears what PIN checking no longer needs.
import type { Context } from "aws-lambda";

import { logger, pooled, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { closeOvernight, purgePhoneTraces } from "@effy/edge-shared/phones";

import { PHONES } from "../phones/service";

export const handler = async (_event: unknown, context?: Context): Promise<void> => {
  if (context) context.callbackWaitsForEmptyEventLoop = false;
  const closed = await withTransaction((tx) => closeOvernight(tx));
  const purged = await purgePhoneTraces(pooled);
  if (closed > 0) await announce([PHONES]);
  logger.info({ closed, ...purged }, "phone sessions closed");
};
