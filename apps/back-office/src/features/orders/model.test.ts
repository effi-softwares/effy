import { describe, expect, it } from "vitest"

import {
  type OrderDetail,
  type OrderPackage,
  DELIVERY_CHOICE_LABEL,
  deliveryTypeText,
  deliveryWhenText,
  journeyOf,
  journeySteps,
} from "./model"

const pkg = (over: Partial<OrderPackage> = {}): OrderPackage => ({
  statusView: null,
  fulfillmentId: "f1",
  packageCode: "7K3Q9M",
  shopId: "s1",
  shopName: "Shop One",
  status: "with_driver",
  itemCount: 2,
  subtotalAmount: "20.00",
  deliveredBy: "courier",
  arrival: null,
  driverName: null,
  milestones: [],
  cantSupply: null,
  courier: null,
  ...over,
})

describe("who delivers and when, in staff words (133)", () => {
  it("names who delivers with the one set of words", () => {
    expect(deliveryTypeText("effy")).toBe("Delivered by Effy")
    expect(deliveryTypeText("courier")).toBe("Courier delivery")
  })

  it("says an Effy order by its day and a courier order by its estimate", () => {
    const o = (over: Partial<OrderDetail>) =>
      ({ deliveryType: "effy", deliveryDate: null, courierEstimate: null, ...over }) as OrderDetail
    expect(deliveryWhenText(o({ deliveryDate: "2026-12-18" }))).toBe("Fri 18 Dec")
    expect(deliveryWhenText(o({ deliveryType: "courier", courierEstimate: "usually 3-5 business days" }))).toBe(
      "Courier delivery - usually 3-5 business days",
    )
    expect(deliveryWhenText(o({}))).toBeNull()
  })

  it("has a plain label for each way the day was chosen", () => {
    expect(Object.keys(DELIVERY_CHOICE_LABEL).sort()).toEqual(["chosen", "next"])
    for (const label of Object.values(DELIVERY_CHOICE_LABEL)) expect(label).not.toMatch(/_/)
  })
})

describe("a package's journey", () => {
  const view = (status: string, detail: string | null = null) =>
    ({ status, word: status, detail, driverName: null }) as OrderPackage["statusView"]
  const ms = (...steps: [string, string][]) => steps.map(([status, at]) => ({ status, at })) as OrderPackage["milestones"]

  it("walks an Effy driver's steps, and a courier's sent from the warehouse", () => {
    expect(journeySteps({ deliveredBy: "effy" })).toEqual(["preparing", "ready", "with_driver", "delivered"])
    expect(journeySteps({ deliveredBy: "courier" })).toEqual(["preparing", "ready", "sent_by_courier"])
  })

  it("marks the steps done, the one it is at, and when each was reached", () => {
    const j = journeyOf(
      pkg({ deliveredBy: "effy", statusView: view("with_driver"), milestones: ms(["preparing", "t0"], ["ready", "t1"], ["with_driver", "t2"]) }),
    )
    expect(j.map((s) => s.state)).toEqual(["done", "done", "current", "todo"])
    expect(j.map((s) => s.at)).toEqual(["t0", "t1", "t2", null])
  })

  it("finishes on delivered: its last step is done, not current", () => {
    const j = journeyOf(pkg({ deliveredBy: "effy", statusView: view("delivered"), milestones: ms(["delivered", "t9"]) }))
    expect(j.at(-1)).toMatchObject({ state: "done", at: "t9" })
  })

  it("puts a problem on the step after the last one reached, in its own words", () => {
    const j = journeyOf(
      pkg({ deliveredBy: "effy", statusView: view("returning", "Coming back to the warehouse"), milestones: ms(["preparing", "t0"], ["ready", "t1"], ["with_driver", "t2"]) }),
    )
    expect(j.map((s) => s.state)).toEqual(["done", "done", "done", "problem"])
    expect(j[3]!.note).toBe("Coming back to the warehouse")
  })

  it("never shows a time for a step the package has not reached (a reopened package's old \"ready\")", () => {
    const j = journeyOf(pkg({ deliveredBy: "effy", statusView: view("preparing"), milestones: ms(["preparing", "t0"], ["ready", "t1"]) }))
    expect(j[0]).toMatchObject({ state: "current", at: "t0" })
    expect(j[1]).toMatchObject({ state: "todo", at: null })
  })
})
