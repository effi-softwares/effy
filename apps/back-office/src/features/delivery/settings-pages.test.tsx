import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ComponentType } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { BackOfficeRole, DeliverySettingsDTO } from "@effy/shared-types"

const repo = vi.hoisted(() => ({
  getSettings: vi.fn(),
  putSettings: vi.fn(),
  addClosedDate: vi.fn(),
  removeClosedDate: vi.fn(),
}))
vi.mock("./repo", async () => ({ ...(await vi.importActual<object>("./repo")), ...repo }))

const roles = vi.hoisted(() => ({ current: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))

const { DeliveryDaysScreen } = await import("./DeliveryDaysScreen")

/** The one record Delivery days and Delivery fees share, every field set to something other than its default. */
const SETTINGS: DeliverySettingsDTO = {
  cutoffTime: "11:00",
  dailyOrderLimit: 80,
  daysAhead: 7,
  attemptsLimit: 2,
  closedWeekdays: [7],
  closedDates: [{ day: "2026-12-25", note: "Christmas Day", paidOrders: 0 }],
  courierOffered: true,
  courierEstimate: "usually 3-5 business days",
  pricingPoint: { latitude: "-37.813600", longitude: "144.963100" },
  costModel: { driverPerHour: "36.00", vanPerHour: "12.00", dropsPerHour: "6.00" },
  costPerDrop: "8.00",
  vehicleCheckRequired: true,
}
const SAVED = (({ closedDates: _d, costPerDrop: _c, ...rest }) => rest)(SETTINGS)

function show(Screen: ComponentType, as: BackOfficeRole[] = ["manager"]) {
  roles.current = as
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={qc}>
          <Screen />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  return render(<RouterProvider router={router} />)
}

async function retype(label: RegExp | string, value: string) {
  const input = await screen.findByLabelText(label)
  await userEvent.clear(input)
  await userEvent.type(input, value)
  return input
}


beforeEach(() => {
  vi.clearAllMocks()
  repo.getSettings.mockResolvedValue(SETTINGS)
  repo.putSettings.mockResolvedValue(SETTINGS)
  repo.addClosedDate.mockResolvedValue({ day: "2026-11-03", note: null, paidOrders: 0 })
  repo.removeClosedDate.mockResolvedValue(undefined)
})

describe("Settings › Delivery days", () => {
  it("shows the saved settings, with the closed weekday pressed and the closed dates listed", async () => {
    show(DeliveryDaysScreen)
    expect(await screen.findByLabelText(/daily cut-off/i)).toHaveValue("11:00")
    expect(screen.getByLabelText(/orders a day/i)).toHaveValue("80")
    expect(screen.getByLabelText(/customers can choose up to/i)).toHaveValue("7")
    expect(screen.getByLabelText(/delivery attempts/i)).toHaveValue("2")
    expect(screen.getByRole("button", { name: "Sun" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Mon" })).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByText("Fri 25 Dec")).toBeInTheDocument()
    expect(screen.getByText("Christmas Day")).toBeInTheDocument()
  })

  it("offers Save only once something changed, and Discard puts the saved values back", async () => {
    show(DeliveryDaysScreen)
    await screen.findByLabelText(/orders a day/i)
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument()
    const field = await retype(/orders a day/i, "120")
    await userEvent.click(screen.getByRole("button", { name: "Discard" }))
    expect(field).toHaveValue("80")
    expect(repo.putSettings).not.toHaveBeenCalled()
  })

  it("⚠ saves its own fields and sends Delivery fees' exactly as they were read", async () => {
    show(DeliveryDaysScreen)
    await retype(/orders a day/i, "120")
    await retype(/customers can choose up to/i, "14")
    await userEvent.click(screen.getByRole("button", { name: "Sat" }))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(repo.putSettings).toHaveBeenCalledWith({ ...SAVED, dailyOrderLimit: 120, daysAhead: 14, closedWeekdays: [6, 7] }),
    )
  })

  it("puts a named refusal on its field in the console's own words", async () => {
    repo.putSettings.mockRejectedValue({
      kind: "unknown",
      status: 422,
      title: "Refused",
      fields: [{ field: "daysAhead", message: "SERVER PROSE" }],
    })
    show(DeliveryDaysScreen)
    const field = await retype(/customers can choose up to/i, "40")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("A whole number of days, from 0 to 30.")).toBeInTheDocument()
    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(screen.queryByText(/SERVER PROSE/)).not.toBeInTheDocument()
  })

  it("⚠ closing a date says how many paid orders are on it, and that they keep their day", async () => {
    repo.addClosedDate.mockResolvedValue({ day: "2026-11-03", note: "Cup Day", paidOrders: 2 })
    show(DeliveryDaysScreen)
    await userEvent.type(await screen.findByLabelText("Date"), "2026-11-03")
    await userEvent.type(screen.getByLabelText(/note/i), "Cup Day")
    await userEvent.click(screen.getByRole("button", { name: "Close date" }))
    await waitFor(() => expect(repo.addClosedDate).toHaveBeenCalledWith("2026-11-03", "Cup Day"))
    expect(await screen.findByRole("status")).toHaveTextContent(
      "2 paid orders are already on Tue 3 Nov. They keep that day; change each one from its order page.",
    )
  })

  it("reopens a date", async () => {
    show(DeliveryDaysScreen)
    await userEvent.click(await screen.findByRole("button", { name: "Reopen" }))
    await waitFor(() => expect(repo.removeClosedDate).toHaveBeenCalledWith("2026-12-25"))
  })

  it("a role that cannot manage delivery sees everything and can change nothing", async () => {
    show(DeliveryDaysScreen, ["csa"])
    expect(await screen.findByLabelText(/orders a day/i)).toBeDisabled()
    expect(screen.getByRole("button", { name: "Sun" })).toBeDisabled()
    expect(screen.getByRole("note")).toHaveTextContent(/only an administrator or manager/i)
    expect(screen.queryByRole("button", { name: "Close date" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Reopen" })).not.toBeInTheDocument()
  })
})
