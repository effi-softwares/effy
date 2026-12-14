import { json } from "@effy/edge-shared";

import { reviewHandler, slotOf } from "../review/handler";
import { newCode } from "../review/service";

/**
 * A new code for a review driver (129). ⚠ The only response that ever carries a code: it is never logged, stored or
 * shown again. Administrator only.
 */
export const handler = reviewHandler("admin", async (event, scope, sub) => json(201, await newCode(slotOf(event), sub), scope));
