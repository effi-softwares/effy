import { json, parseListQuery, pooled } from "@effy/edge-shared";
import { listPhones, PHONE_LIST_SPEC, phoneViewCounts } from "@effy/edge-shared/phones";

import { phonesHandler } from "../phones/handler";

/** Effy phones, a console list (103); `?views=only` answers both views' counts instead of a page. */
export const handler = phonesHandler("read", async (event, scope) => {
  const req = parseListQuery(event.queryStringParameters, PHONE_LIST_SPEC);
  if (req.viewsOnly) return json(200, { views: await phoneViewCounts(pooled, req) }, scope);
  return json(200, await listPhones(pooled, req), scope);
});
