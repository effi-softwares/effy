import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { OrderDetail } from "../model"
import { DeliveryTypeSection } from "./DeliveryTypeSection"

const order = (over: Partial<OrderDetail>): OrderDetail =>
  ({
    id: "o1",
    deliveryType: "effy",
    deliveryDate: null,
    deliveryChoice: null,
    courierEstimate: null,
    canChangeDay: false,
    ...over,
  }) as OrderDetail

describe("133 - the order's delivery, for staff", () => {
  it("an Effy order: the shop's words for who delivers, the day and how it was chosen", () => {
    render(<DeliveryTypeSection order={order({ deliveryDate: "2026-12-18", deliveryChoice: "chosen" })} />)
    expect(screen.getByText("Effy driver", { selector: "dd" })).toBeInTheDocument()
    expect(screen.getByText("Fri 18 Dec", { selector: "dd" })).toBeInTheDocument()
    expect(screen.getByText("A later day the customer chose", { selector: "dd" })).toBeInTheDocument()
    expect(screen.queryByText("Customer was told")).not.toBeInTheDocument()
  })

  it("a courier order: the estimate as sold, never a day", () => {
    render(<DeliveryTypeSection order={order({ deliveryType: "courier", courierEstimate: "usually 3-5 business days" })} />)
    expect(screen.getByText("Courier", { selector: "dd" })).toBeInTheDocument()
    expect(screen.getByText("Courier delivery - usually 3-5 business days")).toBeInTheDocument()
    expect(screen.queryByText("Delivery day")).not.toBeInTheDocument()
  })

  it("offers no window, move or courier-service action", () => {
    render(<DeliveryTypeSection order={order({ deliveryDate: "2026-12-18", canChangeDay: true })} />)
    expect(screen.queryByRole("button", { name: /Send by courier|Deliver by Effy|window|Change day or time/i })).toBeNull()
  })
})
