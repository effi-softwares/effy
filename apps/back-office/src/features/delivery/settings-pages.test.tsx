import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ComponentType } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { BackOfficeRole, DeliverySettingsDTO, RoutingSettingsDTO } from "@effy/shared-types"

const repo = vi.hoisted(() => ({
  getSettings: vi.fn(),
  putSettings: vi.fn(),
  addClosedDate: vi.fn(),
  removeClosedDate: vi.fn(),
  getRouting: vi.fn(),
  putRouting: vi.fn(),
}))
vi.mock("./repo", async () => ({ ...(await vi.importActual<object>("./repo")), ...repo }))

const roles = vi.hoisted(() => ({ current: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))

const { DeliveryDaysScreen, runTimesOf } = await import("./DeliveryDaysScreen")
const { RoutingScreen } = await import("./RoutingScreen")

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
  runTimes: ["13:00", "15:00"],
}
const ROUTING: RoutingSettingsDTO = {
  quarters: { address: "Port Melbourne depot", lat: -37.826, lng: 144.925 },
  maxStopsPerRoute: 25,
  averageSpeedKmh: 30,
  minutesPerPickup: 5,
  minutesPerDrop: 3,
  roadFactor: 1.3,
  balanceWeight: 1,
  exceptionsAlertThreshold: 10,
  locationFreshMinutes: 15,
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
  repo.getRouting.mockResolvedValue(ROUTING)
  repo.putRouting.mockResolvedValue(ROUTING)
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

  it("135: shows the run times and saves them as a list", async () => {
    show(DeliveryDaysScreen)
    expect(await screen.findByLabelText("Run times")).toHaveValue("13:00, 15:00")
    await retype("Run times", "16:30, 13:00")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(repo.putSettings).toHaveBeenCalledWith({ ...SAVED, runTimes: ["16:30", "13:00"] }))
  })

  it("135: reads run times typed with spaces", () => {
    expect(runTimesOf(" 13:00,15:00 ")).toEqual(["13:00", "15:00"])
    expect(runTimesOf("")).toEqual([])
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

describe("Settings › Routing (135)", () => {
  it("shows drivers' quarters and every value the engine plans with", async () => {
    show(RoutingScreen)
    expect(await screen.findByLabelText("Name or address")).toHaveValue("Port Melbourne depot")
    expect(screen.getByLabelText("Latitude")).toHaveValue("-37.826")
    expect(screen.getByLabelText("Longitude")).toHaveValue("144.925")
    expect(screen.getByLabelText("Most drops on a route")).toHaveValue("25")
    expect(screen.getByLabelText("Road factor")).toHaveValue("1.3")
    expect(screen.queryByText("Drivers' quarters are not set")).not.toBeInTheDocument()
  })

  it("⚠ says runs won't plan while the quarters are unset", async () => {
    repo.getRouting.mockResolvedValue({ ...ROUTING, quarters: null })
    show(RoutingScreen)
    expect(await screen.findByText("Drivers' quarters are not set")).toBeInTheDocument()
  })

  it("saves every value as a number", async () => {
    show(RoutingScreen)
    await retype("Most drops on a route", "30")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(repo.putRouting).toHaveBeenCalledWith({ ...ROUTING, maxStopsPerRoute: 30 }))
  })

  it("refuses a value out of range in the form's words, sending nothing", async () => {
    show(RoutingScreen)
    const field = await retype("Most drops on a route", "500")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("Between 1 and 100")).toBeInTheDocument()
    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(repo.putRouting).not.toHaveBeenCalled()
  })

  it("refuses quarters outside Australia", async () => {
    show(RoutingScreen)
    await retype("Latitude", "51.5")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText("A place in Australia")).toBeInTheDocument()
    expect(repo.putRouting).not.toHaveBeenCalled()
  })

  it("a role that cannot manage delivery can change nothing", async () => {
    show(RoutingScreen, ["csa"])
    expect(await screen.findByLabelText("Most drops on a route")).toBeDisabled()
    expect(screen.getByRole("note")).toHaveTextContent(/only an administrator or manager/i)
  })
})
