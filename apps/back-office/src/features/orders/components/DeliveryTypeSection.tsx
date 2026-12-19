import { Link } from "@tanstack/react-router"
import { CalendarDays, CircleSlash, MessageSquare, MousePointerClick, Repeat, Route, Truck } from "lucide-react"

import { courierSentence, DELIVERED_BY_WORDS, OPERATING_TZ } from "@effy/shared-types"
import { InspectorRows } from "@effy/web-kit/patterns"

import { ChangeDayDialog } from "./ChangeDayDialog"
import { DELIVERY_CHOICE_LABEL, formatDeliveryDay, type OrderDetail } from "../model"

/**
 * The order's delivery, as staff read it (133, FR-030): the day, who delivers ("Effy driver" / "Courier") and - beside it -
 * the fee lines. No window, no move between Effy and courier, no courier service: those are gone. "Change day" is the one
 * action, offered by the page (its section head, More, the action bar) when the server says the day may change.
 * 135: the route it is on (opens it in Dispatch), failed drops of the limit, and when it could not be delivered.
 */
export function DeliveryTypeSection({
  order,
  changingDay = false,
  onChangingDayChange,
  children,
}: {
  order: OrderDetail
  changingDay?: boolean
  onChangingDayChange?: (open: boolean) => void
  children?: React.ReactNode
}) {
  const courier = order.deliveryType === "courier"
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h3 className="text-[13px] font-semibold">Delivery</h3>
        <InspectorRows
          rows={[
            {
              key: "by",
              icon: Truck,
              label: "Delivered by",
              value: courier ? DELIVERED_BY_WORDS.courier : DELIVERED_BY_WORDS.effy_driver,
            },
            ...(!courier && order.deliveryDate
              ? [{ key: "day", icon: CalendarDays, label: "Delivery day", value: formatDeliveryDay(order.deliveryDate) }]
              : []),
            ...(!courier && order.deliveryChoice
              ? [{ key: "choice", icon: MousePointerClick, label: "Chosen as", value: DELIVERY_CHOICE_LABEL[order.deliveryChoice] }]
              : []),
            ...(!courier && order.delivery.route
              ? [
                  {
                    key: "route",
                    icon: Route,
                    label: "Route",
                    value: (
                      <Link to="/dispatch/routes/$routeId" params={{ routeId: order.delivery.route.routeId }} className="hover:underline">
                        Route {order.delivery.route.number} · {order.delivery.route.driverName}
                        {order.delivery.route.runTime ? ` · ${order.delivery.route.runTime} run` : ""}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(!courier && (order.delivery.attempts > 0 || order.delivery.route)
              ? [{ key: "attempts", icon: Repeat, label: "Failed drops", value: `${order.delivery.attempts} of ${order.delivery.attemptsLimit}` }]
              : []),
            ...(order.delivery.couldNotDeliverAt
              ? [{ key: "cnd", icon: CircleSlash, label: "Could not deliver", value: `${atTime(order.delivery.couldNotDeliverAt)} · its items are refunded` }]
              : []),
            ...(courier && order.courierEstimate
              ? [{ key: "told", icon: MessageSquare, label: "Customer was told", value: courierSentence(order.courierEstimate) }]
              : []),
          ]}
        />
      </div>

      {children}

      {order.canChangeDay && order.deliveryDate && onChangingDayChange ? (
        <ChangeDayDialog
          orderId={order.id}
          currentDay={order.deliveryDate}
          open={changingDay}
          onOpenChange={onChangingDayChange}
        />
      ) : null}
    </div>
  )
}

function atTime(iso: string): string {
  return new Date(iso).toLocaleString("en-AU", { timeZone: OPERATING_TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
}
