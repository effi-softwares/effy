import type { OrderSummaryDTO } from "@effy/shared-types"
import { describe, expect, it } from "vitest"

import { inPeriod, matchesFilter, orderRowWords, periodsFor } from "./order-summary"

const NOW = new Date("2026-10-12T02:00:00Z") // midday in Melbourne
const order = (over: Partial<OrderSummaryDTO> = {}): OrderSummaryDTO => ({
  id: "o1", orderNumber: "EF-1", status: "paid", placedAt: "2026-10-12T00:00:00Z", itemCount: 3,
  grandTotalAmount: "26.00", currency: "AUD", delivery: { type: "effy", date: "2026-10-12", courierEstimate: null }, ...over,
})
const tomorrow = { type: "effy" as const, date: "2026-10-13", courierEstimate: null }

describe("what an order row says", () => {
  it("a confirmed order says the day it arrives (133)", () => {
    const w = orderRowWords(order({ stage: "confirmed" }), NOW)
    expect(w).toMatchObject({ badge: "Confirmed", inProgress: true, line: "Arrives today" })
    expect(orderRowWords(order({ stage: "confirmed", delivery: tomorrow }), NOW).line).toBe("Arrives tomorrow")
  })

  it("an order on the way says so, with its day", () => {
    const w = orderRowWords(order({ stage: "on_the_way" }), NOW)
    expect(w.badge).toBe("On the way")
    expect(w.line).toBe("On the way - arrives today")
  })

  it("pilot fix 16 - a scheduled order says its day; a failed attempt says what happens next", () => {
    const scheduled = orderRowWords(order({ stage: "scheduled", delivery: { type: "effy", date: "2026-10-16", courierEstimate: null } }), NOW)
    expect(scheduled).toMatchObject({ badge: "Scheduled", inProgress: true, line: "Arrives Fri 16 Oct" })
    const failed = orderRowWords(order({ stage: "attempt_failed" }), NOW)
    expect(failed).toMatchObject({ badge: "Delivery attempt failed", inProgress: true })
    expect(failed.line).toBe("We couldn't deliver it. We'll try again on the next delivery day.")
    // 135: at the attempts limit.
    expect(orderRowWords(order({ stage: "could_not_deliver" }), NOW)).toMatchObject({ badge: "Couldn't be delivered", line: "We're refunding your items.", inProgress: false })
  })

  it("a delivered order says when it arrived, in Melbourne time", () => {
    const w = orderRowWords(order({ stage: "delivered", deliveredAt: "2026-10-05T06:12:00Z" }), NOW)
    expect(w).toMatchObject({ badge: "Delivered", tone: "brand", inProgress: false })
    expect(w.line).toMatch(/^Delivered 5 Oct, 5:12/)
  })

  it("⚠ a courier estimate is always said as an estimate", () => {
    const w = orderRowWords(order({ stage: "confirmed", delivery: { type: "courier", date: null, courierEstimate: "usually 3-5 business days" } }), NOW)
    expect(w.line).toBe("Courier delivery - usually 3-5 business days")
  })

  it("a full refund outranks the stage; a cancelled order outranks everything", () => {
    expect(orderRowWords(order({ stage: "delivered", fullyRefunded: true, refundedTotal: "26.00" })).badge).toBe("Refunded")
    expect(orderRowWords(order({ status: "canceled", fullyRefunded: true })).badge).toBe("Cancelled")
  })

  it("never invents an arrival for an order with no day on record", () => {
    expect(orderRowWords(order({ stage: "packing", delivery: { type: "effy", date: null, courierEstimate: null } }), NOW).line).toBe("Your order is being packed")
  })

  it("a row from a server without the new fields still reads sensibly", () => {
    expect(orderRowWords(order())).toEqual({ badge: "Paid", tone: "outline", line: null, inProgress: false })
  })
})

describe("the filters", () => {
  it("put each order where its badge says it is", () => {
    const moving = order({ stage: "packing" })
    const done = order({ stage: "delivered" })
    const partRefund = order({ stage: "delivered", refundedTotal: "6.00" })
    const cancelled = order({ status: "canceled" })
    expect([moving, done, partRefund, cancelled].map((o) => matchesFilter(o, "progress"))).toEqual([true, false, false, false])
    expect([moving, done, partRefund, cancelled].map((o) => matchesFilter(o, "delivered"))).toEqual([false, true, true, false])
    expect([moving, done, partRefund, cancelled].map((o) => matchesFilter(o, "refunded"))).toEqual([false, false, true, false])
    expect([moving, done, partRefund, cancelled].map((o) => matchesFilter(o, "cancelled"))).toEqual([false, false, false, true])
  })
})

describe("the time period", () => {
  it("offers the last three months, each year an order was placed in, and everything", () => {
    expect(periodsFor([order(), order({ placedAt: "2025-03-01T00:00:00Z" })]).map((p) => p.key)).toEqual(["recent", "2026", "2025", "all"])
  })

  it("keeps an order in the periods it belongs to", () => {
    const old = order({ placedAt: "2026-03-01T00:00:00Z" })
    expect(inPeriod(old, "recent", NOW)).toBe(false)
    expect(inPeriod(old, "2026", NOW)).toBe(true)
    expect(inPeriod(old, "all", NOW)).toBe(true)
    expect(inPeriod(order(), "recent", NOW)).toBe(true)
  })
})
