import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { melbourneDate, type BackOfficeRole, type RouteDetailDTO, type RouteSummaryDTO, type RunsDayDTO } from "@effy/shared-types"

import { renderList } from "@/test/renderList"

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock("@/lib/api", () => ({ api }))
const roles = vi.hoisted(() => ({ current: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))
vi.mock("@/lib/telemetry", () => ({ track: vi.fn() }))

const { DispatchScreen } = await import("./DispatchScreen")
const { RouteDetailScreen } = await import("./RouteDetailScreen")

const TODAY = melbourneDate(new Date())

const route = (over: Partial<RouteSummaryDTO> = {}): RouteSummaryDTO => ({
  routeId: "r1",
  number: 1,
  driver: { id: "d1", name: "Ana Diaz" },
  van: { id: "v1", registration: "1AB2CD", payloadKg: 800, chilled: false, frozen: false },
  status: "planned",
  startKind: "quarters",
  pickups: 2,
  drops: 6,
  done: 0,
  failed: 0,
  lengthKm: 23.4,
  minutes: 95,
  kg: 120,
  chilled: false,
  frozen: false,
  ...over,
})

const DAY: RunsDayDTO = {
  date: TODAY,
  isDeliveryDay: true,
  runs: [
    {
      runId: "run1",
      runTime: "13:00",
      isLast: false,
      status: "planned",
      plannedAt: `${TODAY}T02:02:00Z`,
      late: false,
      reason: null,
      routes: [route(), route({ routeId: "r2", number: 2, driver: { id: "d2", name: "Ben Ito" }, startKind: "last_stop" })],
      waiting: [{ orderId: "o9", orderNumber: "EF-1009", postcode: "3182", reason: "waiting_for_rest", stillPacking: ["South"] }],
    },
    { runId: null, runTime: "15:00", isLast: true, status: "scheduled", plannedAt: null, late: false, reason: null, routes: [], waiting: [] },
  ],
  driversWithoutRoute: [{ driverId: "d3", name: "Cy Ruiz", why: "vehicle_check", locationShared: false }],
}

const DETAIL: RouteDetailDTO = {
  ...route(),
  runId: "run1",
  runDate: TODAY,
  runTime: "13:00",
  startedAt: null,
  finishedAt: null,
  endedAt: null,
  endedReason: null,
  stops: [
    { stopId: "s1", seq: 1, kind: "pickup", status: "pending", removedReason: null, warehouseName: "North", orderId: null, orderNumber: null, suburb: null, postcode: null, bags: 3, arrivedAt: null, finishedAt: null, failureReason: null, proofMethod: null, proofAvailable: false },
    { stopId: "s2", seq: 2, kind: "drop", status: "pending", removedReason: null, warehouseName: null, orderId: "o1", orderNumber: "EF-1001", suburb: "St Kilda", postcode: "3182", bags: 2, arrivedAt: null, finishedAt: null, failureReason: null, proofMethod: null, proofAvailable: false },
  ],
} as RouteDetailDTO

beforeEach(() => {
  vi.clearAllMocks()
  roles.current = ["manager"]
  api.get.mockImplementation((url: string) => {
    if (url.startsWith("/fleet/v1/runs")) return Promise.resolve(DAY)
    if (url.startsWith("/fleet/v1/routes/")) return Promise.resolve(DETAIL)
    return Promise.reject(new Error(url))
  })
  api.post.mockResolvedValue(DAY)
})

describe("Dispatch (135)", () => {
  it("shows each run with its routes as rows, what waits and why, and drivers without a route", async () => {
    renderList(DispatchScreen, "/dispatch")
    expect(await screen.findByRole("link", { name: "Route 1" })).toHaveAttribute("href", "/dispatch/routes/r1")
    expect(screen.getByText("Ana Diaz")).toBeInTheDocument()
    expect(screen.getByText("Not planned yet")).toBeInTheDocument()
    expect(screen.getByText("EF-1009")).toBeInTheDocument()
    expect(screen.getByText("Cy Ruiz")).toBeInTheDocument()
    expect(screen.getByText("Vehicle check not cleared")).toBeInTheDocument()
    expect(screen.getAllByText("Location not shared").length).toBeGreaterThan(0)
  })

  it("a manager can re-plan a run", async () => {
    renderList(DispatchScreen, "/dispatch")
    await userEvent.click(await screen.findByRole("button", { name: /re-plan/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/fleet/v1/runs/run1/replan", {}))
  })

  it("customer support reads Dispatch without actions", async () => {
    roles.current = ["csa"]
    renderList(DispatchScreen, "/dispatch")
    await screen.findByRole("link", { name: "Route 1" })
    expect(screen.queryByRole("button", { name: /re-plan|plan now/i })).not.toBeInTheDocument()
  })
})

describe("A route (135)", () => {
  const show = () => renderList(() => <RouteDetailScreen routeId="r1" />, "/dispatch/routes/r1")

  it("lists warehouses first, then drops, with Move drop and End route for a manager", async () => {
    show()
    const table = await screen.findByRole("table", { name: "Stops of route 1" })
    const rows = within(table).getAllByRole("row").slice(1)
    expect(rows[0]).toHaveTextContent("Pick up North")
    expect(rows[1]).toHaveTextContent("Drop EF-1001")
    expect(within(rows[1]!).getByRole("button", { name: "Move drop" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "End route" })).toBeInTheDocument()
  })

  it("customer support sees the stops and no actions", async () => {
    roles.current = ["csa"]
    show()
    await screen.findByRole("table", { name: "Stops of route 1" })
    expect(screen.queryByRole("button", { name: "Move drop" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "End route" })).not.toBeInTheDocument()
  })

  it("ending a route asks for a reason and sends it", async () => {
    api.post.mockResolvedValue({ ...DETAIL, status: "ended" })
    show()
    await userEvent.click(await screen.findByRole("button", { name: "End route" }))
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"))
    await userEvent.type(within(dialog).getByRole("textbox"), "Van broke down")
    await userEvent.click(within(dialog).getByRole("button", { name: /end route/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/fleet/v1/routes/r1/end", { reason: "Van broke down" }))
  })
})
