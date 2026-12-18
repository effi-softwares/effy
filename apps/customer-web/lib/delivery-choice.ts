import type {
  CourierQuoteDTO,
  DeliveryChoice,
  DeliveryFeeDTO,
  DeliveryQuoteDTO,
  DeliveryType,
  EffyDaysDTO,
} from "@effy/shared-types"

/**
 * What a quote lets the shopper choose, and what it costs; pure, so the checkout, the day chooser and their tests read
 * a quote one way (133). Effy: the next delivery day, or a later day the shopper chooses from `choosableDays` - one fee
 * whichever day. Courier: an estimate and one fee, accepted with one control. The intent refuses a day, a type or a
 * total other than the ones shown.
 */

/** The day the order is for, and whether the shopper kept the offered one (`next`) or chose a later one (`chosen`). */
export interface ChosenDay {
  date: string
  choice: DeliveryChoice
}

/** Effy's days for this order, or null when a courier delivers or nobody does. */
export const effyOf = (quote: DeliveryQuoteDTO | null): EffyDaysDTO | null =>
  quote?.serviced && quote.coverage === "effy" ? (quote.effy ?? null) : null

/** What a courier order is told and charged, or null. */
export const courierOf = (quote: DeliveryQuoteDTO | null): CourierQuoteDTO | null =>
  quote?.serviced && quote.coverage === "courier" ? (quote.courier ?? null) : null

/** Who delivers, as the checkout shows it and sends it back (`deliveryType`); null when nobody can. */
export function deliveryTypeOf(quote: DeliveryQuoteDTO | null): DeliveryType | null {
  if (courierOf(quote)) return "courier"
  return effyOf(quote) ? "effy" : null
}

/** The day the quote offers first: its next delivery day, kept. */
export const nextDayOf = (effy: EffyDaysDTO): ChosenDay => ({ date: effy.nextDay, choice: "next" })

/**
 * Carry the shopper's day across a new quote. A later day they chose stays while it is still choosable; otherwise - and
 * for a kept day - the order is for the quote's next day. A day that has gone is never silently swapped for another
 * chosen one: the shopper is back on the next day and can choose again.
 */
export function carryDay(quote: DeliveryQuoteDTO | null, prev: ChosenDay | null): ChosenDay | null {
  const effy = effyOf(quote)
  if (!effy) return null
  if (prev?.choice === "chosen" && prev.date !== effy.nextDay && effy.choosableDays.includes(prev.date)) return prev
  return nextDayOf(effy)
}

/** Choosing a day: the next day reads as kept, any other as chosen. */
export const chooseDay = (effy: EffyDaysDTO, date: string): ChosenDay => ({
  date,
  choice: date === effy.nextDay ? "next" : "chosen",
})

/** How many days after the next day the chosen one is (0 = kept), for analytics; -1 when it is not offered. */
export const daysAfterNext = (effy: EffyDaysDTO, date: string): number => {
  const i = effy.choosableDays.indexOf(date)
  return i < 0 ? -1 : i - effy.choosableDays.indexOf(effy.nextDay)
}

/** The order's one delivery charge: the same for every Effy day, or the courier's. */
export function chosenFee(quote: DeliveryQuoteDTO | null): DeliveryFeeDTO | null {
  return courierOf(quote)?.fee ?? effyOf(quote)?.fee ?? null
}

/** Whether the fee shown is free because the basket reached the free-delivery amount. */
export const isFreeDelivery = (fee: DeliveryFeeDTO | null): boolean =>
  fee?.lines.some((l) => l.kind === "free_delivery") ?? false
