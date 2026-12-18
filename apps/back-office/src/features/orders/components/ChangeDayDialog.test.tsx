import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const changeDeliveryDay = vi.hoisted(() => vi.fn())
const getDeliveryDayOptions = vi.hoisted(() => vi.fn())
vi.mock("../repo", async () => ({
  ...(await vi.importActual<object>("../repo")),
  changeDeliveryDay,
  getDeliveryDayOptions,
}))

const { ChangeDayDialog } = await import("./ChangeDayDialog")

// Thu 17 Dec 2026, 10:00 in Melbourne.
const NOW = new Date("2026-12-16T23:00:00Z")

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ChangeDayDialog orderId="o1" currentDay="2026-12-18" open onOpenChange={() => {}} now={NOW} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  changeDeliveryDay.mockReset()
  getDeliveryDayOptions.mockReset()
  getDeliveryDayOptions.mockResolvedValue({
    days: [
      { day: "2026-12-17", open: false, full: false },
      { day: "2026-12-18", open: true, full: false },
      { day: "2026-12-19", open: true, full: true },
      { day: "2026-12-20", open: false, full: false },
      { day: "2026-12-21", open: true, full: false },
    ],
  })
})

/** 133 US10 / FR-030. */
describe("ChangeDayDialog", () => {
  it("asks for the next 30 days and offers only open days other than the current one, a full day included", async () => {
    show()
    expect(await screen.findByLabelText(/Sat 19 Dec/)).toBeInTheDocument()
    expect(getDeliveryDayOptions).toHaveBeenCalledWith("o1", "2026-12-17", "2027-01-16")
    expect(screen.getByText("Over the daily limit")).toBeInTheDocument()
    expect(screen.getByLabelText("Mon 21 Dec")).toBeInTheDocument()
    expect(screen.queryByLabelText("Thu 17 Dec")).toBeNull()
    expect(screen.queryByLabelText("Sun 20 Dec")).toBeNull()
    expect(screen.queryByLabelText("Fri 18 Dec")).toBeNull()
  })

  it("needs a day and a reason, then sends the day the page showed as the expected one", async () => {
    changeDeliveryDay.mockResolvedValue({ changeId: "c1", day: "2026-12-21" })
    show()
    await userEvent.click(await screen.findByLabelText("Mon 21 Dec"))
    const save = screen.getByRole("button", { name: "Change day" })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/^Why/), "Customer away on Friday")
    await userEvent.click(save)
    await waitFor(() =>
      expect(changeDeliveryDay).toHaveBeenCalledWith("o1", {
        day: "2026-12-21",
        reason: "Customer away on Friday",
        expectedDay: "2026-12-18",
      }),
    )
  })

  it("says a refusal in back-office's own words, never the server's", async () => {
    changeDeliveryDay.mockImplementation(async () => {
      throw { kind: "unknown", status: 409, title: "Conflict", code: "day_closed", detail: "raw server words" }
    })
    show()
    await userEvent.click(await screen.findByLabelText("Mon 21 Dec"))
    await userEvent.type(screen.getByLabelText(/^Why/), "Asked")
    await userEvent.click(screen.getByRole("button", { name: "Change day" }))
    expect(await screen.findByText(/Effy does not deliver that day/)).toBeInTheDocument()
    expect(screen.queryByText("raw server words")).toBeNull()
  })
})
