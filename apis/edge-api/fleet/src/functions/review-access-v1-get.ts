import { hasStaffRole, json, pooled } from "@effy/edge-shared";

import { reviewHandler } from "../review/handler";
import { view } from "../review/repository";

/** Settings › Review access: the switch, the four accounts and their readiness (129). */
export const handler = reviewHandler("read", async (_event, scope, sub) => json(200, await view(pooled, await hasStaffRole(sub, ["admin"])), scope));
