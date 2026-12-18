import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ShopReturnsDTO } from "@effy/shared-types"

vi.mock("@tanstack/react-router", async () => (await import("@/features/batch/__tests__/router-mock")).routerMock)

const getReturns = vi.hoisted(() => vi.fn())
const scanReturns = vi.hoisted(() => vi.fn())
vi.mock("../repo", () => ({ getReturns, scanReturns }))

import { ReturnsScreen } from "../ReturnsScreen"

function returns(over: Partial<ShopReturnsDTO> = {}): ShopReturnsDTO {
  return {
    coming: [{ fulfillmentId: "f1", orderNumber: "EFY-3001", attempt: 1, bagsExpected: 2, bagsIn: 1 }],
    recent: [
      { fulfillmentId: "f2", orderNumber: "EFY-3002", attempt: 1, returnedAt: "2026-12-17T03:00:00.000Z", next: "retry" },
      { fulfillmentId: "f3", orderNumber: "EFY-3003", attempt: 3, returnedAt: "2026-12-16T03:00:00.000Z", next: "dispose" },
    ],
    ...over,
  }
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => vi.clearAllMocks())

describe("Returned bags (134 B-12)", () => {
  it("lists what is coming back and what is in, with what happens next", async () => {
    getReturns.mockResolvedValue(returns())
    wrap(<ReturnsScreen />)
    expect((await screen.findByText("EFY-3001")).closest("tr")).toHaveTextContent("1 of 2")
    expect(screen.getByText("EFY-3002").closest("tr")).toHaveTextContent("Will be retried")
    expect(screen.getByText("EFY-3003").closest("tr")).toHaveTextContent("Could not deliver - dispose of the goods")
  })

  it("scans a bag in and says the order is complete", async () => {
    getReturns.mockResolvedValue(returns())
    scanReturns.mockResolvedValue({ reads: [{ clientReadId: "r1", outcome: "accepted", orderNumber: "EFY-3001", packageComplete: true }] })
    wrap(<ReturnsScreen />)
    await userEvent.type(await screen.findByLabelText("Scan a returned bag"), "7K3Q9M{Enter}")
    expect(await screen.findByText(/EFY-3001 · Back in · every bag of this order is back/)).toBeInTheDocument()
    expect(scanReturns).toHaveBeenCalledWith([expect.objectContaining({ raw: "7K3Q9M" })])
  })

  it("says a bag belongs to another warehouse", async () => {
    getReturns.mockResolvedValue(returns({ coming: [], recent: [] }))
    scanReturns.mockResolvedValue({ reads: [{ clientReadId: "r1", outcome: "belongs_elsewhere", orderNumber: null, packageComplete: false }] })
    wrap(<ReturnsScreen />)
    await userEvent.type(await screen.findByLabelText("Scan a returned bag"), "9ZZZ1A{Enter}")
    const line = await screen.findByText(/This bag belongs to another warehouse/)
    expect(within(line.closest("li")!).getByText("9ZZZ1A")).toBeInTheDocument()
  })
})
