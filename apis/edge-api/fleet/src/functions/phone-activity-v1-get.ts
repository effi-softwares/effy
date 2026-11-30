import { activityResponse } from "@effy/edge-shared";
import { phoneActivitySource } from "@effy/edge-shared/phones";

import { pathId, phonesHandler } from "../phones/handler";

/** The phone's activity, in the activity drawer (104). */
export const handler = phonesHandler("read", async (event, scope) =>
  activityResponse(event.queryStringParameters, scope, "bo-phone", async () => phoneActivitySource(pathId(event, "phoneId"))),
);
