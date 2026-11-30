import { json, withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { createCode } from "@effy/edge-shared/phones";

import { phonesHandler } from "../phones/handler";
import { PHONES } from "../phones/service";
import { parseBody } from "../shared/handler-support";

/** The code is in this answer and nowhere else. */
export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  const body = parseBody<Record<string, unknown>>(event.body);
  const made = await withTransaction((tx) => createCode(tx, { name: body.name, actorSub: sub }));
  await announce([PHONES]);
  return json(201, made, scope);
});
