import { useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Camera, ExternalLink, MapPin, PackageCheck, ReceiptText, ShieldAlert, Undo2, User } from "lucide-react"

import {
  DISPUTE_STATUS_WORDS,
  disputeReasonWords,
  isEndedDispute,
  timeLeftWords,
  type DisputeDetail,
  type HeldRefund,
} from "@effy/shared-types"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  toast,
} from "@effy/design-system/ui"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { ErrorState, useHeaderDetail } from "@effy/web-kit/console"
import { Callout, DetailPageSkeleton, DetailRowsSkeleton, PageHeader, Panel, PanelSkeleton, StatusWord } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import { orderDetailQuery, ordersKeys } from "@/features/orders/queries"
import { api } from "@/lib/api"
import { moment } from "@/lib/format"

import { amountText, statusTone } from "./model"
import { disputeDetailQuery, useSettleHeldRefund } from "./queries"

/** 130: one card dispute - what the bank said, the time left, the order's facts that make Effy's case, and Stripe. */
export function DisputeDetailScreen({ disputeId }: { disputeId: string }) {
  const q = useQuery(disputeDetailQuery(disputeId))
  useTourPage("dispute", { status: tourStatus(q) })
  useHeaderDetail(q.data ? (q.data.orderNumber ?? "Order not found") : null)

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (q.isPending) return <DisputeSkeleton />
  return <Dispute d={q.data} />
}

function Dispute({ d }: { d: DisputeDetail }) {
  const ended = isEndedDispute(d.status)
  const left = ended || d.evidenceSubmitted ? null : timeLeftWords(d.dueBy)

  return (
    <>
      <PageHeader
        back={{ label: "Disputes", link: { to: "/orders/disputes" } }}
        title={`${amountText(d.amount, d.currency)} disputed`}
        meta={
          <>
            <StatusWord tone={statusTone(d.status)}>{DISPUTE_STATUS_WORDS[d.status]}</StatusWord>
            <span>{disputeReasonWords(d.reason)}</span>
            {left ? <span data-tour="dispute.due">{`Answer by ${d.dueBy ? moment(d.dueBy) : "-"} · ${left}`}</span> : null}
          </>
        }
        actions={
          <>
            {d.orderId ? <ActivityButton /> : null}
            <Button asChild data-tour="dispute.stripe">
              <a href={d.providerUrl} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" />
                Open in Stripe
              </a>
            </Button>
          </>
        }
      />

      {!ended && !d.evidenceSubmitted ? (
        <Callout tone="destructive" title="Effy hasn't answered yet">
          Send the evidence in Stripe before the deadline. The facts below are what usually wins: what was ordered, where and
          when it was delivered, and the photo.
        </Callout>
      ) : null}
      {d.status === "lost" ? (
        <Callout tone="muted" title="The bank returned the money to the customer">
          {"Nothing more can be refunded from this payment. Any refund a warehouse made while it was open is under Held refunds."}
        </Callout>
      ) : null}

      <div className="ef-detail">
        <div className="ef-detail__main">
          {d.orderId ? <Evidence orderId={d.orderId} /> : (
            <Panel title="Order not found" icon={<ShieldAlert aria-hidden="true" />}>
              <p className="text-sm text-muted-foreground">
                Stripe named a payment Effy has no order for. Look it up in Stripe; there is nothing here to send as evidence.
              </p>
            </Panel>
          )}
          {d.heldRefunds.length > 0 ? <HeldRefunds d={d} /> : null}
        </div>
        <aside className="ef-detail__aside is-first">
          <Panel title="Dispute">
            <dl className="ef-dl">
              <Row label="Status">{DISPUTE_STATUS_WORDS[d.status]}</Row>
              <Row label="Reason">{disputeReasonWords(d.reason)}</Row>
              <Row label="Amount">{amountText(d.amount, d.currency)}</Row>
              <Row label="Opened">{moment(d.openedAt)}</Row>
              <Row label="Answer by">{d.dueBy ? moment(d.dueBy) : "-"}</Row>
              <Row label="Evidence">{d.evidenceSubmitted ? "Sent" : "Not sent"}</Row>
              {d.endedAt ? <Row label="Ended">{moment(d.endedAt)}</Row> : null}
            </dl>
          </Panel>
          {d.movements.length > 0 ? (
            <Panel title="Money">
              <dl className="ef-dl">
                {d.movements.map((m) => (
                  <Row key={`${m.at}-${m.direction}`} label={m.direction === "taken" ? "Taken by the bank" : "Returned to Effy"}>
                    {`${amountText(m.amount, m.currency)} + ${amountText(m.fee, m.currency)} fee · ${moment(m.at)}`}
                  </Row>
                ))}
              </dl>
            </Panel>
          ) : null}
          {d.customer ? (
            <Panel title="Customer" icon={<User aria-hidden="true" />}>
              <dl className="ef-dl">
                <Row label="Name">{d.customerName ?? "-"}</Row>
                <Row label="Paid orders">{String(d.customer.paidOrders)}</Row>
                <Row label="Disputes">{String(d.customer.disputes)}</Row>
              </dl>
            </Panel>
          ) : null}
        </aside>
      </div>

      {d.orderId ? (
        <ActivityLogDrawer
          app="back-office"
          log="bo-order"
          title="Order activity"
          description={`${d.orderNumber ?? ""} — the dispute's every step, beside the order's packing, delivery and refunds.`}
          api={api}
          path={`/orders/v1/orders/${d.orderId}/activity`}
          queryKey={ordersKeys.detail(d.orderId)}
          fileName={`order-${d.orderNumber ?? d.orderId}-activity`}
        />
      ) : null}
    </>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ef-dl__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** The order's facts that serve as evidence (130 FR-010), read from the order's own page data - never re-derived. */
function Evidence({ orderId }: { orderId: string }) {
  const q = useQuery(orderDetailQuery(orderId))
  if (q.isPending) return <PanelSkeleton title="Evidence from the order" rows={5} />
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  const o = q.data
  const address = o.deliveryAddress as Record<string, string | undefined>
  const arrivals = o.packages.flatMap((p) => (p.arrival ? [p.arrival] : []))
  const proofs = arrivals.flatMap((a) => (a.proof ? [a.proof] : []))

  return (
    <Panel
      tour="dispute.evidence"
      title="Evidence from the order"
      icon={<ReceiptText aria-hidden="true" />}
      description="What Stripe asks for. Copy it into the evidence form, or download the photo and attach it."
    >
      <dl className="ef-dl">
        <Row label="Order">
          <Link to="/orders/$orderId" params={{ orderId: o.id }} className="link font-mono">
            {o.orderNumber}
          </Link>
          {o.placedAt ? <span className="text-muted-foreground">{` · placed ${moment(o.placedAt)}`}</span> : null}
        </Row>
        <Row label="Items">
          {o.items.map((i) => `${i.quantity} × ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""}`).join(", ")}
        </Row>
        <Row label="Paid">{`${o.currency} ${o.grandTotalAmount}`}</Row>
        <Row label="Delivered to">
          <span className="inline-flex items-start gap-1.5">
            <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {[address.line1, address.line2, address.city, address.state, address.postcode].filter(Boolean).join(", ") || "-"}
          </span>
        </Row>
        <Row label="Delivered">
          {arrivals.length === 0 ? (
            "Not delivered yet"
          ) : (
            <span className="inline-flex items-start gap-1.5">
              <PackageCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {arrivals.map((a) => moment(a.arrivedAt)).join(", ")}
            </span>
          )}
        </Row>
        <Row label="Proof at the door">
          {proofs.length === 0 ? (
            "None recorded"
          ) : (
            <span className="flex flex-wrap gap-3">
              {proofs.map((p) =>
                p.imageUrl ? (
                  <a key={p.capturedAt} href={p.imageUrl} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1.5">
                    <Camera aria-hidden="true" className="size-4" />
                    {p.method === "signature" ? "Signature" : "Photo"}, {moment(p.capturedAt)}
                  </a>
                ) : (
                  <span key={p.capturedAt}>{p.method === "contactless" ? "Contactless, no photo" : "Photo no longer kept"}</span>
                ),
              )}
            </span>
          )}
        </Row>
      </dl>
    </Panel>
  )
}

/** 130 FR-016: a shop's refunds made while the payment was disputed. Settled here once the dispute has ended. */
function HeldRefunds({ d }: { d: DisputeDetail }) {
  const settle = useSettleHeldRefund(d.id)
  const [confirming, setConfirming] = useState<{ refund: HeldRefund; action: "send" | "cancel" } | null>(null)
  const ended = isEndedDispute(d.status)

  const run = (c: NonNullable<typeof confirming>) =>
    settle.mutate(
      { refundId: c.refund.refundId, action: c.action, expectedAmount: c.refund.amount },
      {
        onSuccess: () => toast.success(c.action === "send" ? "Refund sent to the customer's card." : "Refund called off."),
        onError: () => toast.error("That refund changed, or the dispute is still open. Check it and try again."),
      },
    )

  return (
    <Panel
      tour="dispute.held"
      title="Held refunds"
      icon={<Undo2 aria-hidden="true" />}
      description={
        ended
          ? "A warehouse refunded these while the payment was disputed. The bank has decided: send each one, or call it off if the bank already returned that money."
          : "A warehouse refunded these while the payment was disputed. They wait, unsent, until the bank decides."
      }
      flush
    >
      <ul className="divide-y divide-border">
        {d.heldRefunds.map((r) => (
          <li key={r.refundId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span>
              <span className="tabular-nums">{amountText(r.amount, d.currency)}</span>
              <span className="text-sm text-muted-foreground">{` · ${moment(r.createdAt)}`}</span>
            </span>
            {ended && d.status === "lost" ? (
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setConfirming({ refund: r, action: "cancel" })}>
                  Call off
                </Button>
                <Button size="sm" onClick={() => setConfirming({ refund: r, action: "send" })}>
                  Send
                </Button>
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">{ended ? "Being sent" : "Waiting for the bank"}</span>
            )}
          </li>
        ))}
      </ul>
      <AlertDialog open={confirming !== null} onOpenChange={(o) => (o ? null : setConfirming(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming?.action === "send"
                ? `Send ${amountText(confirming.refund.amount, d.currency)} to the customer's card?`
                : `Call off this ${confirming ? amountText(confirming.refund.amount, d.currency) : ""} refund?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.action === "send"
                ? "The customer is told it's on its way. Send it only if the bank didn't already return this money."
                : "Nothing is sent. Choose this when the bank's decision already returned this money to the customer."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it held</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirming && run(confirming)}>
              {confirming?.action === "send" ? "Send refund" : "Call off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}

function DisputeSkeleton() {
  return (
    <DetailPageSkeleton
      back={{ label: "Disputes", link: { to: "/orders/disputes" } }}
      meta={3}
      actions={1}
      main={<PanelSkeleton title="Evidence from the order" rows={6} />}
      aside={
        <PanelSkeleton title="Dispute">
          <DetailRowsSkeleton labels={["Status", "Reason", "Amount", "Opened", "Answer by", "Evidence"]} rows={6} />
        </PanelSkeleton>
      }
    />
  )
}
