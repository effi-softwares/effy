import {
  DELIVERY_TYPE_WORDS,
  ORDER_STAGE_TRACK,
  ORDER_STAGE_WORDS,
  courierSentence,
  formatDeliveryDay,
  type AdminOrderDeliveryFilter,
  type DeliveryChoice,
  type DeliveryType,
  type AdminOrderDetailDTO,
  type AdminOrderPackageDTO,
  type AdminOrderSummaryDTO,
  type OrderAwaiting,
  type PackageMilestoneDTO,
} from "@effy/shared-types"

export type OrderSummary = AdminOrderSummaryDTO
export type OrderDetail = AdminOrderDetailDTO
export type OrderPackage = AdminOrderPackageDTO

/** A quick read of the list outside its screen (the command palette, the overview's counts). */
export interface OrderListParams {
  q?: string
  status?: string
  deliveryType?: AdminOrderDeliveryFilter
  deliveryDay?: string
}

export function deliveryTypeText(type: DeliveryType): string {
  return DELIVERY_TYPE_WORDS[type]
}

export const DELIVERY_FILTER_LABEL: Record<AdminOrderDeliveryFilter, string> = {
  effy: DELIVERY_TYPE_WORDS.effy,
  courier: DELIVERY_TYPE_WORDS.courier,
}

/** How the customer came to the day: kept the next delivery day, or chose a later one (133). */
export const DELIVERY_CHOICE_LABEL: Record<DeliveryChoice, string> = {
  next: "The next delivery day",
  chosen: "A later day the customer chose",
}

/** When the order arrives, in staff words: "Fri 19 Dec" for an Effy order, the estimate for a courier order. */
export function deliveryWhenText(order: Pick<OrderDetail | OrderSummary, "deliveryType" | "deliveryDate"> & { courierEstimate?: string | null }): string | null {
  if (order.deliveryType === "courier") return order.courierEstimate ? courierSentence(order.courierEstimate) : null
  return order.deliveryDate ? formatDeliveryDay(order.deliveryDate) : null
}

/** The customer's word, as their order page says it (pilot fix 16: one set of words, in shared-types). */
export const STAGE_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(ORDER_STAGE_WORDS).map(([stage, w]) => [stage, w.label]),
)

export { formatDeliveryDay } from "@effy/shared-types"

export const AWAITING_LABEL: Record<OrderAwaiting, string> = {
  refund_decision: "Needs a refund decision",
  arrival: "Awaiting arrival",
}

export const isPaid = (order: Pick<OrderDetail, "paymentStatus">): boolean =>
  order.paymentStatus === "succeeded" || order.paymentStatus === "paid"

/** Money on the order page, as product pages say it: "AUD 16.00". */
export const aud = (amount: string | number, currency = "AUD") => `${currency} ${Number(amount).toFixed(2)}`

/**
 * The order's progress in the customer's own words — the four steps of customer-web's order page
 * (`components/receipt/ProgressTrack.tsx`), so the preview shows what they see.
 */
export const CUSTOMER_STAGES: readonly { stage: OrderDetail["stage"]; label: string; note: string }[] = ORDER_STAGE_TRACK.map(
  (stage) => ({ stage, ...ORDER_STAGE_WORDS[stage] }),
)

type JourneyStatus = PackageMilestoneDTO["status"]

/** The steps a package goes through, in order: an Effy driver's, or a courier's (collected from the shop). */
export function journeySteps(pkg: Pick<OrderPackage, "deliveredBy">): JourneyStatus[] {
  if (pkg.deliveredBy === "effy") return ["preparing", "ready", "with_driver", "at_hub", "out_for_delivery", "delivered"]
  return ["preparing", "ready", "with_carrier", "delivered"]
}

export interface JourneyStep {
  status: JourneyStatus
  state: "done" | "current" | "todo" | "problem"
  /** When it was reached; null for a step not reached. */
  at: string | null
  /** The problem's own words, on the step it stopped before. */
  note: string | null
}

/**
 * A package's journey: each step, whether it is done, where the package is now, and when each was reached. "Now" is
 * the package's status (the one status, 073); a problem or a cancellation sits on the step after the last one reached.
 */
export function journeyOf(
  pkg: Pick<OrderPackage, "deliveredBy" | "statusView" | "milestones">,
): JourneyStep[] {
  const steps = journeySteps(pkg)
  const at = new Map(pkg.milestones.map((m) => [m.status, m.at]))
  const status = pkg.statusView?.status ?? null
  const reached = steps.reduce((last, s, i) => (at.has(s) ? i : last), 0)
  const here = status !== null && (steps as string[]).includes(status) ? (steps as string[]).indexOf(status) : reached
  const stuck = status === "problem" || status === "cancelled"
  const halt = stuck ? Math.min(reached + 1, steps.length - 1) : -1
  return steps.map((s, i) => ({
    status: s,
    state:
      i === halt
        ? "problem"
        : stuck
          ? i <= reached
            ? "done"
            : "todo"
          : i < here || (i === here && s === "delivered")
            ? "done"
            : i === here
              ? "current"
              : "todo",
    at: i <= (stuck ? reached : here) ? (at.get(s) ?? null) : null,
    note: i === halt ? (pkg.statusView?.detail ?? (status === "cancelled" ? "Cancelled" : null)) : null,
  }))
}
