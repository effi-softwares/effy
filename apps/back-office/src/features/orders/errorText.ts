import { isDomainError } from "@effy/api-client"
import type { ChangeDeliveryDayRefusal } from "@effy/shared-types"

/** 133: why a day could not be changed, in back-office's own words (the server's prose is never shown). */
export const DAY_CHANGE_COPY: Record<ChangeDeliveryDayRefusal, string> = {
  day_change_not_allowed:
    "This order's day can no longer be changed: it is delivered, cancelled or not delivered by Effy.",
  order_with_driver: "A driver has this order's bags, so its day can't change now. It is retried by itself if the drop fails.",
  delivery_day_stale: "Someone changed this order's day a moment ago. The latest day is shown; check it and try again.",
  already_that_day: "That is already the order's delivery day.",
  day_closed: "Effy does not deliver that day, or a warehouse in this order is closed or paused. Choose another day.",
  day_out_of_range: "That day is too soon or more than 30 days ahead. Choose another day.",
}

export function dayChangeError(err: unknown): string {
  if (isDomainError(err)) {
    if (err.code && err.code in DAY_CHANGE_COPY) return DAY_CHANGE_COPY[err.code as ChangeDeliveryDayRefusal]
    if (err.kind === "forbidden") return "Changing the day needs a staff role that can change orders."
    if (err.kind === "not-found") return "That order no longer exists."
    if (err.status === 400 || err.status === 422) return "Choose a day and say why, then try again."
    if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
  }
  return "That could not be saved. Try again."
}
