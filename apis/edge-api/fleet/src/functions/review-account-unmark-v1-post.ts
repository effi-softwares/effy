import { json, pooled } from "@effy/edge-shared";

import { reviewHandler, slotOf } from "../review/handler";
import { view } from "../review/repository";
import { installReviewParts } from "../review/parts";
import { unmarkSlot } from "../review/service";

installReviewParts();

/** Unmark a review account; a driver's code, grant, sessions and demo work go with it. Administrator only (129). */
export const handler = reviewHandler("admin", async (event, scope, sub) => {
  await unmarkSlot(slotOf(event), sub);
  return json(200, await view(pooled, true), scope);
});
