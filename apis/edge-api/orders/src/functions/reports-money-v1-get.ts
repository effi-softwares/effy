import type { APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";

import type { AuthedEvent } from "@effy/edge-shared";
import { json, query, unavailable, validationFailed } from "@effy/edge-shared";

import { requireWriter } from "../lib/guard";
import { MONEY_REPORTS, moneyReportCsv, parsePeriod, ReportInputError, type MoneyReport } from "../reports/money";

/** Pilot fix 28: a money export as CSV - sales by day, refunds, points, what each shop is owed. Admin/manager. */
export const handler = async (event: AuthedEvent, context: Context): Promise<APIGatewayProxyStructuredResultV2> => {
  const guard = await requireWriter(event, context);
  if (!guard.ok) return guard.response;
  const qs = event.queryStringParameters ?? {};
  const report = qs.report as MoneyReport;
  if (!MONEY_REPORTS.includes(report)) return validationFailed(guard.scope, `report is one of ${MONEY_REPORTS.join(", ")}`);
  try {
    const period = parsePeriod(qs.from, qs.to);
    return json(200, await moneyReportCsv({ query: (t, v) => query(t, v) }, report, period), guard.scope);
  } catch (err) {
    if (err instanceof ReportInputError) return validationFailed(guard.scope, err.message);
    guard.scope.log.error({ err, report }, "orders: money report failed");
    return unavailable(guard.scope);
  }
};
