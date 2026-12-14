import { json } from "@effy/edge-shared";

import { reviewHandler } from "../review/handler";
import { newPhoneSetupCode } from "../review/service";

/**
 * A new review phone setup code (129 A, constitution v4.5.0): a store reviewer makes their own phone a review Effy phone
 * with it while review access is on. ⚠ Carries the code once: it is never logged, stored or shown again. Administrator only.
 */
export const handler = reviewHandler("admin", async (_event, scope, sub) => json(201, await newPhoneSetupCode(sub), scope));
