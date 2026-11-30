import { announce } from "@effy/edge-shared/live";

import { noContent, pathId, phonesHandler } from "../phones/handler";
import { clearDriverPin, PHONES } from "../phones/service";

/** The driver is emailed; they choose a new PIN after their next email code. */
export const handler = phonesHandler("mutate", async (event, scope, sub) => {
  await clearDriverPin(pathId(event, "driverId"), sub);
  await announce([PHONES]);
  return noContent(scope);
});
