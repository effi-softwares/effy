import { describe, expect, it } from "vitest"

import type { DeliveryQuoteDTO, EffyDaysDTO } from "@effy/shared-types"

import { carryDay, chooseDay, chosenFee, courierOf, daysAfterNext, deliveryTypeOf, effyOf, isFreeDelivery } from "./delivery-choice"

const fee = (total: string) => ({ lines: [{ kind: "delivery" as const, amount: total }], totalAmount: total })
const effy: EffyDaysDTO = {
  nextDay: "2026-12-18",
  cutoffAt: null,
  choosableDays: ["2026-12-18", "2026-12-19", "2026-12-21"],
  fee: fee("6.50"),
}
const quote = (over: Partial<DeliveryQuoteDTO> = {}): DeliveryQuoteDTO => ({
  postcode: "3121",
  serviced: true,
  coverage: "effy",
  expiresAt: "2026-12-17T12:00:00+11:00",
  effy,
  ...over,
})
const courierQuote = quote({
  coverage: "courier",
  effy: null,
  courier: { estimate: "usually 3-5 business days", fee: { lines: [{ kind: "courier", amount: "14.00" }], totalAmount: "14.00" } },
})

describe("reading a quote (133)", () => {
  it("answers exactly one of Effy, courier or nobody", () => {
    expect(deliveryTypeOf(quote())).toBe("effy")
    expect(effyOf(quote())).toBe(effy)
    expect(courierOf(quote())).toBeNull()
    expect(deliveryTypeOf(courierQuote)).toBe("courier")
    expect(effyOf(courierQuote)).toBeNull()
    expect(deliveryTypeOf(quote({ serviced: false, coverage: "none", effy: null, refusal: "no_delivery_day" }))).toBeNull()
    expect(deliveryTypeOf(null)).toBeNull()
  })

  it("has one fee whichever day: Effy's, or the courier's", () => {
    expect(chosenFee(quote())?.totalAmount).toBe("6.50")
    expect(chosenFee(courierQuote)?.totalAmount).toBe("14.00")
    expect(chosenFee(null)).toBeNull()
  })

  it("knows a free fee by its line", () => {
    expect(isFreeDelivery({ lines: [{ kind: "delivery", amount: "6.50" }, { kind: "free_delivery", amount: "-6.50" }], totalAmount: "0.00" })).toBe(true)
    expect(isFreeDelivery(fee("6.50"))).toBe(false)
  })
})

describe("the order's day (133 US1/US2)", () => {
  it("starts on the next delivery day, kept", () => {
    expect(carryDay(quote(), null)).toEqual({ date: "2026-12-18", choice: "next" })
  })

  it("keeps a later day the shopper chose while it is still choosable", () => {
    expect(carryDay(quote(), { date: "2026-12-21", choice: "chosen" })).toEqual({ date: "2026-12-21", choice: "chosen" })
  })

  it("falls back to the next day when the chosen one is gone, and follows the next day when it moves", () => {
    expect(carryDay(quote(), { date: "2026-12-20", choice: "chosen" })).toEqual({ date: "2026-12-18", choice: "next" })
    const moved = quote({ effy: { ...effy, nextDay: "2026-12-19", choosableDays: ["2026-12-19", "2026-12-21"] } })
    expect(carryDay(moved, { date: "2026-12-18", choice: "next" })).toEqual({ date: "2026-12-19", choice: "next" })
  })

  it("has no day for a courier order", () => {
    expect(carryDay(courierQuote, { date: "2026-12-18", choice: "next" })).toBeNull()
  })

  it("reads the next day as kept and any other as chosen, and counts days after the next one", () => {
    expect(chooseDay(effy, "2026-12-18")).toEqual({ date: "2026-12-18", choice: "next" })
    expect(chooseDay(effy, "2026-12-21")).toEqual({ date: "2026-12-21", choice: "chosen" })
    expect(daysAfterNext(effy, "2026-12-21")).toBe(2)
    expect(daysAfterNext(effy, "2026-12-25")).toBe(-1)
  })
})
