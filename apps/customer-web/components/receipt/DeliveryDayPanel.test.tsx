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

  it("gives a sent courier order a Track parcel link per tracking link (134)", () => {
    const courier = { type: "courier" as const, date: null, courierEstimate: "usually 3-5 business days" }
    render(<DeliveryDayPanel stage="sent_by_courier" delivery={courier} tracking={["https://t.example.com/1", "https://t.example.com/2"]} now={NOW} />)
    const links = screen.getAllByRole("link", { name: "Track parcel" })
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://t.example.com/1", "https://t.example.com/2"])
  })

  it("says tracking will follow by email when there is no link yet (134)", () => {
    const courier = { type: "courier" as const, date: null, courierEstimate: "usually 3-5 business days" }
    render(<DeliveryDayPanel stage="sent_by_courier" delivery={courier} now={NOW} />)
    expect(screen.getByText("Tracking will follow by email")).toBeInTheDocument()
    expect(screen.queryByRole("link")).toBeNull()
  })
})
