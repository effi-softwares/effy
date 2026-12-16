import { useQuery } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { ShieldAlert } from "lucide-react"

import {
  DISPUTE_FILTER_WORDS,
  DISPUTE_FILTERS,
  DISPUTE_STATUS_WORDS,
  disputeReasonWords,
  isEndedDispute,
  timeLeftWords,
  type DisputeListRow,
} from "@effy/shared-types"
import {
  DataTable,
  defineListSearch,
  Facet,
  isFiltered,
  ListPage,
  listQueryOptions,
  ResetFilters,
  SearchBox,
  searchFilter,
  useListState,
  type EffyColumnDef,
} from "@effy/web-kit/data-table"
import { PageHeader, StatusWord } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import { moment } from "@/lib/format"

import { amountText, statusTone } from "./model"
import { disputesKeys } from "./queries"
import { fetchDisputePage } from "./repo"

/** 130: Orders › Disputes - the view in the address (103), mirroring the orders service's `DISPUTE_LIST_SPEC`. */
export const disputesList = defineListSearch({
  id: "disputes",
  mode: "offset",
  sorts: ["due", "opened", "amount"] as const,
  defaultSort: "due",
  sortDir: { due: "asc", opened: "desc", amount: "desc" },
  filters: { status: searchFilter.oneOf(DISPUTE_FILTERS) },
})

const columns: EffyColumnDef<DisputeListRow>[] = [
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => (
      <span className="min-w-0">
        <span className="block font-mono">{row.original.orderNumber ?? "Order not found"}</span>
        <span className="block text-sm font-normal text-muted-foreground">{row.original.customerName ?? "-"}</span>
      </span>
    ),
    meta: { label: "Order", identifying: true, phone: "primary" },
  },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => amountText(row.original.amount, row.original.currency),
    meta: { label: "Amount", align: "numeric", sortKey: "amount", phone: "trail" },
  },
  {
    id: "reason",
    header: "Reason",
    cell: ({ row }) => <span className="text-muted-foreground">{disputeReasonWords(row.original.reason)}</span>,
    meta: { label: "Reason", priority: 2 },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusWord tone={statusTone(row.original.status)}>{DISPUTE_STATUS_WORDS[row.original.status]}</StatusWord>,
    meta: { label: "Status" },
  },
  {
    id: "due",
    header: "Answer by",
    cell: ({ row }) => {
      const d = row.original
      if (isEndedDispute(d.status)) return <span className="text-muted-foreground">Ended {d.endedAt ? moment(d.endedAt) : ""}</span>
      if (d.evidenceSubmitted) return <span className="text-muted-foreground">Evidence sent</span>
      return (
        <span>
          {d.dueBy ? moment(d.dueBy) : "-"}
          {d.dueBy ? <span className="block text-sm text-muted-foreground">{timeLeftWords(d.dueBy)}</span> : null}
        </span>
      )
    },
    meta: { label: "Answer by", sortKey: "due" },
  },
  {
    id: "opened",
    header: "Opened",
    cell: ({ row }) => <span className="text-muted-foreground">{moment(row.original.openedAt)}</span>,
    meta: { label: "Opened", priority: 2, sortKey: "opened" },
  },
]

export function DisputesScreen() {
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const state = useListState(disputesList, search)
  const input = { key: disputesKeys.list, list: disputesList, view: state.view, fetch: fetchDisputePage }
  const query = useQuery(listQueryOptions(input))
  useTourPage("disputes", { status: tourStatus(query) })
  const status = state.view.filters.status ?? "open"

  return (
    <ListPage
      header={
        <PageHeader
          title="Disputes"
          description="Card payments a customer's bank has disputed. Answer each in Stripe before its deadline."
        />
      }
    >
      <DataTable
          app="back-office"
          label="Disputes"
          list={disputesList}
          state={state}
          columns={columns}
          query={query}
          queryInput={input}
          rowHref={(d) => ({ to: "/orders/disputes/$disputeId", params: { disputeId: d.id } })}
          empty={{
            icon: ShieldAlert,
            title: status === "open" ? "No open disputes" : "No disputes here",
            description: "When a customer's bank disputes a card payment, it appears here and you get an email.",
          }}
          toolbar={
            <>
              <Facet
                tour="disputes.status"
                label="Status"
                value={status}
                onChange={(v) => state.setFilter("status", v === null || v === "open" ? undefined : v)}
                options={DISPUTE_FILTERS.map((f) => ({ value: f, label: DISPUTE_FILTER_WORDS[f] }))}
              />
              {isFiltered(state.view) ? <ResetFilters onReset={state.reset} /> : null}
              <SearchBox
                tour="disputes.search"
                label="Search disputes"
                placeholder="Order number or customer…"
                value={state.draftQ}
                onChange={state.setQ}
              />
            </>
          }
        />
    </ListPage>
  )
}
