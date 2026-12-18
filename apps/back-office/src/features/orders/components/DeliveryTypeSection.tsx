import { CalendarDays, MessageSquare, MousePointerClick, Truck } from "lucide-react"

import { courierSentence, DELIVERED_BY_WORDS } from "@effy/shared-types"
import { InspectorRows } from "@effy/web-kit/patterns"

import { ChangeDayDialog } from "./ChangeDayDialog"
import { DELIVERY_CHOICE_LABEL, formatDeliveryDay, type OrderDetail } from "../model"

/**
 * The order's delivery, as staff read it (133, FR-030): the day, who delivers ("Effy driver" / "Courier") and - beside it -
 * the fee lines. No window, no move between Effy and courier, no courier service: those are gone. "Change day" is the one
 * action, offered by the page (its section head, More, the action bar) when the server says the day may change.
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
