// 135: POST /driver/v1/stops/{stopId}/proof/presign - an upload slot for a drop's photo or signature, or a failed
// drop's door photo, under proof/<stopId>/.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import { json, MediaValidationError, parseJsonBody, problem, type AuthedEvent } from "@effy/edge-shared";

import { authenticate } from "../driver/guard";
import { presignProof } from "../route/service";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await authenticate(event, context);
  if (!guard.ok) return guard.response;
  const stopId = event.pathParameters?.stopId ?? "";
  const body = parseJsonBody<Record<string, unknown>>(event.body).value ?? {};
  try {
    const slot = await presignProof(guard.driver, stopId, body);
    if (!slot) return problem(404, "not_found", "That stop isn't on your route", "no such drop", guard.scope);
    return json(200, slot, guard.scope);
  } catch (err) {
    if (err instanceof MediaValidationError) return problem(422, "proof_invalid", "Check the picture", err.message, guard.scope, err.fields);
    throw err;
  }
};
