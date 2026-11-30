import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { DeliveryPhotos } from "./DeliveryPhotos"

/** Pilot fix 24: the door photo on the customer's own order page. */
describe("DeliveryPhotos", () => {
  it("shows each photo through its signed link, with when it was taken, under the anchor the email links to", () => {
    const { container } = render(<DeliveryPhotos photos={[{ imageUrl: "https://signed.example/proof/d1/a.jpg", takenAt: "2026-11-30T05:12:00Z" }]} />)
    expect(screen.getByRole("heading", { name: "Where we left it" })).toBeInTheDocument()
    expect(screen.getByAltText("Your order where the driver left it")).toHaveAttribute("src", "https://signed.example/proof/d1/a.jpg")
    expect(screen.getByText(/^Taken /)).toBeInTheDocument()
    expect(container.querySelector("#delivery-photo")).not.toBeNull()
  })

  it("draws nothing without a photo", () => {
    const { container } = render(<DeliveryPhotos photos={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
