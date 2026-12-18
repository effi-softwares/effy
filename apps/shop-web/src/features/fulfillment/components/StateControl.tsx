import { ListChecks, Loader2, PackageCheck } from "lucide-react"

import { Button } from "@effy/design-system/ui"

import { nextTransition, type FulfillmentStatus, type RequestableTransition } from "../model"
import { useTransitionFulfillment } from "../queries"

const ACTION_LABEL: Record<RequestableTransition, string> = {
  picking: "Start picking",
  ready_for_pickup: "Mark ready",
}

export function StateActions({ detail }: { detail: { id: string; status: FulfillmentStatus } }) {
  const transition = useTransitionFulfillment(detail.id)
  const advance = nextTransition(detail.status)

  return (
    <>
      {detail.status === "ready_for_pickup" ? (
        <Button
          variant="outline"
          disabled={transition.isPending}
          onClick={() => transition.mutate({ to: "picking", from: detail.status })}
        >
          Reopen picking
        </Button>
      ) : null}

      {advance ? (
        <Button disabled={transition.isPending} onClick={() => transition.mutate({ to: advance, from: detail.status })}>
          {transition.isPending ? (
            <Loader2 className="animate-spin" />
          ) : advance === "picking" ? (
            <ListChecks aria-hidden="true" />
          ) : (
            <PackageCheck aria-hidden="true" />
          )}
          {ACTION_LABEL[advance]}
        </Button>
      ) : null}
    </>
  )
}

export function stateNote(status: FulfillmentStatus): string | null {
  switch (status) {
    case "pending":
      return "Acknowledging this order…"
    case "ready_for_pickup":
      return "Packed and ready - not yet gone."
    case "returned":
      return "Back from a failed delivery - packed and ready for its next run."
    case "with_driver":
      return "With an Effy driver - this order has left the warehouse and can no longer be changed."
    case "sent_by_courier":
      return "Sent by courier - this order has left the warehouse."
    case "returning":
      return "Coming back to the warehouse after a failed delivery. Scan its bags in when they arrive."
    case "could_not_deliver":
      return "Could not be delivered. Dispose of the goods when its bags are back."
    case "delivered":
      return "Delivered to the customer."
    case "cant_supply":
      return "You couldn't supply this order: it was cancelled and the customer refunded in full."
    case "withdrawn":
      return "This order was cancelled. Nothing more to do."
    default:
      return null
  }
}
