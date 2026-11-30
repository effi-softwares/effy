import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock("@/lib/api", () => ({ api }))

const { ShopOpening } = await import("../ShopOpening")

const OPEN = { sellingNow: true, status: "active", pause: null, closedDays: [] }

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ShopOpening />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

/** Pilot fix 29. */
describe("ShopOpening", () => {
  it("says the shop is open, and pauses it until reopened, keeping its closed days", async () => {
    api.get.mockResolvedValue({ ...OPEN, closedDays: [{ day: "2099-12-25", note: "Christmas", by: "shop" }] })
    api.put.mockResolvedValue({ ...OPEN, sellingNow: false, pause: { since: "x", until: null, by: "shop", note: null } })
    show()
    expect(await screen.findByText("Open - your products are on sale.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /Pause sales/ }))
    await userEvent.click(screen.getByRole("button", { name: "Until I reopen" }))
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/shop/v1/opening", { pause: { until: null, note: null }, closedDays: [{ day: "2099-12-25", note: "Christmas" }] }),
    )
  })

  it("a paused shop says so and reopens in one tap; a pause Effy set says who", async () => {
    api.get.mockResolvedValue({ ...OPEN, sellingNow: false, pause: { since: "x", until: null, by: "effy", note: "Hygiene check" } })
    api.put.mockResolvedValue(OPEN)
    show()
    expect(await screen.findByText("Paused - your products are hidden and no driver is sent.")).toBeInTheDocument()
    expect(screen.getByText(/Hygiene check · Effy set this/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /Reopen/ }))
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/shop/v1/opening", { pause: null, closedDays: [] }))
  })
})
