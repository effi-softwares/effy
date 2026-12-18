import { useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronLeft, ChevronRight, FileText, ShoppingCart } from "lucide-react"

import {
  DELIVERED_BY_WORDS,
  PACKAGE_STATUSES,
  STATUS_WORD,
  WAREHOUSE_WORDS,
  movedToLine,
  type ShopBatchDTO,
  type ShopBatchPackageDTO,
} from "@effy/shared-types"
import { Badge, Button } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { ErrorState, PackageStatusPill } from "@effy/web-kit/console"
import { Bone, Loading, PageHeader } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { CantSupplyDialog } from "@/features/fulfillment/components/CantSupplyDialog"

import { addDays, batchStateLine, dayWords, todayIso, type BatchSearch } from "./model"
import { batchQuery } from "./queries"

/** Can't supply is offered while the package is still in the warehouse and still on the order. */
const cantSupplyable = (p: ShopBatchPackageDTO): boolean =>
  (p.status.status === "preparing" || p.status.status === "ready") && p.change?.kind !== "cancelled" && p.change?.kind !== "moved_away"

/** Today's batch (134 B-05): every package this warehouse packs for one day, one row each. */
export function BatchScreen({ search, onSearchChange }: { search: BatchSearch; onSearchChange: (next: BatchSearch) => void }) {
  const today = todayIso()
  const day = search.date ?? today
  const query = useQuery(batchQuery(search.date))
  const [target, setTarget] = useState<{ id: string; orderNumber: string } | null>(null)
  useTourPage("batch", { status: tourStatus(query) })

  const go = (n: number) => {
    const next = addDays(day, n)
    onSearchChange(next === today ? {} : { date: next })
  }
  const title = day === today ? "Today’s batch" : `Batch · ${dayWords(day)}`

  return (
    <div className="flex flex-col gap-6 max-md:gap-4">
      <PageHeader
        title={title}
        description={query.data ? <span data-tour="batch.state">{batchStateLine(query.data)}</span> : <Bone className="w-72" />}
        meta={
          <span data-tour="batch.day" className="gap-1!">
            <Button variant="outline" size="icon" aria-label="Day before" onClick={() => go(-1)}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="min-w-28 text-center font-medium text-foreground">{dayWords(day)}</span>
            <Button variant="outline" size="icon" aria-label="Day after" onClick={() => go(1)}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </span>
        }
        actions={
          <span data-tour="batch.print" className="contents">
            <Button variant="outline" asChild>
              <Link to="/batch/buy-list" search={search.date ? { date: search.date } : {}}>
                <ShoppingCart aria-hidden="true" />
                Buy list
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/batch/pack-sheets" search={search.date ? { date: search.date } : {}}>
                <FileText aria-hidden="true" />
                Pack sheets
              </Link>
            </Button>
          </span>
        }
      />

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.data?.closed ? (
            <p className="text-base font-medium">
              {query.data.closed.reason === "closed_day" ? WAREHOUSE_WORDS.closedThatDay : WAREHOUSE_WORDS.pausedThatDay}
            </p>
          ) : null}
          <BatchCounts batch={query.data} />
          <StaticTable
            label="Packages"
            columns={batchColumns((p) => setTarget({ id: p.fulfillmentId, orderNumber: p.orderNumber }))}
            rows={query.data?.packages ?? []}
            getRowId={(p) => p.fulfillmentId}
            loading={query.isPending}
            empty={WAREHOUSE_WORDS.nothingForDay}
          />
        </>
      )}

      {target ? (
        <CantSupplyDialog target={target} open onOpenChange={(o) => !o && setTarget(null)} onDone={() => setTarget(null)} />
      ) : null}
    </div>
  )
}

/** One line of counts, never cards: each word with its number, then who takes the packages away. */
function BatchCounts({ batch }: { batch: ShopBatchDTO | undefined }) {
  if (!batch) {
    return (
      <Loading label="Loading the counts">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {PACKAGE_STATUSES.slice(0, 4).map((s) => (
            <span key={s} className="flex items-baseline gap-2 text-sm text-muted-foreground">
              {STATUS_WORD[s]} <Bone kind="heading" className="h-5 w-6" />
            </span>
          ))}
        </div>
      </Loading>
    )
  }
  const shown = PACKAGE_STATUSES.filter((s) => batch.counts.byStatus[s] > 0)
  return (
    <div data-tour="batch.counts" className="flex flex-col gap-1">
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-2">
          <dt className="text-sm text-muted-foreground">Packages</dt>
          <dd className="text-xl font-semibold tabular-nums">{batch.counts.total}</dd>
        </div>
        {shown.map((s) => (
          <div key={s} className="flex items-baseline gap-2">
            <dt className="text-sm text-muted-foreground">{STATUS_WORD[s]}</dt>
            <dd className="text-xl font-semibold tabular-nums">{batch.counts.byStatus[s]}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">
        {DELIVERED_BY_WORDS.effy_driver} {batch.counts.effy} · {DELIVERED_BY_WORDS.courier} {batch.counts.courier}
        {batch.counts.waitingForRest ? ` · ${batch.counts.waitingForRest} ${WAREHOUSE_WORDS.waitingForRest.toLowerCase()}` : null}
      </p>
    </div>
  )
}

function ChangeBadge({ change }: { change: ShopBatchPackageDTO["change"] }) {
  if (!change) return null
  if (change.kind === "added_after_cutoff") return <Badge variant="warning">{WAREHOUSE_WORDS.addedAfterCutoff}</Badge>
  if (change.kind === "moved_away") return <Badge variant="outline">{movedToLine(dayWords(change.toDate))}</Badge>
  return <Badge variant="quiet">Cancelled</Badge>
}

export function batchColumns(onCantSupply: (p: ShopBatchPackageDTO) => void): EffyColumnDef<ShopBatchPackageDTO>[] {
  return [
    {
      id: "order",
      accessorFn: (p) => p.orderNumber,
      header: "Order",
      cell: ({ row }) => (
        <Link
          to="/orders/$fulfillmentId"
          params={{ fulfillmentId: row.original.fulfillmentId }}
          data-tour={row.index === 0 ? "batch.row" : undefined}
          className="font-mono font-semibold text-foreground no-underline hover:underline"
        >
          {row.original.orderNumber}
        </Link>
      ),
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
      cell: ({ row }) => (
        <span className="flex flex-wrap items-center gap-2">
          <PackageStatusPill view={row.original.status} />
          {row.original.waitingForRest ? <Badge variant="outline">{WAREHOUSE_WORDS.waitingForRest}</Badge> : null}
          <ChangeBadge change={row.original.change} />
        </span>
      ),
      meta: { label: "Status" },
    },
    {
      id: "bags",
      accessorFn: (p) => p.bagCount ?? -1,
      header: "Bags",
      cell: ({ row }) => (row.original.bagCount === null ? "-" : row.original.bagCount),
      meta: { label: "Bags", align: "numeric", priority: 2 },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) =>
        cantSupplyable(row.original) ? (
          <Button variant="ghost" size="sm" onClick={() => onCantSupply(row.original)}>
            {WAREHOUSE_WORDS.cantSupply}
          </Button>
        ) : null,
      meta: { label: "Actions", phone: "trail", className: "text-right" },
    },
  ]
}
