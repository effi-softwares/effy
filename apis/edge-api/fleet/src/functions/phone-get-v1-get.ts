import { json, pooled } from "@effy/edge-shared";
import { phoneRecord } from "@effy/edge-shared/phones";

import { pathId, phonesHandler } from "../phones/handler";
import { notFound } from "../shared/errors";

export const handler = phonesHandler("read", async (event, scope) => {
  const record = await phoneRecord(pooled, pathId(event, "phoneId"));
  if (!record) throw notFound("phone not found");
  return json(200, record, scope);
});
