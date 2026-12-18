import { useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Loader2, Printer } from "lucide-react"

import { DELIVERED_BY_WORDS, WAREHOUSE_WORDS, type ShopBatchPackageDTO } from "@effy/shared-types"
import { Button, toast } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { ErrorState, PackageStatusPill } from "@effy/web-kit/console"
import { Bone, PageHeader } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { track } from "@/lib/telemetry"

import { batchStateLine, dayWords, todayIso, type BatchSearch } from "./model"
import { PRINT_BLOCKED, printPackSheets } from "./printPackSheets"
import { batchQuery } from "./queries"

/** A package gets a sheet while it is still the warehouse's to pack: not cancelled, not moved to another day, not gone. */
export const getsASheet = (p: ShopBatchPackageDTO): boolean =>
  (p.status.status === "preparing" || p.status.status === "ready") && p.change?.kind !== "cancelled" && p.change?.kind !== "moved_away"

/** Pack sheets (134 B-07): one sheet per package of the day, printed in one go - every page, never capped. */
export function PackSheetsScreen({ search }: { search: BatchSearch }) {
  const day = search.date ?? todayIso()
  const query = useQuery(batchQuery(search.date))
  const [printing, setPrinting] = useState(false)
  useTourPage("pack-sheets", { status: tourStatus(query) })

  const rows = (query.data?.packages ?? []).filter(getsASheet)

  async function printAll() {
    setPrinting(true)
    try {
      const { found, printed } = await printPackSheets({ date: day })
      if (found === 0) {
        toast(WAREHOUSE_WORDS.nothingForDay)
        return
      }
      if (printed === 0) {
        toast(PRINT_BLOCKED)
        return
      }
      track({ name: "pack_sheets_printed", scope: "batch", count: printed })
    } catch {
      toast("The pack sheets couldn’t be read. Try again.")
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 max-md:gap-4">
      <PageHeader
        back={{ label: "Batch", link: { to: "/batch", search: search.date ? { date: search.date } : {} } }}
        title={`Pack sheets · ${dayWords(day)}`}
        description={query.data ? batchStateLine(query.data) : <Bone className="w-72" />}
        actions={
          <Button data-tour="pack-sheets.print" disabled={printing || rows.length === 0} onClick={() => void printAll()}>
            {printing ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Printer aria-hidden="true" />}
            Print all
          </Button>
        }
      />

      <p data-tour="pack-sheets.mark" className="text-sm text-muted-foreground">
        <b className="font-semibold text-foreground">{WAREHOUSE_WORDS.notOnShelf}</b> marks a line to take from the buy list.
      </p>

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <StaticTable
          label="Pack sheets"
          columns={COLUMNS}
          rows={rows}
          getRowId={(p) => p.fulfillmentId}
          loading={query.isPending}
          empty={WAREHOUSE_WORDS.nothingForDay}
        />
      )}
    </div>
  )
}

const COLUMNS: EffyColumnDef<ShopBatchPackageDTO>[] = [
  {
    id: "order",
    accessorFn: (p) => p.orderNumber,
    header: "Order",
    cell: ({ row }) => <span className="font-mono font-semibold">{row.original.orderNumber}</span>,
    meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
  },
  {
    id: "by",
    accessorFn: (p) => p.deliveredBy,
    header: "Goes with",
    cell: ({ row }) =>
      row.original.deliveredBy === "courier" ? WAREHOUSE_WORDS.courierSendByHand : DELIVERED_BY_WORDS.effy_driver,
    meta: { label: "Goes with" },
  },
  {
    id: "status",
    accessorFn: (p) => p.status.status,
    header: "Status",
    cell: ({ row }) => <PackageStatusPill view={row.original.status} />,
    meta: { label: "Status" },
  },
]
