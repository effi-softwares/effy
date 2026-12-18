import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const repo = vi.hoisted(() => ({ getDriverHours: vi.fn(), getDriverHoursCsv: vi.fn(), getMoneyReport: vi.fn() }))
const roles = vi.hoisted(() => ({ current: ["manager"] as string[] }))
const downloadCsv = vi.hoisted(() => vi.fn())
vi.mock("./repo", () => repo)
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))
vi.mock("@effy/web-kit/activity-log", () => ({ downloadCsv }))
vi.mock("@effy/web-kit/tour", () => ({ useTourPage: () => undefined, tourStatus: () => "ready" }))

const { ExportsScreen } = await import("./ExportsScreen")

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ExportsScreen />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  roles.current = ["manager"]
  repo.getDriverHours.mockResolvedValue({ from: "2026-11-17", to: "2026-11-30", days: [], drivers: [{ driverId: "d1", driverName: "Sam Rivera", minutes: 1530, days: 3 }] })
})

/** Pilot fixes 27-28. */
describe("ExportsScreen", () => {
  it("shows each driver's days and hours, and downloads them as CSV", async () => {
    repo.getDriverHoursCsv.mockResolvedValue({ csv: "Driver,Day\r\n" })
    show()
    expect(await screen.findByText("Sam Rivera")).toBeInTheDocument()
    expect(screen.getByText("25.50 h")).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole("button", { name: "Download CSV" })[0]!)
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledWith("Driver,Day\r\n", expect.stringMatching(/^driver-hours-/)))
  })

  it("downloads each money export for the period", async () => {
    repo.getMoneyReport.mockResolvedValue({ csv: "Shop,Owed\r\n", rows: 1 })
    show()
    await screen.findByText("Sam Rivera")
    const owed = screen.getByText("What each warehouse is owed").closest("li")!
    await userEvent.click(owed.querySelector("button")!)
    await waitFor(() => expect(repo.getMoneyReport).toHaveBeenCalledWith("shops", expect.any(String), expect.any(String)))
    expect(downloadCsv).toHaveBeenCalledWith("Shop,Owed\r\n", expect.stringMatching(/^shops-/))
  })

  it("customer support sees no figures and asks for none", () => {
    roles.current = ["csa"]
    show()
    expect(screen.getByText("Only an administrator or manager can see exports.")).toBeInTheDocument()
    expect(repo.getDriverHours).not.toHaveBeenCalled()
  })
})
