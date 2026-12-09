import { activityResponse } from "@effy/edge-shared";
import { reviewAccessActivitySource } from "@effy/edge-shared/review";

import { reviewHandler } from "../review/handler";

/** Review access's log, in the activity drawer (104). */
export const handler = reviewHandler("read", async (event, scope) =>
  activityResponse(event.queryStringParameters, scope, "bo-review-access", async () => reviewAccessActivitySource()),
);
