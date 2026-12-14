import { json, pooled } from "@effy/edge-shared";

import { reviewHandler, setParamOf } from "../review/handler";
import { view } from "../review/repository";
import { installReviewParts } from "../review/parts";
import { setAccess } from "../review/service";
import { parseBody } from "../shared/handler-support";

installReviewParts();

/** Turn one review set's access on with an end date, or off. Administrator only (129 amendment B). */
export const handler = reviewHandler("admin", async (event, scope, sub) => {
  await setAccess(setParamOf(event), parseBody<Record<string, unknown>>(event.body), sub);
  return json(200, await view(pooled, true), scope);
});
