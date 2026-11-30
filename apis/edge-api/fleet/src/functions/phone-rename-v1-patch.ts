import { json, pooled, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { phoneRecord, renamePhone } from "@effy/edge-shared/phones";

import { pathId, phonesHandler, revisionOf } from "../phones/handler";
import { PHONES } from "../phones/service";
import { parseBody } from "../shared/handler-support";

export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  const phoneId = pathId(event, "phoneId");
  const body = parseBody<Record<string, unknown>>(event.body);
  await withTransaction((tx) => renamePhone(tx, { phoneId, name: body.name, revision: revisionOf(body), actorSub: sub }));
  await announce([PHONES]);
  return json(200, await phoneRecord(pooled, phoneId), scope);
});
