import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { OrderDetail } from "../model"
import { renderList } from "@/test/renderList"

import { DeliveryTypeSection } from "./DeliveryTypeSection"

const order = (over: Partial<OrderDetail>): OrderDetail =>
  ({
    id: "o1",
    deliveryType: "effy",
    deliveryDate: null,
    deliveryChoice: null,
    courierEstimate: null,
    canChangeDay: false,
    delivery: { route: null, attempts: 0, attemptsLimit: 2, couldNotDeliverAt: null },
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

  it("135: the route it is on opens in Dispatch, with failed drops of the limit and when it could not be delivered", async () => {
    renderList(() => (
      <DeliveryTypeSection
        order={order({
          deliveryDate: "2026-12-18",
          delivery: {
            route: { routeId: "r1", number: 3, driverName: "Ana Diaz", runTime: "13:00" },
            attempts: 2,
            attemptsLimit: 2,
            couldNotDeliverAt: "2026-12-18T05:30:00Z",
          },
        })}
      />
    ))
    expect(await screen.findByRole("link", { name: "Route 3 · Ana Diaz · 13:00 run" })).toHaveAttribute("href", "/dispatch/routes/r1")
    expect(screen.getByText("2 of 2", { selector: "dd" })).toBeInTheDocument()
    expect(screen.getByText(/its items are refunded/)).toBeInTheDocument()
  })

  it("135: no route rows for a courier order", () => {
    render(<DeliveryTypeSection order={order({ deliveryType: "courier", courierEstimate: "usually 3-5 business days" })} />)
    expect(screen.queryByText("Route")).not.toBeInTheDocument()
    expect(screen.queryByText("Failed drops")).not.toBeInTheDocument()
  })
})
