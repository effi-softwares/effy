"use client"

import { courierSentence, DELIVERY_DAY_WORDS, DELIVERY_TYPE_WORDS, type CourierQuoteDTO } from "@effy/shared-types"

import { Package } from "lucide-react"

import { formatMoney } from "@/lib/money"

/**
 * The delivery step when a courier delivers the order (133 US5): who, roughly when - always said as an estimate,
 * "Courier delivery - usually 3-5 business days" - and what it costs, with "Accept courier delivery": the order cannot
 * be paid for until the shopper accepts it (the server refuses `courier_not_accepted`). Never a day, a window or a
 * parcel count. Text in a section - no card, no icon tile (Principle V).
 */
export function CourierDelivery({
  courier,
  currency,
  accepted,
  onAcceptedChange,
  disabled = false,
}: {
  courier: CourierQuoteDTO
  currency: string
  accepted: boolean
  onAcceptedChange: (accepted: boolean) => void
  disabled?: boolean
}) {
  return (
    <section aria-label="Delivery" data-testid="courier-delivery">
      <h2 className="text-lg font-semibold">
        <span aria-hidden="true">2. </span>
        {DELIVERY_TYPE_WORDS.courier}
      </h2>
      <div className="mt-4 flex gap-3 rounded-md bg-primary-muted p-4">
        <Package aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
        <p className="min-w-0 text-sm font-medium">{courierSentence(courier.estimate)}</p>
      </div>
      <p className="mt-4 flex items-center justify-between border-t pt-4 text-sm">
        <span className="text-muted-foreground">Courier delivery fee</span>
        <span className="font-medium tabular-nums">{formatMoney(courier.fee.totalAmount, currency)}</span>
      </p>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 rounded-sm accent-primary"
          checked={accepted}
          disabled={disabled}
          onChange={(e) => onAcceptedChange(e.target.checked)}
        />
        {DELIVERY_DAY_WORDS.acceptCourier}
      </label>
    </section>
  )
}
