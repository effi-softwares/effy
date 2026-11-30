import { json, parseListQuery, pooled } from "@effy/edge-shared";
import { listPhoneSessions, PHONE_SESSION_LIST_SPEC } from "@effy/edge-shared/phones";

import { pathId, phonesHandler } from "../phones/handler";

/** Sign-ins on one phone, newest first, a console list (103). */
export const handler = phonesHandler("read", async (event, scope) =>
  json(200, await listPhoneSessions(pooled, pathId(event, "phoneId"), parseListQuery(event.queryStringParameters, PHONE_SESSION_LIST_SPEC)), scope),
);
