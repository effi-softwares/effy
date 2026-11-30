import { withTransaction } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import { cancelCode } from "@effy/edge-shared/phones";

import { noContent, pathId, phonesHandler } from "../phones/handler";
import { PHONES } from "../phones/service";

export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  await withTransaction((tx) => cancelCode(tx, pathId(event, "codeId"), sub));
  await announce([PHONES]);
  return noContent(scope);
});
