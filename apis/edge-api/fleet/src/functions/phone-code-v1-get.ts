import { json, pooled } from "@effy/edge-shared";
import { codeState } from "@effy/edge-shared/phones";

import { pathId, phonesHandler } from "../phones/handler";
import { notFound } from "../shared/errors";

/** Has the phone used it yet? Re-read on the `phones` update, never on a timer. */
export const handler = phonesHandler("read", async (event, scope) => {
  const state = await codeState(pooled, pathId(event, "codeId"));
  if (!state) throw notFound("code not found");
  return json(200, state, scope);
});
