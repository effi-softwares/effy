import { useQuery } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { Package } from "lucide-react"

import {
  ADMIN_ORDER_DELIVERY_FILTERS,
  addDays,
  formatDeliveryDay,
  melbourneDate,
  type AdminOrderViewCountsDTO,
} from "@effy/shared-types"
import { PackageStatusPill } from "@effy/web-kit/console"
import {
  DataTable,
  DateRangeFacet,
  Facet,
  ListPage,
  listQueryOptions,
  ResetFilters,
  SearchBox,
  useListState,
  viewsQueryOptions,
  ViewSelect,
  isFiltered,
  type EffyColumnDef,
} from "@effy/web-kit/data-table"
import { PageHeader } from "@effy/web-kit/patterns"
import { moment, money } from "@/lib/format"
import { shopListQuery } from "@/features/shops/queries"

import {
  ORDER_LIST_STATUSES,
  ORDER_LIST_VIEWS,
  ORDER_STATUS_LABEL,
  ORDERS_LIST_KEY,
  ordersList,
  type OrderListView,
} from "./list"
import { AWAITING_LABEL, DELIVERY_FILTER_LABEL, deliveryTypeText, STAGE_LABEL, type OrderSummary } from "./model"
import { fetchOrderPage, fetchOrderViews } from "./repo"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

const VIEW_LABEL: Record<OrderListView, string> = {
  all: "All orders",
  arrival: AWAITING_LABEL.arrival,
  refund: AWAITING_LABEL.refund_decision,
}

/** Which count answers which view. */
const VIEW_COUNT: Record<OrderListView, keyof AdminOrderViewCountsDTO> = {
  all: "all",
  arrival: "arrival",
  refund: "refundDecision",
}

/** The delivery-day filter's choices: a few days back (late orders) to two weeks ahead, on Effy's clock. */
function deliveryDayOptions(now = new Date()) {
  const today = melbourneDate(now)
  return Array.from({ length: 18 }, (_, i) => addDays(today, i - 3)).map((day) => ({
    value: day,
    label: day === today ? `Today · ${formatDeliveryDay(day)}` : formatDeliveryDay(day),
  }))
}

const columns: EffyColumnDef<OrderSummary>[] = [
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => (
      <>
        {row.original.orderNumber}
        <span className="mt-0.5 block font-sans text-sm font-normal text-muted-foreground">
          {row.original.itemCount} {row.original.itemCount === 1 ? "item" : "items"}
        </span>
      </>
    ),
    meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
  },
  {
    id: "placed",
    header: "Placed",
    cell: ({ row }) => <span className="text-muted-foreground">{moment(row.original.placedAt)}</span>,
    meta: { label: "Placed", sortKey: "placed", phone: "meta" },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => <span className="block max-w-[28ch] truncate" title={row.original.customerEmail}>{row.original.customerEmail}</span>,
    meta: { label: "Customer", priority: 2, phone: "meta" },
  },
  {
    id: "delivery",
    header: "Delivery",
    cell: ({ row }) => {
      const o = row.original
      return (
        <>
          <span>{deliveryTypeText(o.deliveryType)}</span>
          {o.deliveryDate ? (
            <span className="mt-0.5 block text-sm text-muted-foreground tabular-nums">{formatDeliveryDay(o.deliveryDate)}</span>
          ) : null}
        </>
      )
    },
    meta: { label: "Delivery", phone: "meta" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (row.original.statusView ? <PackageStatusPill view={row.original.statusView} showDetail={false} icons /> : "-"),
    meta: { label: "Status", phone: "badge" },
  },
  {
    id: "next",
    header: "Next step",
    cell: ({ row }) => {
      const o = row.original
      return (
        <>
          {o.awaiting ? <span className="font-medium">{AWAITING_LABEL[o.awaiting]}</span> : <span className="text-muted-foreground">Complete</span>}
          <span className="mt-0.5 block text-sm text-muted-foreground">Customer sees: {STAGE_LABEL[o.stage] ?? o.stage}</span>
        </>
      )
    },
    meta: { label: "Next step", priority: 2, phone: "meta" },
  },
  {
    id: "total",
    header: "Total",
    cell: ({ row }) => <span className="font-medium">{money(row.original.grandTotalAmount, row.original.currency)}</span>,
    meta: { label: "Total", align: "numeric", sortKey: "total", phone: "trail" },
  },
]

export function OrdersListScreen() {
  const state = useListState(ordersList, useSearch({ strict: false }))
  const f = state.view.filters
  const input = { key: ORDERS_LIST_KEY, list: ordersList, view: state.view, cursor: state.cursor, fetch: fetchOrderPage }
  const query = useQuery(listQueryOptions(input))
  useTourPage("orders", { status: tourStatus(query) })
  const counts = useQuery(viewsQueryOptions({ key: ORDERS_LIST_KEY, list: ordersList, view: state.view, except: ["view"], fetch: fetchOrderViews }))
  const shops = useQuery(shopListQuery({ page: 1, pageSize: 100 }))
  const view: OrderListView = f.view ?? "all"

  return (
    <ListPage
      header={
        <PageHeader
          title="Orders"
          description="Every paid order with its current status, its delivery day and who delivers it."
        />
      }
    >
      <DataTable
        app="back-office"
        label="Orders"
        list={ordersList}
        state={state}
        columns={columns}
        query={query}
        viewFilters={["view"]}
        rowHref={(o) => ({ to: "/orders/$orderId", params: { orderId: o.id } })}
        empty={{ icon: Package, title: "No orders yet", description: "Paid orders appear here as they arrive." }}
        toolbar={
          <>
            <ViewSelect tour="orders.views"
              label="Order views"
              value={view}
              onChange={(v) => state.setFilter("view", v === "all" ? undefined : v)}
              options={(["all", ...ORDER_LIST_VIEWS] as const).map((v) => ({
                value: v,
                label: VIEW_LABEL[v],
                count: counts.data?.views[VIEW_COUNT[v]],
                attention: v !== "all",
              }))}
            />
            <Facet
              label="Status"
              value={f.status ?? null}
              onChange={(v) => state.setFilter("status", v ?? undefined)}
              options={ORDER_LIST_STATUSES.map((s) => ({ value: s, label: ORDER_STATUS_LABEL[s] }))}
            />
            <Facet
              label="Delivery"
              value={f.deliveryType ?? null}
              onChange={(v) => state.setFilters({ deliveryType: v ?? undefined, deliveryDay: v === "effy" ? f.deliveryDay : undefined })}
              options={ADMIN_ORDER_DELIVERY_FILTERS.map((d) => ({ value: d, label: DELIVERY_FILTER_LABEL[d] }))}
            />
            <Facet tour="orders.filters"
              label="Delivery day"
              value={f.deliveryDay ?? null}
              onChange={(v) => state.setFilters({ deliveryDay: v ?? undefined, deliveryType: v ? "effy" : f.deliveryType })}
              options={deliveryDayOptions()}
            />
            <Facet
              label="Shop"
              value={f.shopId ?? null}
              onChange={(v) => state.setFilter("shopId", v ?? undefined)}
              options={(shops.data?.items ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
            />
            <DateRangeFacet
              label="Placed"
              from={f.placedFrom}
              to={f.placedTo}
              onChange={(r) => state.setFilters({ placedFrom: r.from, placedTo: r.to })}
            />
            {isFiltered(state.view, ["view"]) ? <ResetFilters onReset={state.reset} /> : null}
            <SearchBox tour="orders.search" label="Search orders" placeholder="Order number, customer email or bag code…" value={state.draftQ} onChange={state.setQ} />
          </>
        }
      />
    </ListPage>
  )
}
