import { screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AdminDriverListItem } from "@effy/shared-types"

const listDrivers = vi.hoisted(() => vi.fn())
const getDuty = vi.hoisted(() => vi.fn())
const roles = vi.hoisted(() => ({ current: [] as string[] }))

vi.mock("./repo", () => ({
  fetchDriverPage: listDrivers,
  fetchDriverViews: async () => ({ views: { employed: 1, active: 1, suspended: 0, offboarded: 0, everyone: 1 } }),
  getDuty,
  createDriver: vi.fn(),
  endDutySession: vi.fn(),
}))

vi.mock("@/features/auth/useSessionRoles", () => ({
  useSessionRoles: () => roles.current,
}))

import { onePage, renderList } from "@/test/renderList"

const { DriversListScreen } = await import("./DriversListScreen")

function driver(over: Partial<AdminDriverListItem> = {}): AdminDriverListItem {
  return {
    id: "d-1",
    name: "Sam Rivers",
    workEmail: "sam@effyshopping.com",
    dutyState: "off_duty",
    status: "active",
    blockedReasons: [],
    reviewAccount: false,
    ...over,
  }
}

const renderScreen = (url = "/drivers") => renderList(DriversListScreen, url)

beforeEach(() => {
  vi.clearAllMocks()
  roles.current = ["admin"]
  listDrivers.mockResolvedValue(onePage([driver()]))
  getDuty.mockResolvedValue({
    onDuty: [],
    unassigned: { readyToCollect: 0, readyToDeliver: 0, driversOnDuty: 0 },
  })
})

describe("DriversListScreen - the register", () => {
  it("lists drivers with their duty state and employment status - and no clearances (133)", async () => {
    renderScreen()
    expect(await screen.findByText("Sam Rivers")).toBeInTheDocument()
    expect(screen.getByText("sam@effyshopping.com")).toBeInTheDocument()
    expect(screen.getByText("Off duty")).toBeInTheDocument()
    expect(screen.queryByText("Cleared for")).toBeNull()
  })

  it("says on the register why a driver cannot be given work", async () => {
    listDrivers.mockResolvedValue(onePage([driver({ blockedReasons: ["no_vehicle"] })]))
    renderScreen()
    expect(await screen.findByText(/No vehicle assigned - cannot be given work/)).toBeInTheDocument()
  })

  it("explains the empty register instead of showing a bare empty table", async () => {
    listDrivers.mockResolvedValue(onePage([]))
    renderScreen()
    expect(await screen.findByText(/No drivers yet/)).toBeInTheDocument()
  })

  it("surfaces an error with a retry rather than an empty page", async () => {
    listDrivers.mockRejectedValue({ kind: "unavailable", status: 503, title: "Unavailable" })
    renderScreen()
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument())
  })

  it("⚠ hides every mutating control from a csa - absent, not disabled", async () => {
    roles.current = ["csa"]
    renderScreen()
    await screen.findByText("Sam Rivers")
    expect(screen.queryByRole("button", { name: /add driver/i })).not.toBeInTheDocument()
  })

  it("offers the create control to a manager", async () => {
    roles.current = ["manager"]
    renderScreen()
    expect(await screen.findByRole("button", { name: /add driver/i })).toBeInTheDocument()
  })

  it("⚠ pages the whole register - 053 shipped a console silently capped at 25 rows", async () => {
    listDrivers.mockResolvedValue(onePage([driver()], { total: 60 }))
    renderScreen()
    expect(await screen.findByText("1–1 of 60")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled()
  })

  it("disables Next when there is only one page", async () => {
    renderScreen()
    await screen.findByText("Sam Rivers")
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled()
  })
})

describe("DutyPanel - who is on duty", () => {
  it("shows who is on duty, since when and when they expect to finish", async () => {
    getDuty.mockResolvedValue({
      onDuty: [
        {
          driverId: "d-1",
          driverName: "Sam Rivers",
          zone: null,
          sessionId: "s-1",
          onDutySince: new Date(Date.now() - 3600_000).toISOString(),
          expectedEndAt: null,
          pastExpectedEnd: false,
          overdue: false,
        },
      ],
      unassigned: { readyToCollect: 0, readyToDeliver: 0, driversOnDuty: 1 },
    })
    renderScreen()
    expect(await screen.findByText("1 driver")).toBeInTheDocument()
    expect(screen.getAllByText("Sam Rivers").length).toBeGreaterThan(1)
    expect(screen.getByText("Finish time unknown")).toBeInTheDocument()
  })

  it("says drivers go on duty from the app, so nobody looks for a control that is not there", async () => {
    renderScreen()
    expect(await screen.findByText(/Drivers go on duty from the driver app/)).toBeInTheDocument()
  })
})
