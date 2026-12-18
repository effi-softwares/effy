import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { DeliveryDayPanel } from "./DeliveryDayPanel"

// Thu 17 Dec 2026, 10:00 in Melbourne.
const NOW = new Date("2026-12-16T23:00:00Z")

describe("DeliveryDayPanel (133)", () => {
  it("says who delivers and the day, on Effy's clock", () => {
    render(<DeliveryDayPanel stage="confirmed" delivery={{ type: "effy", date: "2026-12-18", courierEstimate: null }} now={NOW} />)
    expect(screen.getByText("Delivered by Effy")).toBeInTheDocument()
    expect(screen.getByText("Arrives tomorrow")).toBeInTheDocument()
  })

  it("says a courier order's estimate as an estimate, never a day", () => {
    render(
      <DeliveryDayPanel
        stage="confirmed"
        delivery={{ type: "courier", date: null, courierEstimate: "usually 3-5 business days" }}
        now={NOW}
      />,
    )
    expect(screen.getByText("Courier delivery - usually 3-5 business days")).toBeInTheDocument()
    expect(screen.queryByText(/Arrives/)).toBeNull()
  })
})
