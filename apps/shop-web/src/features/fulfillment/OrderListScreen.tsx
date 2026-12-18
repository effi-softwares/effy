import { useEffect, useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Columns3, Download, SlidersHorizontal, Table2, X } from "lucide-react"

import {
  SHOP_ORDER_DELIVERED_BY,
  SHOP_ORDER_PAYMENT_STATES,
  SHOP_ORDER_RANGES,
  SHOP_ORDER_TABS,
} from "@effy/shared-types"
import { Button, TabsCount, toast } from "@effy/design-system/ui"
import { Facet, MoreActions, PageHeader, ViewSelect } from "@effy/web-kit/patterns"

import { track } from "@/lib/telemetry"

import { Segmented } from "@/components/console/primitives"

import { useNow } from "@/features/today/useNow"

import { BulkActions } from "./components/BulkActions"
import { OrderFiltersSheet } from "./components/OrderFiltersSheet"
import { OrderQueue, QUEUE_HELP } from "./components/OrderQueue"
import { OrderSearchBox } from "./components/OrderSearchBox"
import { OrderTable } from "./components/OrderTable"
import { ListPage, useListState } from "@effy/web-kit/data-table"
import {
  activeFilterCount,
  DELIVERED_BY_FILTER_LABEL,
  RANGE_LABEL,
  isFiltered,
  shopOrdersList,
  PAYMENT_LABEL,
  TAB_LABEL,
  toListQuery,
  validateOrdersSearch,
  type OrdersSearch,
} from "./orderConsole"
import { downloadOrdersCsv, exportOrdersCsv } from "./exportOrders"
import { orderListQuery } from "./queries"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

const NONE: ReadonlySet<string> = new Set()

export function OrderListScreen({
  search,
  onSearchChange,
}: {
  search: OrdersSearch
  onSearchChange: (next: OrdersSearch) => void
}) {
  const query = useQuery(orderListQuery(search))
  const { data } = query
  const state = useListState(shopOrdersList, search as Record<string, unknown>, (next) =>
    onSearchChange(validateOrdersSearch(next)),
  )
  // A selection is of what is listed: it survives paging and sorting, and starts again when the filters change (103).
  const { page: _p, size: _s, sort: _o, dir: _d, ...listed } = toListQuery(search) as Record<string, unknown>
  const searchKey = JSON.stringify(listed)
  const [selection, setSelection] = useState<{ key: string; ids: ReadonlySet<string> }>({
    key: searchKey,
    ids: new Set(),
  })
  const selected = selection.key === searchKey ? selection.ids : NONE
  const setSelected = (ids: ReadonlySet<string>) => setSelection({ key: searchKey, ids })
  const [exporting, setExporting] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const now = useNow(15_000)

  const tab = search.tab ?? "all"
  useEffect(() => {
    track({
      name: "shop_order_queue_viewed",
      state: tab === "all" || tab === "new" || tab === "picking" ? "active" : "completed",
    })
  }, [tab])

  function update(patch: Partial<OrdersSearch>, keepPage = false) {
    const next = { ...search, ...patch }
    if (!keepPage) delete next.page
    onSearchChange(validateOrdersSearch(next as Record<string, unknown>))
  }

  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const page = data?.page ?? search.page ?? 1
  const pageSize = data?.pageSize ?? 25
  const filtered = isFiltered(search)
  const dirty = filtered || tab !== "all"
  const filterCount = activeFilterCount(search)
  const countLabel = !data
    ? ""
    : total === 0
      ? "No matches"
      : `Showing ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + rows.length} of ${total}`

  function clearAll() {
    onSearchChange(validateOrdersSearch({ view: search.view, sort: search.sort, dir: search.dir }))
  }

  async function exportCsv() {
    setExporting(true)
    // The menu has closed by now, so this is the only sign that it is working.
    const id = toast.loading("Exporting orders…")
    try {
      const exported = await exportOrdersCsv(search)
      toast.success(`Exported ${exported} order${exported === 1 ? "" : "s"}`, { id })
    } catch {
      toast.error("The export couldn't be built. Try again in a moment.", { id })
    } finally {
      setExporting(false)
    }
  }

  const view = search.view === "table" ? "table" : "queue"
  useTourPage(view === "table" ? "orders-table" : "orders-queue", { status: tourStatus(query) })

  return (
    <ListPage>
      <PageHeader
        title="Orders"
        description={
          view === "queue" ? QUEUE_HELP : "Every order containing your shop's items, with where each one is up to."
        }
        actions={
          <>
            <Segmented
              tour="orders.view-switch"
              ariaLabel="Show orders as"
              value={view}
              onChange={(v) =>
                onSearchChange(
                  validateOrdersSearch({ ...search, view: v === "table" ? "table" : undefined } as Record<
                    string,
                    unknown
                  >),
                )
              }
              options={[
                {
                  value: "queue",
                  label: (
                    <>
                      <Columns3 aria-hidden="true" />
                      Queue
                    </>
                  ),
                },
                {
                  value: "table",
                  label: (
                    <>
                      <Table2 aria-hidden="true" />
                      Table
                    </>
                  ),
                },
              ]}
            />
            <MoreActions
              tour="page-more"
              actions={[
                {
                  label: "Export CSV",
                  icon: Download,
                  disabled: exporting || total === 0,
                  hint: exporting ? undefined : "No orders to export",
                  onSelect: () => void exportCsv(),
                },
              ]}
            />
          </>
        }
      />

      {view === "queue" ? (
        <OrderQueue search={search} now={now} onSearchChange={onSearchChange} />
      ) : (
        <>
          <OrderFiltersSheet
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            search={search}
            countLabel={countLabel}
            onChange={(patch) => update(patch)}
            onClearAll={() =>
              update({ range: undefined, payment: undefined, deliveredBy: undefined, attention: undefined })
            }
          />

          <OrderTable
            state={state}
            query={query}
            search={search}
            now={now}
            selected={selected}
            onSelect={setSelected}
            actions={
              <BulkActions
                rows={rows.filter((r) => selected.has(r.id))}
                selected={selected}
                onClear={() => setSelected(new Set())}
                onExport={downloadOrdersCsv}
              />
            }
            toolbar={
              <>
                <ViewSelect
                  tour="orders.status"
                  label="Order status"
                  value={tab}
                  onChange={(t) => update({ tab: t })}
                  options={SHOP_ORDER_TABS.map((t) => ({
                    value: t,
                    label: TAB_LABEL[t],
                    count: data?.counts[t],
                    attention: t === "new",
                  }))}
                />
                <OrderSearchBox value={search.q ?? ""} onChange={(q) => update({ q })} />
                <Facet
                  tour="orders.filters"
                  label="Placed"
                  className="max-lg:hidden"
                  anyLabel={RANGE_LABEL.any}
                  value={search.range ?? null}
                  options={SHOP_ORDER_RANGES.filter((r) => r !== "any").map((r) => ({
                    value: r,
                    label: RANGE_LABEL[r],
                  }))}
                  onChange={(range) => update({ range: range ?? undefined })}
                />
                <Facet
                  label="Goes with"
                  className="max-lg:hidden"
                  anyLabel={DELIVERED_BY_FILTER_LABEL.any}
                  value={search.deliveredBy ?? null}
                  options={SHOP_ORDER_DELIVERED_BY.filter((d) => d !== "any").map((d) => ({
                    value: d,
                    label: DELIVERED_BY_FILTER_LABEL[d],
                  }))}
                  onChange={(deliveredBy) => update({ deliveredBy: deliveredBy ?? undefined })}
                />
                <Facet
                  label="Payment"
                  className="max-lg:hidden"
                  value={search.payment ?? null}
                  options={SHOP_ORDER_PAYMENT_STATES.map((p) => ({ value: p, label: PAYMENT_LABEL[p] }))}
                  onChange={(payment) => update({ payment: payment ?? undefined })}
                />
                <Button
                  variant="outline"
                  className="lg:hidden"
                  data-tour="orders.filters-button"
                  onClick={() => setFiltersOpen(true)}
                >
                  <SlidersHorizontal aria-hidden="true" />
                  Filters
                  {filterCount > 0 ? <TabsCount tone="primary">{filterCount}</TabsCount> : null}
                </Button>
                {dirty ? (
                  <Button variant="ghost" onClick={clearAll}>
                    Clear filters
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </>
            }
          />
        </>
      )}
    </ListPage>
  )
}
