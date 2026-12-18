import { BellRing, Timer } from "lucide-react"

import { Badge } from "@effy/design-system/ui"

import { formatPlacedShort, type OrderRow } from "../orderConsole"

/** Out of the warehouse's hands: its wait is no longer shown. */
const FINISHED = new Set<OrderRow["status"]>([
  "with_driver",
  "delivered",
  "returning",
  "could_not_deliver",
  "sent_by_courier",
  "cant_supply",
  "withdrawn",
])

function waitText(placedAt: string, now: number): string {
  const mins = Math.max(0, Math.floor((now - new Date(placedAt).getTime()) / 60_000))
  if (mins < 1) return "Just now"
  if (mins < 60) return `${mins} min`
  return `${Math.floor(mins / 60)} h ${mins % 60} m`
}

export function OrderWait({ row, now }: { row: Pick<OrderRow, "placedAt" | "status">; now: number }) {
  const placed = new Date(row.placedAt).getTime()
  if (FINISHED.has(row.status) || !Number.isFinite(placed)) {
    return <time dateTime={row.placedAt}>{formatPlacedShort(row.placedAt)}</time>
  }
  const fresh = now - placed < 15 * 60_000
  return (
    <Badge asChild variant={fresh ? "default" : "muted"}>
      <time dateTime={row.placedAt}>
        {fresh ? <BellRing aria-hidden="true" /> : <Timer aria-hidden="true" />}
        {waitText(row.placedAt, now)}
      </time>
    </Badge>
  )
}
