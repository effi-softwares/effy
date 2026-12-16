import type { DriverHoursReportDTO } from "@effy/shared-types"

import { api } from "@/lib/api"

/** Pilot fix 27. */
export function getDriverHours(from: string, to: string): Promise<DriverHoursReportDTO> {
  return api.get<DriverHoursReportDTO>(`/fleet/v1/reports/driver-hours?${new URLSearchParams({ from, to })}`)
}
export function getDriverHoursCsv(from: string, to: string): Promise<{ csv: string }> {
  return api.get<{ csv: string }>(`/fleet/v1/reports/driver-hours?${new URLSearchParams({ from, to, export: "csv" })}`)
}

/** Pilot fix 28. */
export type MoneyReport = "sales" | "refunds" | "points" | "shops" | "disputes"
export function getMoneyReport(report: MoneyReport, from: string, to: string): Promise<{ csv: string; rows: number }> {
  return api.get<{ csv: string; rows: number }>(`/orders/v1/reports/money?${new URLSearchParams({ report, from, to })}`)
}
