import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { internal, json, notFound } from "@effy/edge-shared";

import { DisputeNotFoundError, getDispute } from "../disputes/service";
import { requireWriter } from "../lib/guard";

/** 130: one card dispute - its history, money, held refunds and the link to answer it in the provider. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireWriter(event, context);
  if (!guard.ok) return guard.response;
  try {
    return json(200, await getDispute(event.pathParameters?.disputeId ?? ""), guard.scope);
  } catch (err) {
    if (err instanceof DisputeNotFoundError) return notFound(guard.scope);
    guard.scope.log.error({ err }, "orders: dispute read failed");
    return internal(guard.scope);
  }
};
