// Pilot fix 27: duty hours per driver per day, for payroll; `export=csv` answers the same as CSV. Admin/manager.
import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, preamble } from "@effy/edge-shared";

import { denied, guard, mapFleetError } from "../shared/handler-support";
import { driverHours, driverHoursCsv } from "../reports/driver-hours";

export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const scope = preamble(event, context);
  const g = await guard(event, scope, "mutate");
  if (denied(g)) return g.deny;
  try {
    const q = event.queryStringParameters ?? {};
    const report = await driverHours(q.from ?? "", q.to ?? "");
    return json(200, q.export === "csv" ? { csv: driverHoursCsv(report) } : report, scope);
  } catch (err) {
    return mapFleetError(err, scope);
  }
};
