// PUBLIC to the gateway, phone-signed (124): "Who's driving?" for a registered phone nobody is signed in on.
import { json, pooled } from "@effy/edge-shared";
import { roster } from "@effy/edge-shared/phones";

import { phoneSigned } from "../phone/handler-support";

export const handler = phoneSigned(async (_event, phone, scope) => json(200, await roster(pooled, phone), scope));
