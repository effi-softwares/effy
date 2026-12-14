import { json, pooled } from "@effy/edge-shared";

import { reviewHandler } from "../review/handler";
import { view } from "../review/repository";
import { installReviewParts } from "../review/parts";
import { setAccess } from "../review/service";
import { parseBody } from "../shared/handler-support";

installReviewParts();

/** Turn review access on with an end date, or off. Administrator only (129). */
export const handler = reviewHandler("admin", async (event, scope, sub) => {
  await setAccess(parseBody<Record<string, unknown>>(event.body), sub);
  return json(200, await view(pooled, true), scope);
});
