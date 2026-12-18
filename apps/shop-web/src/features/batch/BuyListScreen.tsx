import { useQuery } from "@tanstack/react-query"
import { Printer } from "lucide-react"

import {
  STORAGE_CLASS_WORDS,
  WAREHOUSE_WORDS,
  type ShopBuyListRowDTO,
} from "@effy/shared-types"
import { Button, Switch, toast } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { ErrorState } from "@effy/web-kit/console"
import { Bone, PageHeader } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { meQuery } from "@/features/shop-identity/queries"
import { track } from "@/lib/telemetry"

import { batchStateLine, dayWords, todayIso } from "./model"
import { BUY_LIST_ORDER, printBuyList, renderBuyList } from "./printBuyList"
import { PRINT_BLOCKED } from "./printPackSheets"
import { batchQuery, buyListQuery } from "./queries"

export type BuyListSearch = { date?: string; toBuyOnly?: true }

export function validateBuyListSearch(raw: Record<string, unknown>): BuyListSearch {
  const d = raw.date
  return {
    ...(typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? { date: d } : {}),
    ...(raw.toBuyOnly === true || raw.toBuyOnly === "true" ? { toBuyOnly: true as const } : {}),
  }
}

/** The buy list (134 B-06): everything in the day's packages, added up by product and size, grouped by storage. */
export function BuyListScreen({ search, onSearchChange }: { search: BuyListSearch; onSearchChange: (next: BuyListSearch) => void }) {
  const day = search.date ?? todayIso()
  const toBuyOnly = search.toBuyOnly === true
  const query = useQuery(buyListQuery(search.date, toBuyOnly))
  const batch = useQuery(batchQuery(search.date))
  const me = useQuery(meQuery)
  useTourPage("buy-list", { status: tourStatus(query) })

  const stateLine = batch.data ? batchStateLine(batch.data) : null

  function print() {
    if (!query.data) return
    const html = renderBuyList(query.data, {
      warehouse: me.data?.shop?.name ?? "",
      day: dayWords(day),
      stateLine: stateLine ?? "",
      printedAt: new Date().toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }),
    })
    if (!printBuyList(html, `Buy list · ${dayWords(day)}`)) {
      toast(PRINT_BLOCKED)
      return
    }
    track({ name: "buy_list_printed", rows: query.data.rows.length })
  }

  return (
    <div className="flex flex-col gap-6 max-md:gap-4">
      <PageHeader
        back={{ label: "Batch", link: { to: "/batch", search: search.date ? { date: search.date } : {} } }}
        title={`Buy list · ${dayWords(day)}`}
        description={stateLine ?? <Bone className="w-72" />}
        actions={
          <>
            <label data-tour="buy-list.only" className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <Switch
                checked={toBuyOnly}
                onCheckedChange={(on) => onSearchChange({ ...search, toBuyOnly: on ? true : undefined })}
              />
              {WAREHOUSE_WORDS.toBuyOnly}
            </label>
            <Button data-tour="buy-list.print" disabled={!query.data || query.data.rows.length === 0} onClick={print}>
              <Printer aria-hidden="true" />
              Print
            </Button>
          </>
        }
      />

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <StaticTable label="Buy list" columns={buyListColumns(false)} rows={[]} getRowId={(r) => r.variantId} loading />
      ) : query.data.rows.length === 0 ? (
        <p className="text-base text-muted-foreground">{WAREHOUSE_WORDS.nothingForDay}</p>
      ) : (
        BUY_LIST_ORDER.map((zone, i) => {
          const rows = query.data.rows.filter((r) => r.storage === zone)
          if (rows.length === 0) return null
          return (
            <section key={zone} className="flex flex-col gap-2">
              <h2 className="text-base font-semibold">{STORAGE_CLASS_WORDS[zone]}</h2>
              <StaticTable
                label={`Buy list · ${STORAGE_CLASS_WORDS[zone]}`}
                columns={buyListColumns(i === BUY_LIST_ORDER.findIndex((z) => query.data.rows.some((r) => r.storage === z)))}
                rows={rows}
                getRowId={(r) => r.variantId}
              />
            </section>
          )
        })
      )}
    </div>
  )
}

/** `first`: the first table on the page carries the tour's mark on its To buy column. */
function buyListColumns(first: boolean): EffyColumnDef<ShopBuyListRowDTO>[] {
  return [
    {
      id: "product",
      accessorFn: (r) => r.productName,
      header: "Product",
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.productName}
          {row.original.sizeLabel ? <span className="text-muted-foreground"> · {row.original.sizeLabel}</span> : null}
        </span>
      ),
      meta: { label: "Product", identifying: true, phone: "primary" },
    },
    {
      id: "sku",
      accessorFn: (r) => r.sku ?? "",
      header: "SKU",
      cell: ({ row }) => row.original.sku ?? "-",
      meta: { label: "SKU", align: "mono", priority: 2 },
    },
    {
      id: "quantity",
      accessorFn: (r) => r.quantity,
      header: "Quantity",
      cell: ({ row }) => row.original.quantity,
      meta: { label: "Quantity", align: "numeric" },
    },
    {
      id: "toBuy",
      accessorFn: (r) => r.toBuy,
      header: () => <span data-tour={first ? "buy-list.to-buy" : undefined}>To buy</span>,
      cell: ({ row }) => (
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          <b className="font-semibold">{row.original.toBuy}</b>
          {row.original.unknownLines > 0 ? (
            <span className="text-sm text-muted-foreground">{WAREHOUSE_WORDS.checkShelf}</span>
          ) : null}
        </span>
      ),
      meta: { label: "To buy", align: "numeric" },
    },
  ]
}
