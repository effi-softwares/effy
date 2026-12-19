import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ProgressTrack } from "./ProgressTrack"

/** Pilot fix 16: five steps, and a failed attempt drawn where "On the way" is, in its own words. */
describe("ProgressTrack", () => {
  it("draws the five steps, the current one marked", () => {
    render(<ProgressTrack stage="scheduled" />)
    const steps = screen.getAllByRole("listitem").map((li) => li.textContent ?? "")
    expect(steps.map((t) => t.split(/ - |We|Your|Packed|Out/)[0]!.trim())).toEqual(["Confirmed", "Being packed", "Scheduled", "On the way", "Delivered"])
    expect(screen.getByText(/current step/).closest("li")?.textContent).toContain("Scheduled")
  })

  it("a failed attempt takes the place of On the way and says what happens next", () => {
    render(<ProgressTrack stage="attempt_failed" />)
    expect(screen.queryByText("On the way")).toBeNull()
    const current = screen.getByText(/current step/).closest("li")!
    expect(current.textContent).toContain("Delivery attempt failed")
    expect(current.textContent).toContain("We'll try again on the next delivery day")
  })

  it("135: an order that couldn't be delivered says its items are being refunded", () => {
    render(<ProgressTrack stage="could_not_deliver" />)
    const current = screen.getByText(/current step/).closest("li")!
    expect(current.textContent).toContain("Couldn't be delivered")
    expect(current.textContent).toContain("We're refunding your items")
  })
})
