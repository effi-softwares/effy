import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ShopPickListDTO } from "@effy/shared-types"

vi.mock("@tanstack/react-router", async () => (await import("./router-mock")).routerMock)

const getBatch = vi.hoisted(() => vi.fn())
vi.mock("../repo", () => ({ getBatch, getBuyList: vi.fn() }))

const apiGet = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api", () => ({ api: { get: apiGet } }))

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
vi.mock("@effy/design-system/ui", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), toast }))

import { PackSheetsScreen } from "../PackSheetsScreen"
import { fetchPackSheets, renderPackSheet } from "../printPackSheets"

import { batch, pkg } from "./fixtures"

function sheet(n: number): ShopPickListDTO {
  return {
    fulfillmentId: `f${n}`,
    orderNumber: `EFY-${n}`,
    customerName: "Ada",
    paidAt: "2026-12-17T22:00:00.000Z",
    deliveredBy: "effy_driver",
    lines: [
      { name: "Frozen peas", variantLabel: "1 kg", variantCode: "V000001", sku: "PEA-1", quantity: 2, storageClass: "frozen", toBuy: 1 },
    ],
  }
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => vi.clearAllMocks())

describe("Pack sheets (134 B-07)", () => {
  it("reads every page, however many there are", async () => {
    apiGet
      .mockResolvedValueOnce({ lists: [sheet(1), sheet(2)], next: "c1" })
      .mockResolvedValueOnce({ lists: [sheet(3)], next: null })
    const docs = await fetchPackSheets({ date: "2026-12-18" })
    expect(docs.map((d) => d.orderNumber)).toEqual(["EFY-1", "EFY-2", "EFY-3"])
    expect(apiGet).toHaveBeenNthCalledWith(1, "/shop/v1/pick-lists?date=2026-12-18")
    expect(apiGet).toHaveBeenNthCalledWith(2, "/shop/v1/pick-lists?date=2026-12-18&after=c1")
  })

  it("marks what was not on the shelf to buy from the supplier", () => {
    expect(renderPackSheet(sheet(1))).toContain("Not on shelf - buy from supplier: 1")
  })

  it("lists the packages that get a sheet, leaving out cancelled and moved ones", async () => {
    getBatch.mockResolvedValue(
      batch({
        packages: [
          pkg(),
          pkg({ fulfillmentId: "f2", orderNumber: "EFY-1002", change: { kind: "moved_away", toDate: "2026-12-19" } }),
          pkg({
            fulfillmentId: "f3",
            orderNumber: "EFY-1003",
            status: { status: "cancelled", word: "Cancelled", detail: null, driverName: null },
            change: { kind: "cancelled" },
          }),
        ],
      }),
    )
    wrap(<PackSheetsScreen search={{}} />)
    expect(await screen.findByText("EFY-1001")).toBeInTheDocument()
    expect(screen.queryByText("EFY-1002")).not.toBeInTheDocument()
    expect(screen.queryByText("EFY-1003")).not.toBeInTheDocument()
  })

  it("never claims a print when the browser blocked the window", async () => {
    getBatch.mockResolvedValue(batch())
    apiGet.mockResolvedValue({ lists: [sheet(1)], next: null })
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    wrap(<PackSheetsScreen search={{}} />)
    await userEvent.click(await screen.findByRole("button", { name: "Print all" }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Your browser blocked the print window. Allow pop-ups for this site and try again."),
    )
    open.mockRestore()
  })
})
