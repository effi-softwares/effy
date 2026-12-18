import { useEffect, useState } from "react"

import { CANT_SUPPLY_REASON_WORDS, PARCEL_ZONE_WORDS, WAREHOUSE_WORDS } from "@effy/shared-types"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useHotkey } from "@tanstack/react-hotkeys"
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Info,
  ListChecks,
  MapPin,
  MessageSquare,
  PackageCheck,
  Pencil,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  ShoppingBag,
  Tag,
  Truck,
  User,
} from "lucide-react"

import { Badge, Button, Kbd, toast } from "@effy/design-system/ui"
import { ActionBarButton, useActionBar, useActionBarDensity } from "@effy/web-kit/action-bar"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { ErrorState, PackageStatusPill, useHeaderDetail, type HeaderBack } from "@effy/web-kit/console"

import { useGoneFallback } from "@/lib/useGoneFallback"
import {
  BannerStack,
  InspectorRows,
  InspectorSection,
  MoreActions,
  RecordFacts,
  RecordHeader,
  RecordNav,
  RecordPage,
  RecordPageSkeleton,
  RecordSection,
  Timeline,
  TimelineItem,
  type BannerStackItem,
} from "@effy/web-kit/patterns"

import { dayWords } from "@/features/batch/model"
import { PRINT_BLOCKED, printPackSheets } from "@/features/batch/printPackSheets"
import { api } from "@/lib/api"
import { track } from "@/lib/telemetry"

import { FulfilDialog } from "./components/FulfilDialog"
import { ItemsAndFulfilment } from "./components/ItemsAndFulfilment"
import { OrderNoteDialog, OrderTagsDialog } from "./components/OrderNotesAndTags"
import { PaymentPill } from "./components/OrderPill"
import { PackBags } from "./components/PackBags"
import { CantSupplyDialog } from "./components/CantSupplyDialog"
import { stateNote } from "./components/StateControl"
import { useOrderNeighbours } from "./components/useOrderNeighbours"
import { canCantSupply } from "./model"
import {
  canPick,
  formatMoney,
  formatWhen,
  paymentMethodText,
  pickModeOf,
  validateOrdersSearch,
  type OrderDetail,
  type OrdersSearch,
} from "./orderConsole"
import { orderDetailQuery, useTransitionFulfillment } from "./queries"

const SECTIONS = [
  { id: "pick", icon: ClipboardList, title: "Pick list" },
  { id: "bags", icon: ShoppingBag, title: "Bags & labels" },
  { id: "notes", icon: MessageSquare, title: "Team notes" },
] as const

export function OrderDetailScreen({ fulfillmentId }: { fulfillmentId: string }) {
  const search = validateOrdersSearch(useSearch({ strict: false }) as Record<string, unknown>)
  // The order on screen stays while the next one reads: stepping through orders never flashes a skeleton.
  const q = useQuery({ ...orderDetailQuery(fulfillmentId), placeholderData: keepPreviousData })
  // Back to the list as it was left: its view rides in this order's address.
  const back: HeaderBack = { label: "Orders", link: { to: "/orders", search: { ...search } } }
  useTourPage("order", { status: tourStatus(q) })
  const gone = useGoneFallback(q.error, "/orders", "That order is no longer available.")

  if (gone) return null
  if (q.isError) {
    return (
      <ErrorState
        error={q.error}
        onRetry={() => void q.refetch()}
        forbiddenMessage="This order isn't available to your shop."
      />
    )
  }
  if (q.isPending) {
    return (
      <RecordPageSkeleton
        label="Loading order"
        railTitle="About this order"
        back={back}
        facts={["Delivery day", "Goes with", "Lines picked", "Bags", "Your items"]}
        sections={SECTIONS}
        rail={["Where it is", "Customer", "Your money", "Tags"]}
      />
    )
  }
  return <OrderPage key={q.data.id} detail={q.data} search={search} back={back} />
}

function OrderPage({ detail, search, back }: { detail: OrderDetail; search: OrdersSearch; back: HeaderBack }) {
  const navigate = useNavigate()
  useHeaderDetail(detail.orderNumber)
  const transition = useTransitionFulfillment(detail.id)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [fulfilOpen, setFulfilOpen] = useState(false)

  useEffect(() => {
    track({ name: "shop_order_opened", fulfillmentId: detail.id, status: detail.status })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per portion, not per status change
  }, [detail.id])

  const currency = detail.money.currency
  const units = detail.lines.reduce((n, l) => n + l.orderedQuantity, 0)
  const modes = detail.lines.map((l) => pickModeOf(l))
  const picked = modes.filter((m) => m === "full").length
  const toBuy = detail.lines.filter((l) => (l.toBuyQuantity ?? 0) > 0).length
  const picking = canPick(detail.status)
  const printed = detail.parcels.filter((p) => p.printed.count > 0).length
  const note = stateNote(detail.status)
  const goesWith = detail.deliveredBy === "courier" ? "A courier" : "An Effy driver"
  const day = dayWords(detail.deliveryDay)
  const printSheet = () =>
    void printPackSheets({ fulfillmentId: detail.id })
      .then(({ printed: n }) =>
        n > 0 ? track({ name: "pack_sheets_printed", scope: "one", count: n }) : toast(PRINT_BLOCKED),
      )
      .catch(() => toast("The pack sheet couldn’t be read. Try again."))

  const nb = useOrderNeighbours(detail.id, search)
  const open = (to: { id: string; search: OrdersSearch } | null) =>
    to && void navigate({ to: "/orders/$fulfillmentId", params: { fulfillmentId: to.id }, search: to.search })
  useHotkey("ArrowLeft", () => open(nb.prev), { ignoreInputs: true })
  useHotkey("ArrowRight", () => open(nb.next), { ignoreInputs: true })
  useHotkey("R", () => detail.status === "picking" && setFulfilOpen(true), { ignoreInputs: true })

  const notices: BannerStackItem[] = [
    ...(detail.handoff.cantSupply
      ? [
          {
            key: "cant",
            tone: "problem" as const,
            icon: CircleAlert,
            title: `Couldn’t supply: ${CANT_SUPPLY_REASON_WORDS[detail.handoff.cantSupply.reason]}`,
            children: (
              <p>
                {detail.handoff.cantSupply.note ? `${detail.handoff.cantSupply.note} · ` : ""}
                The whole order was cancelled and the customer refunded in full
                {detail.handoff.cantSupply.by ? ` · by ${detail.handoff.cantSupply.by}` : ""}.
              </p>
            ),
          },
        ]
      : note
        ? [
            {
              key: "state",
              tone:
                detail.status === "could_not_deliver" || detail.status === "returning"
                  ? ("problem" as const)
                  : ("info" as const),
              icon: Info,
              title: note,
            },
          ]
        : []),
    ...(detail.waitingForRest
      ? [{ key: "rest", icon: Info, title: WAREHOUSE_WORDS.waitingForRest, children: <p>Another part of this order isn’t ready yet. Keep this one packed.</p> }]
      : []),
    ...(toBuy > 0 && picking
      ? [
          {
            key: "buy",
            icon: Info,
            title: toBuy === 1 ? "One line wasn’t on the shelf" : `${toBuy} lines weren’t on the shelf`,
            children: <p>Buy them from the supplier: they are on the buy list. The order still goes out whole.</p>,
          },
        ]
      : []),
    ...(detail.handoff.courier
      ? [
          {
            key: "courier",
            icon: Truck,
            title: `${WAREHOUSE_WORDS.sent} ${formatWhen(detail.handoff.courier.sentAt)}`,
            children: detail.handoff.courier.trackingUrl ? (
              <p>
                <a href={detail.handoff.courier.trackingUrl} target="_blank" rel="noreferrer" className="link">
                  Track the parcel
                </a>
              </p>
            ) : (
              <p>No tracking link was added.</p>
            ),
          },
        ]
      : []),
  ]

  return (
    <RecordPage
      railTitle="About this order"
      rail={
        <>
          <InspectorSection title="Where it is" tour="order.where">
            <div className="grid gap-3">
              <div>
                <PackageStatusPill view={detail.statusView} />
              </div>
              <p className="text-sm text-muted-foreground">
                {picking ? (
                  <>
                    Packed for <b className="font-semibold text-foreground">{day}</b>. {goesWith} takes it.
                  </>
                ) : detail.status === "ready_for_pickup" || detail.status === "returned" ? (
                  `Ready for ${day}. ${goesWith} takes it — keep chilled and frozen bags cold until then.`
                ) : (
                  "It has left your hands. Nothing more to do."
                )}
              </p>
            </div>
          </InspectorSection>
          <InspectorSection title="Customer">
            <InspectorRows
              rows={[
                { key: "name", icon: User, label: "Name", value: detail.delivery.recipientName || "—" },
                ...(detail.delivery.phone
                  ? [
                      {
                        key: "phone",
                        icon: Phone,
                        label: "Phone",
                        value: (
                          <a href={`tel:${detail.delivery.phone}`} className="link">
                            {detail.delivery.phone}
                          </a>
                        ),
                      },
                    ]
                  : []),
                {
                  key: "with",
                  icon: Truck,
                  label: "Goes with",
                  value: detail.deliveredBy === "courier" ? "Courier" : "Effy driver",
                },
                {
                  key: "to",
                  icon: MapPin,
                  label: "Ship to",
                  value: <span className="whitespace-pre-line">{addressText(detail)}</span>,
                },
              ]}
            />
            <p className="mt-3 flex gap-1.5 text-xs text-muted-foreground">
              <Info aria-hidden="true" className="mt-px size-3.5 flex-none" />
              The address is on each bag’s label. The bill-to address is held by Effy with the payment.
            </p>
          </InspectorSection>
          <InspectorSection
            title="Your money"
            tour="order.money"
            actions={<PaymentPill state={detail.payment.state} />}
          >
            <dl className="m-0 grid text-sm tabular-nums [&_div]:flex [&_div]:justify-between [&_div]:gap-6 [&_div]:py-1.5 [&_dd]:m-0 [&_dt]:text-muted-foreground">
              <div>
                <dt>Your items</dt>
                <dd>{formatMoney(detail.money.shopSubtotal, currency)}</dd>
              </div>
              <div>
                <dt>Refunded</dt>
                <dd>
                  {Number(detail.money.refunded) > 0
                    ? `− ${formatMoney(detail.money.refunded, currency)}`
                    : formatMoney(detail.money.refunded, currency)}
                </dd>
              </div>
              <div className="mt-1.5 border-t pt-3! text-[15px] font-semibold [&_dt]:text-foreground!">
                <dt>You’re paid</dt>
                <dd>{formatMoney(detail.money.net, currency)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              {paymentMethodText(detail.payment)} · {formatMoney(detail.payment.amount, currency)} captured at checkout
            </p>
          </InspectorSection>
          <InspectorSection
            tour="order.tags"
            title="Tags"
            actions={
              <Button variant="ghost" size="sm" onClick={() => setTagsOpen(true)}>
                <Pencil aria-hidden="true" />
                Edit
              </Button>
            }
          >
            {detail.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {detail.tags.map((t) => (
                  <Badge key={t} variant="muted">
                    {t}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No tags.</p>
            )}
          </InspectorSection>
          {/* Room for the action bar, which floats over the rail's foot too. */}
          <div aria-hidden="true" className="h-20 flex-none" />
        </>
      }
    >
      <RecordHeader
        back={back}
        media={<LineCollage detail={detail} />}
        eyebrow={`Goes with ${detail.deliveredBy === "courier" ? "a courier" : "an Effy driver"}`}
        title={
          <>
            <span className="font-mono tracking-[-.03em]">{detail.orderNumber}</span>
            <PackageStatusPill view={detail.statusView} />
          </>
        }
        meta={
          <>
            <span>
              <CalendarDays aria-hidden="true" />
              {formatWhen(detail.placedAt)} · Online store ·{" "}
              <span className="font-mono" aria-label="Package code">
                {detail.parcels[0]?.code}
              </span>
            </span>
            <span>
              {units} {units === 1 ? "item" : "items"}
            </span>
          </>
        }
        actions={
          <>
            <ActivityButton />
            <MoreActions
              actions={[
                { label: "Print pack sheet", icon: Printer, onSelect: printSheet },
                { label: "Edit tags", icon: Tag, onSelect: () => setTagsOpen(true) },
                canCantSupply(detail.status)
                  ? {
                      label: `${WAREHOUSE_WORDS.cantSupply}…`,
                      icon: CircleAlert,
                      destructive: true,
                      onSelect: () => setCancelOpen(true),
                    }
                  : null,
              ]}
            />
          </>
        }
      />

      <RecordFacts
        facts={[
          {
            key: "day",
            label: "Delivery day",
            value: day,
            note: detail.statusView.word,
          },
          {
            key: "with",
            label: "Goes with",
            value: detail.deliveredBy === "courier" ? "Courier" : "Effy driver",
            note: detail.deliveredBy === "courier" ? WAREHOUSE_WORDS.courierSendByHand : "—",
          },
          {
            key: "lines",
            label: "Lines picked",
            value: `${picked} of ${detail.lines.length}`,
            note:
              toBuy > 0
                ? `${toBuy} to buy`
                : picked === detail.lines.length
                  ? "Every line accounted for"
                  : `${detail.lines.length - picked} to go`,
          },
          {
            key: "bags",
            label: "Bags",
            value: `${detail.parcels.length} · ${printed} printed`,
            note:
              detail.zonesNeeded.length > 0
                ? `Needs ${detail.zonesNeeded.map((z) => PARCEL_ZONE_WORDS[z].toLowerCase()).join(", ")}`
                : "—",
          },
          {
            key: "money",
            label: "Your items",
            value: formatMoney(detail.money.shopSubtotal, currency),
            note: `Net ${formatMoney(detail.money.net, currency)}`,
          },
        ]}
      />

      {notices.length > 0 ? (
        <div className="mt-8">
          <BannerStack key={detail.id} items={notices} label="Things to notice" />
        </div>
      ) : null}

      <RecordNav
        items={[
          { id: "pick", label: "Pick list", count: `${picked}/${detail.lines.length}` },
          { id: "bags", label: "Bags & labels", count: detail.parcels.length },
          { id: "notes", label: "Team notes", count: detail.notes.length },
        ]}
        compact={
          <>
            <b className="font-mono">{detail.orderNumber}</b>
            <PackageStatusPill view={detail.statusView} />
          </>
        }
      />

      <RecordSection
        id="pick"
        tour="order.pick-list"
        icon={ClipboardList}
        title="Pick list"
        description="In walking order — the shelves first, cold things last. Tick a line as it goes in the bag, or scan its barcode."
      >
        <ItemsAndFulfilment detail={detail} />
      </RecordSection>

      <RecordSection
        id="bags"
        tour="order.bags"
        icon={ShoppingBag}
        title="Bags & labels"
        description="One bag per temperature, each with its own label, scanned as it is packed."
      >
        <PackBags detail={detail} />
      </RecordSection>

      <RecordSection
        id="notes"
        tour="order.notes"
        icon={MessageSquare}
        title="Team notes"
        description="Only your team sees notes. They can't be edited once added."
        actions={
          <Button variant="outline" onClick={() => setNoteOpen(true)}>
            <Plus aria-hidden="true" />
            Add note
          </Button>
        }
      >
        {detail.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes on this order yet.</p>
        ) : (
          <Timeline>
            {detail.notes.map((n) => (
              <TimelineItem
                key={n.id}
                icon={<MessageSquare />}
                title={
                  <span className="flex items-baseline justify-between gap-3">
                    {n.authorLabel || "Your team"}
                    <time
                      className="text-xs font-normal whitespace-nowrap text-muted-foreground"
                      dateTime={n.createdAt}
                    >
                      {formatWhen(n.createdAt)}
                    </time>
                  </span>
                }
              >
                <span className="mt-1 block rounded-lg bg-muted px-3 py-2 whitespace-pre-line text-foreground text-pretty">
                  {n.body}
                </span>
              </TimelineItem>
            ))}
          </Timeline>
        )}
      </RecordSection>

      <OrderBar
        position={nb.position}
        total={nb.total}
        prev={nb.prev ? () => open(nb.prev) : null}
        next={nb.next ? () => open(nb.next) : null}
        back={back}
        lead={
          picking
            ? {
                title: `${picked} of ${detail.lines.length} picked`,
                sub:
                  picked < detail.lines.length ? `${detail.lines.length - picked} to go` : "Every line accounted for",
              }
            : detail.status === "ready_for_pickup"
              ? {
                  title: "Ready",
                  sub: `${goesWith} collects it`,
                }
              : { title: detail.statusView.word, sub: null }
        }
        actions={[
          ...(detail.status === "received"
            ? [
                {
                  label: "Start picking",
                  icon: ListChecks,
                  primary: true,
                  tour: "order.next-step",
                  busy: transition.isPending,
                  onClick: () => transition.mutate({ to: "picking", from: detail.status }),
                },
              ]
            : []),
          ...(detail.status === "picking"
            ? [
                { label: `${WAREHOUSE_WORDS.cantSupply}…`, tour: "order.cant-supply", onClick: () => setCancelOpen(true) },
                {
                  label: "Mark ready",
                  icon: PackageCheck,
                  primary: true,
                  tour: "order.next-step",
                  hint: "R",
                  onClick: () => setFulfilOpen(true),
                },
              ]
            : []),
          ...(detail.status === "ready_for_pickup"
            ? [
                {
                  label: "Reopen picking",
                  icon: RotateCcw,
                  busy: transition.isPending,
                  onClick: () => transition.mutate({ to: "picking", from: detail.status }),
                },
              ]
            : []),
        ]}
      />

      <ActivityLogDrawer
        app="shop-web"
        log="shop-order"
        title="Order activity"
        description={`${detail.orderNumber} — everything that has happened on this order.`}
        api={api}
        path={`/shop/v1/orders/${detail.id}/activity`}
        queryKey={["shop", "fulfillment", "orders", "detail", detail.id]}
        fileName={`order-${detail.orderNumber}-activity`}
      />
      <FulfilDialog detail={detail} open={fulfilOpen} onOpenChange={setFulfilOpen} />
      <CantSupplyDialog target={detail} open={cancelOpen} onOpenChange={setCancelOpen} />
      <OrderTagsDialog fulfillmentId={detail.id} tags={detail.tags} open={tagsOpen} onOpenChange={setTagsOpen} />
      <OrderNoteDialog fulfillmentId={detail.id} open={noteOpen} onOpenChange={setNoteOpen} />
    </RecordPage>
  )
}

/** The package's own lines, four at a glance — its header's picture. */
function LineCollage({ detail }: { detail: OrderDetail }) {
  const shown = detail.lines.slice(0, 4)
  const more = detail.lines.length - shown.length
  return (
    <button
      type="button"
      onClick={() => document.getElementById("pick")?.scrollIntoView?.({ block: "start" })}
      aria-label={`${detail.lines.length} ${detail.lines.length === 1 ? "line" : "lines"} — go to the pick list`}
      className="relative grid size-full cursor-pointer grid-cols-2 gap-px overflow-hidden bg-border p-0"
    >
      {Array.from({ length: 4 }, (_, i) => {
        const l = shown[i]
        return (
          <span key={i} className="grid place-items-center bg-muted">
            {l?.imageUrl ? <img src={l.imageUrl} alt="" className="size-full object-cover" /> : null}
          </span>
        )
      })}
      {more > 0 ? (
        <span className="absolute right-1.5 bottom-1.5 rounded-sm bg-foreground/75 px-1.5 text-[11px] leading-5 font-semibold text-background">
          +{more}
        </span>
      ) : null}
    </button>
  )
}

interface BarAction {
  label: string
  icon?: typeof Truck
  primary?: boolean
  busy?: boolean
  hint?: string
  /** A guided-tour key (106). */
  tour?: string
  onClick: () => void
}

/**
 * The order's controls on the console's one action bar: its place in the order list with previous / next (← →) on
 * the left, and what its state calls for on the right. The page keeps room for the bar at its end.
 */
function OrderBar(props: {
  position: number | null
  total: number | null
  prev: (() => void) | null
  next: (() => void) | null
  back: HeaderBack
  lead: { title: string; sub: string | null }
  actions: readonly BarAction[]
}) {
  const bar = useActionBar({ open: true, label: "Order", children: <OrderBarControls {...props} /> })
  return (
    <>
      <div aria-hidden="true" className="h-24" />
      {bar}
    </>
  )
}

const SOLID_BRAND =
  "border-transparent bg-brand-fill text-brand-foreground hover:bg-brand-fill/90 hover:text-brand-foreground dark:bg-brand-fill dark:hover:bg-brand-fill/90"

function OrderBarControls({ position, total, prev, next, back, lead, actions }: Parameters<typeof OrderBar>[0]) {
  const density = useActionBarDensity()
  const roomy = density === "normal"
  const tight = density === "tight" || density === "scroll"
  return (
    <>
      <ActionBarButton asChild>
        <Link {...back.link}>
          <ChevronLeft aria-hidden="true" />
          <span className={tight ? "sr-only" : undefined}>Orders</span>
        </Link>
      </ActionBarButton>
      {position !== null && total !== null ? (
        <b className="px-1 font-semibold tabular-nums">
          {position} of {total}
        </b>
      ) : null}
      <ActionBarButton
        size="icon-sm"
        disabled={!prev}
        onClick={() => prev?.()}
        aria-label="Previous order (←)"
        title="Previous order (←)"
      >
        <ChevronLeft />
      </ActionBarButton>
      <ActionBarButton
        size="icon-sm"
        disabled={!next}
        onClick={() => next?.()}
        aria-label="Next order (→)"
        title="Next order (→)"
      >
        <ChevronRight />
      </ActionBarButton>
      <span className="ef-selbar__rule" aria-hidden="true" />
      <span className="px-1">
        <b className="font-semibold">{lead.title}</b>
        {lead.sub && roomy ? <span className="ml-1.5 font-normal opacity-65">{lead.sub}</span> : null}
      </span>
      {actions.map((a) => (
        <ActionBarButton
          key={a.label}
          className={a.primary ? SOLID_BRAND : undefined}
          data-tour={a.tour}
          disabled={a.busy}
          onClick={a.onClick}
        >
          {a.icon ? <a.icon aria-hidden="true" /> : null}
          {a.label}
          {a.hint && roomy ? <Kbd className="ml-1">{a.hint}</Kbd> : null}
        </ActionBarButton>
      ))}
    </>
  )
}

function addressText(detail: OrderDetail): string {
  const d = detail.delivery
  return [d.recipientName, d.line1, d.line2, [d.city, d.region, d.postalCode].filter(Boolean).join(" "), d.country]
    .filter(Boolean)
    .join("\n")
}

