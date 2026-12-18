import { useState } from "react"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ExternalLink, Send } from "lucide-react"

import {
  WAREHOUSE_WORDS,
  isTrackingUrl,
  type CourierSentDTO,
  type CourierToSendDTO,
  type OrderAddressDTO,
} from "@effy/shared-types"
import { Button, Input, toast } from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { ErrorState } from "@effy/web-kit/console"
import { PageHeader } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { DesignSheet, SheetField } from "@/components/console/DesignSheet"
import { courierSentError } from "@/features/fulfillment/errorText"
import { invalidateOrders } from "@/features/fulfillment/queries"
import { track } from "@/lib/telemetry"

import { courierQuery } from "./queries"
import { markSent } from "./repo"

type Target = { id: string; orderNumber: string; trackingUrl: string | null; sent: boolean }

const when = (iso: string) => new Date(iso).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

export function addressLines(a: OrderAddressDTO): string[] {
  return [a.line1, a.line2, [a.city, a.region, a.postalCode].filter(Boolean).join(" ")].filter((l): l is string => !!l)
}

/** Courier to send (134 B-09): packed courier orders to take to the post office, and those sent in the last two weeks. */
export function CourierScreen() {
  const query = useQuery(courierQuery)
  const [target, setTarget] = useState<Target | null>(null)
  useTourPage("courier", { status: tourStatus(query) })

  return (
    <div className="flex flex-col gap-6 max-md:gap-4">
      <PageHeader title="Courier to send" description="Packed courier orders waiting to go to the post office, oldest first." />

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">To send</h2>
            <StaticTable
              label="To send"
              columns={toSendColumns((r) => setTarget({ id: r.fulfillmentId, orderNumber: r.orderNumber, trackingUrl: null, sent: false }))}
              rows={query.data?.toSend ?? []}
              getRowId={(r) => r.fulfillmentId}
              loading={query.isPending}
              empty="Nothing to send"
            />
          </section>
          <section data-tour="courier.sent" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Sent recently</h2>
            <StaticTable
              label="Sent recently"
              columns={sentColumns((r) => setTarget({ id: r.fulfillmentId, orderNumber: r.orderNumber, trackingUrl: r.trackingUrl, sent: true }))}
              rows={query.data?.sent ?? []}
              getRowId={(r) => r.fulfillmentId}
              loading={query.isPending}
              loadingRows={2}
              empty="Nothing sent in the last two weeks"
            />
          </section>
        </>
      )}

      {target ? <MarkSentSheet key={target.id} target={target} onClose={() => setTarget(null)} /> : null}
    </div>
  )
}

function MarkSentSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [link, setLink] = useState(target.trackingUrl ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = link.trim()
  const linkOk = trimmed === "" || isTrackingUrl(trimmed)

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await markSent(target.id, trimmed === "" ? null : trimmed)
      if (!target.sent) track({ name: "courier_sent", with_link: trimmed !== "" })
      toast.success(target.sent ? "Tracking link saved" : WAREHOUSE_WORDS.sent, { description: target.orderNumber })
      onClose()
    } catch (err) {
      setError(courierSentError(err))
    } finally {
      setSaving(false)
      invalidateOrders(queryClient)
    }
  }

  return (
    <DesignSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={target.sent ? "Tracking link" : WAREHOUSE_WORDS.markSent}
      description={
        target.sent ? "Fix the link the customer sees. They aren't told again." : "Once it's handed over. The customer is told."
      }
      cancelLabel="Cancel"
      saveLabel={target.sent ? "Save" : WAREHOUSE_WORDS.markSent}
      canSave={linkOk}
      saving={saving}
      error={error ?? (linkOk ? null : WAREHOUSE_WORDS.trackingInvalid)}
      onSave={() => void save()}
    >
      <p className="font-mono text-sm">{target.orderNumber}</p>
      <SheetField label={WAREHOUSE_WORDS.trackingLink} htmlFor="tracking-link">
        <Input
          id="tracking-link"
          type="url"
          inputMode="url"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://"
        />
      </SheetField>
    </DesignSheet>
  )
}

function toSendColumns(onSend: (r: CourierToSendDTO) => void): EffyColumnDef<CourierToSendDTO>[] {
  return [
    {
      id: "order",
      accessorFn: (r) => r.orderNumber,
      header: "Order",
      cell: ({ row }) => (
        <Link
          to="/orders/$fulfillmentId"
          params={{ fulfillmentId: row.original.fulfillmentId }}
          className="font-mono font-semibold text-foreground no-underline hover:underline"
        >
          {row.original.orderNumber}
        </Link>
      ),
      meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
    },
    {
      id: "address",
      accessorFn: (r) => r.recipientName,
      header: "Address",
      cell: ({ row }) => (
        <address data-tour={row.index === 0 ? "courier.address" : undefined} className="not-italic">
          <span className="block font-medium">{row.original.recipientName}</span>
          {addressLines(row.original.address).map((l) => (
            <span key={l} className="block text-muted-foreground">
              {l}
            </span>
          ))}
        </address>
      ),
      meta: { label: "Address", phone: "full" },
    },
    {
      id: "bags",
      accessorFn: (r) => r.bagCount,
      header: "Bags",
      cell: ({ row }) => row.original.bagCount,
      meta: { label: "Bags", align: "numeric" },
    },
    {
      id: "paid",
      accessorFn: (r) => r.paidAt,
      header: "Paid",
      cell: ({ row }) => when(row.original.paidAt),
      meta: { label: "Paid", priority: 2 },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <Button data-tour={row.index === 0 ? "courier.mark" : undefined} size="sm" onClick={() => onSend(row.original)}>
          <Send aria-hidden="true" />
          {WAREHOUSE_WORDS.markSent}
        </Button>
      ),
      meta: { label: "Actions", phone: "trail", className: "text-right" },
    },
  ]
}

function sentColumns(onEdit: (r: CourierSentDTO) => void): EffyColumnDef<CourierSentDTO>[] {
  return [
    {
      id: "order",
      accessorFn: (r) => r.orderNumber,
      header: "Order",
      cell: ({ row }) => (
        <Link
          to="/orders/$fulfillmentId"
          params={{ fulfillmentId: row.original.fulfillmentId }}
          className="font-mono font-semibold text-foreground no-underline hover:underline"
        >
          {row.original.orderNumber}
        </Link>
      ),
      meta: { label: "Order", identifying: true, phone: "primary", align: "mono" },
    },
    {
      id: "sent",
      accessorFn: (r) => r.sentAt,
      header: "Sent",
      cell: ({ row }) => (
        <span>
          {when(row.original.sentAt)}
          {row.original.sentBy ? <span className="text-muted-foreground"> · {row.original.sentBy}</span> : null}
        </span>
      ),
      meta: { label: "Sent" },
    },
    {
      id: "tracking",
      accessorFn: (r) => r.trackingUrl ?? "",
      header: "Tracking",
      cell: ({ row }) =>
        row.original.trackingUrl ? (
          <a href={row.original.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">
            Open link
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        ) : (
          <span className="text-muted-foreground">No link</span>
        ),
      meta: { label: "Tracking" },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <Button variant="ghost" size="sm" onClick={() => onEdit(row.original)}>
          {row.original.trackingUrl ? "Edit link" : "Add link"}
        </Button>
      ),
      meta: { label: "Actions", phone: "trail", className: "text-right" },
    },
  ]
}
