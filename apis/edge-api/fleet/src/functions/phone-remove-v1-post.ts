import { json, pooled } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { phoneRecord } from "@effy/edge-shared/phones";

import { pathId, phonesHandler, revisionOf } from "../phones/handler";
import { PHONES, removeAndSignOut } from "../phones/service";
import { parseBody } from "../shared/handler-support";

/** Whoever is signed in on it is signed out of every phone, at once. */
export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  const phoneId = pathId(event, "phoneId");
  const body = parseBody<Record<string, unknown>>(event.body);
  await removeAndSignOut({ phoneId, reason: body.reason, revision: revisionOf(body), actorSub: sub });
  await announce([PHONES]);
  return json(200, await phoneRecord(pooled, phoneId), scope);
});
