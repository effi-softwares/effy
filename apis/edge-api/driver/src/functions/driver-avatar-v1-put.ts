// A driver chooses the picture they are shown as (125).
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, parseJsonBody, refused, unavailable, type AuthedEvent } from "@effy/edge-shared";
import type { AvatarRequest } from "@effy/shared-types";

import { authenticate } from "../driver/guard";
import { chooseAvatar, toMeDTO } from "../driver/service";
import { hubPlace } from "../work/service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const { scope, driver } = guard;
  const body = parseJsonBody<Partial<AvatarRequest>>(event.body).value ?? {};
  try {
    const chosen = await chooseAvatar(driver, body.avatar);
    if (!chosen) return refused(scope, 422, "avatar_not_offered", "choose one of the avatars offered");
    return json(200, toMeDTO(chosen, await hubPlace()), scope);
  } catch (err) {
    scope.log.error({ err, driverId: driver.id }, "avatar: not saved");
    return unavailable(scope);
  }
};
