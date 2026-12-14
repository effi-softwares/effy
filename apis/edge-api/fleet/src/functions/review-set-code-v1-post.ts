import { json } from "@effy/edge-shared";

import { reviewHandler, setParamOf } from "../review/handler";
import { newCode } from "../review/service";

/**
 * A new driver code for a review set: both its drivers sign in with it (129 amendment B). ⚠ The only response that ever
 * carries a driver code: it is never logged, stored or shown again. Administrator only.
 */
export const handler = reviewHandler("admin", async (event, scope, sub) => json(201, await newCode(setParamOf(event), sub), scope));
