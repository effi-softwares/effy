import { json } from "@effy/edge-shared";

import { reviewHandler, setParamOf } from "../review/handler";
import { newPhoneSetupCode } from "../review/service";

/**
 * A new review phone setup code for a review set (129 A, amendment B): a store reviewer makes their own phone one of that
 * set's review Effy phones with it while the set's access is on. ⚠ Carries the code once: it is never logged, stored or
 * shown again. Administrator only.
 */
export const handler = reviewHandler("admin", async (event, scope, sub) => json(201, await newPhoneSetupCode(setParamOf(event), sub), scope));
