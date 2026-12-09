import { json, pooled } from "@effy/edge-shared";

import { reviewHandler } from "../review/handler";
import { reviewOrders } from "../review/repository";

/** Orders placed by review customers, newest first (129). */
export const handler = reviewHandler("read", async (_event, scope) => json(200, await reviewOrders(pooled), scope));
