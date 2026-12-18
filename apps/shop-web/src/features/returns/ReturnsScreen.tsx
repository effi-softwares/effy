import { useState } from "react"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react"

import {
  WAREHOUSE_WORDS,
  type ReadOutcome,
  type ReturnComingDTO,
  type ReturnRecentDTO,
} from "@effy/shared-types"
import { Badge } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { ErrorState } from "@effy/web-kit/console"
import { PageHeader } from "@effy/web-kit/patterns"
import { ScanField } from "@effy/web-kit/scanner"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { returnScanError } from "@/features/fulfillment/errorText"
import { invalidateOrders } from "@/features/fulfillment/queries"
import { track } from "@/lib/telemetry"

import { returnsQuery } from "./queries"
import { scanReturns } from "./repo"

/** What one read of a returned bag means, in the warehouse's words. */
export const RETURN_OUTCOME_WORDS: Record<ReadOutcome, string> = {
  accepted: "Back in",
  already_counted: "Already scanned in",
  belongs_elsewhere: WAREHOUSE_WORDS.belongsElsewhere,
  not_on_this_work: WAREHOUSE_WORDS.notComingBack,
  voided: "This label was replaced - scan the bag's new label",
  cancelled: "This order was cancelled",
  not_a_label: "That isn't an Effy bag label",
  not_found: "No bag has that code",
}

type ResultLine = { id: string; raw: string; ok: boolean; text: string }

const when = (iso: string) => new Date(iso).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

/** Returned bags (134 B-12): scan each bag a driver brings back; what is still coming, and what is already in. */
export function ReturnsScreen() {
  const queryClient = useQueryClient()
  const query = useQuery(returnsQuery)
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<ResultLine[]>([])
  useTourPage("returns", { status: tourStatus(query) })

  async function onRead(raw: string, method: "scan" | "typed") {
    const code = raw.trim()
    if (!code) return
    setBusy(true)
    try {
      const out = await scanReturns([{ raw: code, method }])
      const r = out.reads[0]
      if (r) {
        track({ name: "return_scanned", outcome: r.outcome })
        const ok = r.outcome === "accepted" || r.outcome === "already_counted"
        const text = [
          r.orderNumber,
          RETURN_OUTCOME_WORDS[r.outcome],
          r.outcome === "accepted" && r.packageComplete ? "every bag of this order is back" : null,
        ]
          .filter(Boolean)
          .join(" · ")
        setLines((l) => [{ id: r.clientReadId, raw: code, ok, text }, ...l].slice(0, 20))
      }
    } catch (err) {
      setLines((l) => [{ id: crypto.randomUUID(), raw: code, ok: false, text: returnScanError(err) }, ...l].slice(0, 20))
    } finally {
      setBusy(false)
      invalidateOrders(queryClient)
    }
  }

  return (
    <div className="flex flex-col gap-6 max-md:gap-4">
      <PageHeader title="Returned bags" description="Bags drivers bring back after a delivery that didn't happen." />

      <section data-tour="returns.scan" className="flex max-w-xl flex-col gap-3">
        <ScanField
          accept={(t) => t.trim().length >= 3}
          onRead={({ raw, method }) => void onRead(raw, method)}
          placeholder="Scan a bag label, or type its code"
          label="Scan a returned bag"
          size="large"
          disabled={busy}
        />
        {busy ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Checking the bag…
          </p>
        ) : null}
        {lines.length > 0 ? (
          <ul aria-live="polite" className="flex flex-col">
            {lines.map((l) => (
              <li key={l.id} className="flex items-start gap-2 border-t py-2 text-sm first:border-t-0">
                {l.ok ? (
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 flex-none text-success" />
                ) : (
                  <CircleAlert aria-hidden="true" className="mt-0.5 size-4 flex-none text-destructive" />
                )}
                <span>
                  <span className="font-mono">{l.raw}</span> · {l.text}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <section data-tour="returns.coming" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Coming back</h2>
            <StaticTable
              label="Coming back"
              columns={COMING}
              rows={query.data?.coming ?? []}
              getRowId={(r) => r.fulfillmentId}
              loading={query.isPending}
              loadingRows={2}
              empty="No bags on their way back"
            />
          </section>
          <section data-tour="returns.recent" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Returned</h2>
            <StaticTable
              label="Returned"
              columns={RECENT}
              rows={query.data?.recent ?? []}
              getRowId={(r) => `${r.fulfillmentId}:${r.attempt}`}
              loading={query.isPending}
              loadingRows={2}
              empty="Nothing returned in the last two weeks"
            />
          </section>
        </>
      )}
    </div>
  )
}

const orderCell = (id: string, orderNumber: string) => (
  <Link
    to="/orders/$fulfillmentId"
    params={{ fulfillmentId: id }}
    className="font-mono font-semibold text-foreground no-underline hover:underline"
  >
    {orderNumber}
  </Link>
)

const COMING: EffyColumnDef<ReturnComingDTO>[] = [
  {
    id: "order",
    accessorFn: (r) => r.orderNumber,
    header: "Order",
    cell: ({ row }) => orderCell(row.original.fulfillmentId, row.original.orderNumber),
    meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
  },
  {
    id: "attempt",
    accessorFn: (r) => r.attempt,
    header: "Attempt",
    cell: ({ row }) => row.original.attempt,
    meta: { label: "Attempt", align: "numeric" },
  },
  {
    id: "bags",
    accessorFn: (r) => r.bagsIn,
    header: "Bags in",
    cell: ({ row }) => `${row.original.bagsIn} of ${row.original.bagsExpected}`,
    meta: { label: "Bags in", align: "numeric" },
  },
]

const RECENT: EffyColumnDef<ReturnRecentDTO>[] = [
  {
    id: "order",
    accessorFn: (r) => r.orderNumber,
    header: "Order",
    cell: ({ row }) => orderCell(row.original.fulfillmentId, row.original.orderNumber),
    meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
  },
  {
    id: "returned",
    accessorFn: (r) => r.returnedAt,
    header: "Returned",
    cell: ({ row }) => when(row.original.returnedAt),
    meta: { label: "Returned" },
  },
  {
    id: "next",
    accessorFn: (r) => r.next,
    header: "Next",
    cell: ({ row }) =>
      row.original.next === "dispose" ? (
        <Badge variant="destructive">{WAREHOUSE_WORDS.dispose}</Badge>
      ) : (
        <Badge variant="outline">{WAREHOUSE_WORDS.willRetry}</Badge>
      ),
    meta: { label: "Next", phone: "badge" },
  },
]
