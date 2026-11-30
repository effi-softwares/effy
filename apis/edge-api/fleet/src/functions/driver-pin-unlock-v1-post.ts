import { announce } from "@effy/edge-shared/live";

import { noContent, pathId, phonesHandler } from "../phones/handler";
import { PHONES, unlockDriverPin } from "../phones/service";

export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  await unlockDriverPin(pathId(event, "driverId"), sub);
  await announce([PHONES]);
  return noContent(scope);
});
