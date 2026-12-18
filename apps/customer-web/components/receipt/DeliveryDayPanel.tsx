import { deliverySummary, type OrderDeliveryDTO, type OrderStage } from "@effy/shared-types"

import { Package, Truck } from "lucide-react"

import { ProgressTrack } from "@/components/receipt/ProgressTrack"
import { Bone } from "@/components/ui/skeletons"

/**
 * When the order arrives, and how far along it is (133): who delivers, then "Arrives today" / "Arrives tomorrow" /
 * "Arrives Fri 19 Dec" for an Effy order, or the courier estimate - always said as an estimate, never a day. The words
 * are `deliverySummary`'s, shared with the receipt email and the app. Nothing is derived here.
 */
export function DeliveryDayPanel({
  stage,
  delivery,
  now = new Date(),
}: {
  stage: OrderStage
  delivery: OrderDeliveryDTO
  /** For tests. */
  now?: Date
}) {
  const summary = deliverySummary({ delivery }, now)
  const courier = delivery.type === "courier"
  const Icon = courier ? Package : Truck
  return (
    <section className="rounded-lg border bg-card shadow-xs">
      <div className="flex flex-col gap-2 px-6 pt-6" data-testid={courier ? "arrival-courier" : "arrival-day"}>
        <p className={`inline-flex items-center gap-2 text-sm font-medium ${courier ? "text-primary" : "text-brand"}`}>
          <Icon aria-hidden="true" className="size-4" />
          {summary.heading}
        </p>
        {summary.lines[0] ? <p className="text-2xl font-semibold tracking-tight">{summary.lines[0]}</p> : null}
        <p className="text-sm text-muted-foreground">Updates here as your order moves - no need to refresh.</p>
      </div>
      <div className="p-6">
        <ProgressTrack stage={stage} />
      </div>
    </section>
  )
}

/** The panel while its order reads: who delivers, when, and the progress track, each a bone. */
export function DeliveryDayPanelSkeleton() {
  return (
    <section className="rounded-lg border bg-card shadow-xs">
      <div className="flex flex-col gap-3 px-6 pt-6">
        <Bone className="w-32" />
        <Bone kind="title" className="w-56" />
        <Bone className="w-48" />
      </div>
      <div className="p-6">
        <Bone className="h-2 w-full rounded-full" />
      </div>
    </section>
  )
}
