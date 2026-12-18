import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@tanstack/react-router", async () => (await import("./router-mock")).routerMock)

const getBatch = vi.hoisted(() => vi.fn())
vi.mock("../repo", () => ({ getBatch, getBuyList: vi.fn() }))

import { BatchScreen } from "../BatchScreen"
import { batchStateLine, validateBatchSearch } from "../model"

import { batch, pkg } from "./fixtures"

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => vi.clearAllMocks())

describe("Today's batch (134 B-05)", () => {
  it("says the batch is fixed after the cut-off, and lists every package with its words", async () => {
    getBatch.mockResolvedValue(batch())
    wrap(<BatchScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findByText(/^Fixed at /)).toBeInTheDocument()
    const table = screen.getByRole("table", { name: "Packages" })
    const courierRow = within(table).getByText("EFY-1002").closest("tr")!
    expect(within(courierRow).getByText("Courier - send by hand")).toBeInTheDocument()
    expect(within(courierRow).getByText("Waiting for the rest of the order")).toBeInTheDocument()
    expect(within(courierRow).getByText("Added after the cut-off")).toBeInTheDocument()
    expect(within(table).getByText("EFY-1001").closest("tr")).toHaveTextContent("Effy driver")
  })

  it("says it is not final before the cut-off", async () => {
    getBatch.mockResolvedValue(batch({ state: "preview", fixedAt: null }))
    wrap(<BatchScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findByText(/^Not final: orders can still come in until /)).toBeInTheDocument()
  })

  it("shows a package moved to another day, and a cancelled one, without Can't supply", async () => {
    getBatch.mockResolvedValue(
      batch({
        packages: [
          pkg({ change: { kind: "moved_away", toDate: "2026-12-19" } }),
          pkg({
            fulfillmentId: "f3",
            orderNumber: "EFY-1003",
            status: { status: "cancelled", word: "Cancelled", detail: "Couldn't supply", driverName: null },
            change: { kind: "cancelled" },
          }),
        ],
      }),
    )
    wrap(<BatchScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findByText(/^Moved to /)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Can't supply" })).not.toBeInTheDocument()
  })

  it("says the warehouse is closed that day", async () => {
    getBatch.mockResolvedValue(batch({ closed: { reason: "closed_day" }, packages: [] }))
    wrap(<BatchScreen search={{ date: "2026-12-25" }} onSearchChange={() => {}} />)
    expect(await screen.findByText("The warehouse is closed that day")).toBeInTheDocument()
    expect(getBatch).toHaveBeenCalledWith("2026-12-25")
  })

  it("moves a day at a time through the address", async () => {
    getBatch.mockResolvedValue(batch())
    const onSearchChange = vi.fn()
    wrap(<BatchScreen search={{ date: "2026-12-20" }} onSearchChange={onSearchChange} />)
    await userEvent.click(screen.getByRole("button", { name: "Day after" }))
    expect(onSearchChange).toHaveBeenCalledWith({ date: "2026-12-21" })
  })

  it("offers Can't supply on a package still in the warehouse", async () => {
    getBatch.mockResolvedValue(batch())
    wrap(<BatchScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findAllByRole("button", { name: "Can't supply" })).toHaveLength(2)
  })

  it("reads only a well-formed day from the address", () => {
    expect(validateBatchSearch({ date: "2026-12-18" })).toEqual({ date: "2026-12-18" })
    expect(validateBatchSearch({ date: "tomorrow" })).toEqual({})
  })

  it("writes the state line from the cut-off", async () => {
    await waitFor(() =>
      expect(batchStateLine({ state: "preview", cutoffAt: "2026-12-18T00:00:00.000Z" })).toMatch(/^Not final: orders can still come in until 11:00/),
    )
  })
})
