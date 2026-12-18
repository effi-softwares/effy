import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@tanstack/react-router", async () => (await import("./router-mock")).routerMock)

const getBatch = vi.hoisted(() => vi.fn())
const getBuyList = vi.hoisted(() => vi.fn())
vi.mock("../repo", () => ({ getBatch, getBuyList }))
vi.mock("@/features/shop-identity/queries", () => ({
  meQuery: { queryKey: ["shop", "me"], queryFn: async () => ({ shop: { name: "Fitzroy", code: "FTZ" } }) },
}))

import { BuyListScreen } from "../BuyListScreen"
import { renderBuyList } from "../printBuyList"

import { batch, buyList } from "./fixtures"

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => vi.clearAllMocks())

describe("Buy list (134 B-06)", () => {
  it("groups the day's lines by storage, frozen first, with what to buy", async () => {
    getBatch.mockResolvedValue(batch())
    getBuyList.mockResolvedValue(buyList())
    wrap(<BuyListScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findByRole("heading", { name: "Frozen" })).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Frozen", "Chilled", "Ambient"])
    const peas = within(screen.getByRole("table", { name: "Buy list · Frozen" })).getByText("Frozen peas").closest("tr")!
    expect(peas).toHaveTextContent("6")
    expect(peas).toHaveTextContent("2")
    // A line whose shelf count was not known at payment.
    expect(within(screen.getByRole("table", { name: "Buy list · Chilled" })).getByText("Check the shelf")).toBeInTheDocument()
    expect(await screen.findByText(/^Fixed at /)).toBeInTheDocument()
  })

  it("asks the server for what to buy only, through the address", async () => {
    getBatch.mockResolvedValue(batch())
    getBuyList.mockResolvedValue(buyList())
    const onSearchChange = vi.fn()
    wrap(<BuyListScreen search={{ date: "2026-12-19" }} onSearchChange={onSearchChange} />)
    await screen.findByRole("heading", { name: "Frozen" })
    expect(getBuyList).toHaveBeenCalledWith("2026-12-19", false)
    await userEvent.click(screen.getByRole("switch"))
    expect(onSearchChange).toHaveBeenCalledWith({ date: "2026-12-19", toBuyOnly: true })
  })

  it("says so when the day has nothing", async () => {
    getBatch.mockResolvedValue(batch())
    getBuyList.mockResolvedValue(buyList({ rows: [] }))
    wrap(<BuyListScreen search={{}} onSearchChange={() => {}} />)
    expect(await screen.findByText("Nothing for this day")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled()
  })

  it("prints the warehouse, the day, whether it was final and when it was printed", () => {
    const html = renderBuyList(buyList(), { warehouse: "Fitzroy", day: "Today", stateLine: "Fixed at 11:00 am", printedAt: "18 Dec 2026, 9:00 am" })
    expect(html).toContain("Buy list · Fitzroy · Today")
    expect(html).toContain("Fixed at 11:00 am · Printed 18 Dec 2026, 9:00 am")
    expect(html.indexOf("FROZEN")).toBeLessThan(html.indexOf("CHILLED"))
    expect(html).toContain("Check the shelf")
  })
})
