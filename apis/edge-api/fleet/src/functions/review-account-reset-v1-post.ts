import { json, pooled } from "@effy/edge-shared";

import { reviewHandler, slotOf } from "../review/handler";
import { installReviewParts } from "../review/parts";
import { view } from "../review/repository";
import { resetSlot } from "../review/service";

installReviewParts();

/** Reset a review driver's demo work, or a review customer's history, saved address and points. Administrator only (129). */
export const handler = reviewHandler("admin", async (event, scope, sub) => {
  await resetSlot(slotOf(event), sub);
  return json(202, await view(pooled, true), scope);
});
