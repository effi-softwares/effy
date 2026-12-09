import { json, pooled } from "@effy/edge-shared";

import { reviewHandler, slotOf } from "../review/handler";
import { view } from "../review/repository";
import { markSlot } from "../review/service";

/** Mark the account at a review slot's approved address. Administrator only (129). */
export const handler = reviewHandler("admin", async (event, scope, sub) => {
  await markSlot(slotOf(event), sub);
  return json(200, await view(pooled, true), scope);
});
