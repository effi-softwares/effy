// GET /driver/v1/notifications (110). The audience is fixed, so only the driver authorizer reaches it.
import { makeInboxHandlers } from "@effy/edge-shared/notifications";

import { gated } from "../driver/guard";

export const handler = gated(makeInboxHandlers("driver").list);
