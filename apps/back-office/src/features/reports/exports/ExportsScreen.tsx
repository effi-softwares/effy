import { useState } from "react"

import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { OPERATING_TZ, type DriverHoursReportDTO } from "@effy/shared-types"
import { Button, DateField, toast } from "@effy/design-system/ui"
import { downloadCsv } from "@effy/web-kit/activity-log"
import { ErrorState } from "@effy/web-kit/console"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { PageHeader, Panel } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { canRecordOrderProgress } from "@/features/orders/access"
import { useSessionRoles } from "@/features/auth/useSessionRoles"

import { getDriverHours, getDriverHoursCsv, getMoneyReport, type MoneyReport } from "./repo"

const effyDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: OPERATING_TZ }).format(d)
const hours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`

type DriverTotal = DriverHoursReportDTO["drivers"][number]
const COLUMNS: EffyColumnDef<DriverTotal>[] = [
  { id: "driver", header: "Driver", cell: ({ row }) => row.original.driverName, meta: { label: "Driver", identifying: true } },
  { id: "days", header: "Days on duty", cell: ({ row }) => row.original.days, meta: { label: "Days on duty", align: "numeric" } },
  { id: "hours", header: "Hours", cell: ({ row }) => hours(row.original.minutes), meta: { label: "Hours", align: "numeric" } },
]

const MONEY: { report: MoneyReport; label: string; description: string }[] = [
  { report: "sales", label: "Sales by day", description: "Orders, items, discounts, delivery fees and totals, card and points." },
  { report: "refunds", label: "Refunds", description: "Every refund, its kind and reason, to card and as points, and its status." },
  { report: "points", label: "Points ledger", description: "Every points entry: credited, spent, returned, expired." },
  { report: "shops", label: "What each warehouse is owed", description: "At warehouse prices, for orders placed in the period, less what each was short of." },
  // 130: the lines on the card provider's payouts that disputes caused.
  { report: "disputes", label: "Card disputes", description: "Money a dispute took or returned, on the day it moved, with the fee." },
]

/**
 * Pilot fixes 27-28: the exports payroll and the books need. Driver hours from duty sessions, on Effy's days; money
 * exports as CSV. Administrators and managers only (the routes refuse anyone else).
 */
export function ExportsScreen() {
  const today = effyDay(new Date())
  const [from, setFrom] = useState(effyDay(new Date(Date.now() - 13 * 86_400_000)))
  const [to, setTo] = useState(today)
  const canSee = canRecordOrderProgress(useSessionRoles())
  const hoursQuery = useQuery({
    queryKey: ["reports", "driver-hours", from, to] as const,
    queryFn: () => getDriverHours(from, to),
    placeholderData: keepPreviousData,
    enabled: canSee,
  })
  useTourPage("reports-exports", { status: tourStatus({ isSuccess: !canSee || hoursQuery.isSuccess, isError: hoursQuery.isError }) })
  const [busy, setBusy] = useState<string | null>(null)

  async function download(key: string, stem: string, read: () => Promise<{ csv: string }>) {
    setBusy(key)
    try {
      downloadCsv((await read()).csv, `${stem}-${from}-to-${to}`)
    } catch {
      toast.error("Couldn't make that export. Try a shorter period, or again in a moment.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Exports"
        description="Driver hours for payroll, and the money exports for paying warehouses and reconciling payments."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label data-tour="exports.from" className="space-y-1 text-sm">
              <span className="text-muted-foreground">From</span>
              <DateField value={from} max={to} onChange={(v) => v && setFrom(v)} className="w-40" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted-foreground">To</span>
              <DateField value={to} min={from} max={today} onChange={(v) => v && setTo(v)} className="w-40" />
            </label>
          </div>
        }
      />
      {!canSee ? (
        <p className="text-sm text-muted-foreground">Only an administrator or manager can see exports.</p>
      ) : (
        <div className="space-y-6">
          <Panel
            tour="exports.hours"
            title="Driver hours"
            description="Time on duty, from each driver's duty sessions. A session past midnight counts on each day."
            actions={
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void download("hours", "driver-hours", () => getDriverHoursCsv(from, to))}>
                Download CSV
              </Button>
            }
            flush
          >
            {hoursQuery.isError ? (
              <ErrorState error={hoursQuery.error} onRetry={() => void hoursQuery.refetch()} />
            ) : (
              <StaticTable
                label="Driver hours"
                columns={COLUMNS}
                rows={hoursQuery.data?.drivers ?? []}
                getRowId={(r) => r.driverId}
                framed={false}
                loading={hoursQuery.isPending}
                loadingRows={3}
              />
            )}
          </Panel>
          <Panel tour="exports.money" title="Money" description="Each is a CSV for the period, with days on Effy's clock.">
            <ul className="divide-y divide-border">
              {MONEY.map((m) => (
                <li key={m.report} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="text-sm font-medium">{m.label}</p>
                    <p className="text-sm text-muted-foreground">{m.description}</p>
                  </div>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void download(m.report, m.report, () => getMoneyReport(m.report, from, to))}>
                    Download CSV
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  )
}
