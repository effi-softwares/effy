// Every five minutes (129): the review grants, demo work kept open, review orders cancelled after 24 hours; once a day
// after 03:00 on Effy's clock, review customers' points and history.
import type { Context } from "aws-lambda";

import { logger } from "@effy/edge-shared";

import { installReviewParts } from "../review/parts";
import { runUpkeep } from "../review/upkeep";

installReviewParts();

export const handler = async (_event: unknown, context?: Context): Promise<void> => {
  if (context) context.callbackWaitsForEmptyEventLoop = false;
  const outcome = await runUpkeep();
  logger.info({ outcome }, "review upkeep");
};
