import { useState } from "react"

import type { AdminOrderDetailDTO, RefundDTO } from "@effy/shared-types"
import { Button, Input } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"

import { refundActionError } from "../refundErrorText"
import { useDeclineRefundRequest } from "../refundQueries"
import { RefundPanel } from "./RefundPanel"

export function RefundsSection({
  order,
  canIssue,
  seed,
}: {
  order: AdminOrderDetailDTO
  canIssue: boolean
  /** Lines to start the refund with, and a version that starts it afresh each time they are sent. */
  seed?: { lines: Record<string, number>; version: number }
}) {
  return (
    <div className="space-y-4">
      {order.refundRequest && order.refundRequest.status === "open" ? (
        <OpenRequest orderId={order.id} request={order.refundRequest} canAct={canIssue} />
      ) : null}

      {canIssue ? (
        <div id="refund" className="scroll-mt-20">
          <RefundPanel
            key={seed?.version ?? 0}
            orderId={order.id}
            lines={order.refundableLines}
            refundableAmount={order.refundableAmount}
            initial={seed?.lines}
          />
        </div>
      ) : null}

      <RefundHistory refunds={order.refunds} refundedAmount={order.refundedAmount} />
    </div>
  )
}

function OpenRequest({
  orderId,
  request,
  canAct,
}: {
  orderId: string
  request: NonNullable<AdminOrderDetailDTO["refundRequest"]>
  canAct: boolean
}) {
  const decline = useDeclineRefundRequest(orderId)
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState("")

  return (
    <section id="refund-request" className="scroll-mt-20 space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">The customer has asked for a refund</h3>
      <p className="text-sm">{request.message}</p>
      {request.items.length > 0 ? (
        <ul className="text-sm text-muted-foreground">
          {request.items.map((i) => (
            <li key={i.orderItemId}>
              {i.quantity} × {i.productName}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">They did not name particular items.</p>
      )}

      {canAct ? (
        declining ? (
          <div className="space-y-2 border-t pt-3">
            <label htmlFor="decline-note" className="text-sm font-medium">
              Why are you declining this?
            </label>
            <Input
              id="decline-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. the delivery photo shows all six cartons"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={note.trim() === "" || decline.isPending}
                onClick={() =>
                  decline.mutate({ requestId: request.id, note: note.trim() }, { onSuccess: () => setDeclining(false) })
                }
              >
                Decline
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDeclining(false)}>
                Cancel
              </Button>
            </div>
            {decline.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {refundActionError(decline.error)}
              </p>
            ) : null}
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setDeclining(true)}>
            Decline this request
          </Button>
        )
      ) : null}
    </section>
  )
}


const REFUND_COLUMNS: EffyColumnDef<RefundDTO>[] = [
  {
    id: "when",
    header: "When",
    cell: ({ row }) => (
      <span className="text-muted-foreground">{new Date(row.original.createdAt).toLocaleString()}</span>
    ),
    meta: { label: "When", phone: "primary" },
  },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => {
      const r = row.original
      return (
        <>
          {r.amount}
          {r.pointsReturned ? (
            <span className="block text-xs text-muted-foreground">
              {r.cardAmount} to card · {r.pointsReturned.toLocaleString("en-AU")} points
            </span>
          ) : null}
        </>
      )
    },
    meta: { label: "Amount", align: "numeric", phone: "trail" },
  },
  {
    id: "covered",
    header: "What it covered",
    cell: ({ row }) => {
      const r = row.original
      return (
        <span className="whitespace-normal">
          {r.kind !== "item"
            ? `${KIND_WORD[r.kind] ?? r.kind}${r.note ? ` - ${r.note}` : ""}`
            : r.lines.map((l) => `${l.quantity} × ${l.productName}`).join(", ") || "-"}
        </span>
      )
    },
    meta: { label: "What it covered", phone: "full" },
  },
  {
    id: "state",
    header: "State",
    cell: ({ row }) => (
      <>
        {REFUND_STATE_WORD[row.original.status] ?? row.original.status}
        {row.original.failureReason ? (
          <span className="block text-xs text-muted-foreground">{row.original.failureReason}</span>
        ) : null}
      </>
    ),
    meta: { label: "State", phone: "badge" },
  },
  {
    id: "who",
    header: "Who",
    cell: ({ row }) => <span className="text-muted-foreground">{actorText(row.original)}</span>,
    meta: { label: "Who", priority: 2 },
  },
]

function RefundHistory({ refunds, refundedAmount }: { refunds: readonly RefundDTO[]; refundedAmount: string }) {
  if (refunds.length === 0) {
    return (
      <section className="space-y-1">
        <h3 className="font-medium">Refunds issued</h3>
        <p className="text-sm text-muted-foreground">Nothing has been refunded on this order.</p>
      </section>
    )
  }

  return (
    <section className="space-y-3">
      <h3 className="font-medium">Refunds issued</h3>
      <StaticTable label="Refunds issued" columns={REFUND_COLUMNS} rows={refunds} getRowId={(r) => r.id} />
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 border-t pt-2 text-sm">
        <dt className="text-muted-foreground">Refunded in total</dt>
        <dd className="tabular-nums">{refundedAmount}</dd>
      </dl>
    </section>
  )
}

const KIND_WORD: Record<string, string> = {
  goodwill: "Goodwill",
  cancellation: "Order cancelled",
  external: "Issued outside Effy",
}

export const REFUND_STATE_WORD: Record<string, string> = {
  submitting: "No answer from the bank - needs checking",
  submitted: "On its way to the customer",
  succeeded: "Refunded",
  failed: "Failed - needs attention",
  refused: "Refused - cannot be retried",
  // 130: a shop's refund made while the card was disputed; settled on the dispute's page.
  held: "Held - the payment is disputed",
}

function actorText(r: RefundDTO): string {
  switch (r.actorKind) {
    case "system":
      return "Automatic"
    case "customer":
      return r.actorLabel ?? "The customer"
    case "shop":
      return r.actorLabel ? `${r.actorLabel} (warehouse)` : "Warehouse"
    case "back_office":
      return r.actorLabel ?? "Effy staff"
  }
}
