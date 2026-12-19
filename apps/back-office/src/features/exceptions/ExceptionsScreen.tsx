// 135 (C-22): Exceptions - what missed its day after the last run, what is being retried, and what could not be delivered.
// Derived lists (the fleet service); resolving one is changing the order: Move to next delivery day (the order page's Change
// day) or Cancel and refund.
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { CircleCheck } from "lucide-react"
import { Link, useSearch } from "@tanstack/react-router"

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, Button, toast,
} from "@effy/design-system/ui"
import { DataTable, ListPage, listQueryOptions, useListState, ViewSelect, type EffyColumnDef } from "@effy/web-kit/data-table"
import { PageHeader, StatusWord } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import { EXCEPTION_LISTS, EXCEPTION_WORDS, formatDeliveryDay, type ExceptionList, type ExceptionRowDTO } from "@effy/shared-types"
import { isDomainError } from "@effy/api-client"

import { ChangeDayDialog } from "@/features/orders/components/ChangeDayDialog"
import { REFUND_STATE_WORD } from "@/features/orders/components/RefundsSection"
import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { track } from "@/lib/telemetry"

import { fetchExceptionPage, useCancelOrder } from "./api"
import { exceptionsList } from "./model"

const KEY = ["exceptions"] as const

function whyOf(r: ExceptionRowDTO): string {
  if (r.list === "not_delivered") return r.reason ? EXCEPTION_WORDS.reasons[r.reason] : "-"
  if (r.list === "retrying") {
    const why = r.why ? EXCEPTION_WORDS.why[r.why] : "Retrying"
    return r.why === "failed_drop" ? `${why} · attempt ${r.attempts} of ${r.attemptsLimit}` : why
  }
  return r.refund ? `Refund $${r.refund.amount} · ${REFUND_STATE_WORD[r.refund.status] ?? r.refund.status}` : "Refund on its way"
}

function Actions({ row, canChange }: { row: ExceptionRowDTO; canChange: boolean }) {
  const [moving, setMoving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const cancel = useCancelOrder()
  if (!canChange || row.list === "could_not_deliver") return null
  return (
    <span className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setMoving(true)}>{EXCEPTION_WORDS.actions.moveDay}</Button>
      {row.list === "not_delivered" ? (
        <Button variant="ghost" size="sm" onClick={() => setCancelling(true)}>{EXCEPTION_WORDS.actions.cancel}</Button>
      ) : null}
      <ChangeDayDialog
        orderId={row.orderId}
        currentDay={row.deliveryDate}
        open={moving}
        onOpenChange={setMoving}
        presetNext
        onChanged={() => track({ name: "exception_resolved", list: row.list, action: "move_day" })}
      />
      <AlertDialog open={cancelling} onOpenChange={setCancelling}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel and refund {row.orderNumber}?</AlertDialogTitle>
            <AlertDialogDescription>The whole order is cancelled and refunded in full, the delivery fee included. The customer is told.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the order</AlertDialogCancel>
            <AlertDialogAction
              disabled={cancel.isPending}
              onClick={(e) => {
                e.preventDefault()
                cancel.mutate(row.orderId, {
                  onSuccess: () => {
                    track({ name: "exception_resolved", list: row.list, action: "cancel" })
                    toast.success(`${row.orderNumber} cancelled and refunded.`)
                    setCancelling(false)
                  },
                  onError: (err) =>
                    toast.error(isDomainError(err) && err.status === 409 ? "It can't be cancelled now - a bag has left its warehouse." : "Couldn't cancel it. Try again in a moment."),
                })
              }}
            >
              Cancel and refund
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </span>
  )
}

export function ExceptionsScreen() {
  const roles = useSessionRoles()
  const canChange = roles.includes("admin") || roles.includes("manager")
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const state = useListState(exceptionsList, search)
  const input = { key: KEY, list: exceptionsList, view: state.view, fetch: fetchExceptionPage }
  const query = useQuery(listQueryOptions(input))
  useTourPage("exceptions", { status: tourStatus(query) })
  const list: ExceptionList = state.view.filters.list ?? "not_delivered"

  const columns: EffyColumnDef<ExceptionRowDTO>[] = [
    {
      id: "order",
      header: "Order",
      cell: ({ row }) => (
        <Link to="/orders/$orderId" params={{ orderId: row.original.orderId }} className="font-mono">
          {row.original.orderNumber}
        </Link>
      ),
      meta: { label: "Order", identifying: true, phone: "primary", sortKey: "number" },
    },
    { id: "day", header: "Delivery day", cell: ({ row }) => formatDeliveryDay(row.original.deliveryDate), meta: { label: "Delivery day", sortKey: "day" } },
    { id: "suburb", header: "Suburb", cell: ({ row }) => row.original.customerSuburb, meta: { label: "Suburb", priority: 2 } },
    { id: "why", header: "Why", cell: ({ row }) => whyOf(row.original), meta: { label: "Why" } },
    {
      id: "bags",
      header: "Bags",
      cell: ({ row }) =>
        row.original.bags ? (
          <StatusWord tone={row.original.bags === "not_back" ? "problem" : row.original.bags === "back" ? "done" : "moving"}>
            {EXCEPTION_WORDS.bags[row.original.bags]}
          </StatusWord>
        ) : null,
      meta: { label: "Bags", phone: "badge" },
    },
    { id: "act", header: "", cell: ({ row }) => <Actions row={row.original} canChange={canChange} />, meta: { label: "Actions" } },
  ]

  return (
    <ListPage
      header={<PageHeader title="Exceptions" description="Orders that missed their delivery day, are being tried again, or could not be delivered." />}
    >
      <DataTable
        app="back-office"
        label="Exceptions"
        list={exceptionsList}
        state={state}
        columns={columns}
        query={query}
        queryInput={input}
        viewFilters={["list"]}
        toolbar={
          <ViewSelect
            tour="exceptions.lists"
            label="Exception lists"
            value={list}
            onChange={(v) => state.setFilter("list", v === "not_delivered" ? undefined : (v as ExceptionList))}
            options={EXCEPTION_LISTS.map((v) => ({ value: v, label: EXCEPTION_WORDS.lists[v] }))}
          />
        }
        empty={{
          icon: CircleCheck,
          title: list === "not_delivered" ? "Nothing missed its day" : list === "retrying" ? "Nothing is being retried" : "Nothing to refund",
          description: "Orders appear here once the day's last run has gone.",
        }}
      />
    </ListPage>
  )
}
