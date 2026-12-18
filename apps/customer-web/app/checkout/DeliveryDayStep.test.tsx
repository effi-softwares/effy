import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { EffyDaysDTO } from "@effy/shared-types"

import { DeliveryDayStep } from "./DeliveryDayStep"

// Thu 17 Dec 2026, 09:40 in Melbourne; today's cut-off is 11:00.
const NOW = new Date("2026-12-16T22:40:00Z")
const fee = { lines: [{ kind: "delivery" as const, amount: "6.50" }], totalAmount: "6.50" }
const today: EffyDaysDTO = {
  nextDay: "2026-12-17",
  cutoffAt: "2026-12-17T11:00:00+11:00",
  choosableDays: ["2026-12-17", "2026-12-18", "2026-12-21"],
  fee,
}

function show(effy: EffyDaysDTO, chosen = { date: effy.nextDay, choice: "next" as const }, now = NOW) {
  const onChoose = vi.fn()
  const onCutoffPassed = vi.fn()
  render(
    <DeliveryDayStep effy={effy} chosen={chosen} onChoose={onChoose} onCutoffPassed={onCutoffPassed} currency="AUD" now={now} />,
  )
  return { onChoose, onCutoffPassed }
}

describe("DeliveryDayStep (133 US1/US2)", () => {
  it("says the day on Effy's clock with the countdown while today's cut-off is ahead, and the one fee", () => {
    show(today)
    expect(screen.getByRole("heading", { name: "Delivered by Effy" })).toBeInTheDocument()
    expect(screen.getByTestId("arrives-line")).toHaveTextContent("Arrives today")
    expect(screen.getByTestId("countdown")).toHaveTextContent("Order within 1 h 20 m for today")
    expect(screen.getByText("$6.50")).toBeInTheDocument()
  })

  it("has no countdown for a later day", () => {
    show({ ...today, nextDay: "2026-12-18", cutoffAt: null, choosableDays: ["2026-12-18", "2026-12-21"] })
    expect(screen.getByTestId("arrives-line")).toHaveTextContent("Arrives tomorrow")
    expect(screen.queryByTestId("countdown")).toBeNull()
  })

  it("asks for a fresh quote once the cut-off has passed", () => {
    const { onCutoffPassed } = show(today, undefined, new Date("2026-12-17T00:01:00Z"))
    expect(onCutoffPassed).toHaveBeenCalledTimes(1)
  })

  it("opens 'Choose another day' on the days offered only, and reports a later day as chosen", async () => {
    const user = userEvent.setup()
    const { onChoose } = show(today)
    await user.click(screen.getByRole("button", { name: "Choose another day" }))
    const days = screen.getAllByRole("radio")
    expect(days.map((d) => (d as HTMLInputElement).value)).toEqual(today.choosableDays)
    await user.click(screen.getByRole("radio", { name: "Mon 21 Dec" }))
    expect(onChoose).toHaveBeenCalledWith({ date: "2026-12-21", choice: "chosen" })
  })

  it("offers no chooser when only one day is open", () => {
    show({ ...today, choosableDays: ["2026-12-17"] })
    expect(screen.queryByRole("button", { name: "Choose another day" })).toBeNull()
  })
})
