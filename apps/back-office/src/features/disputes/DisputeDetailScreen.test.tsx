import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DisputeDetail } from "@effy/shared-types"

const repo = vi.hoisted(() => ({ getDispute: vi.fn(), fetchDisputePage: vi.fn(), settleHeldRefund: vi.fn() }))
const orders = vi.hoisted(() => ({ orderDetailQuery: vi.fn(), ordersKeys: { detail: (id: string) => ["orders", "detail", id] } }))
vi.mock("./repo", () => repo)
vi.mock("@/features/orders/queries", () => orders)
vi.mock("@effy/web-kit/tour", () => ({ useTourPage: () => undefined, tourStatus: () => "ready" }))
vi.mock("@effy/web-kit/activity-log", () => ({ ActivityButton: () => null, ActivityLogDrawer: () => null }))
vi.mock("@effy/web-kit/console", () => ({ ErrorState: () => <p>error</p>, useHeaderDetail: () => undefined }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))
vi.mock("@effy/web-kit/patterns", async (orig) => ({
  ...(await orig<object>()),
  PageHeader: ({ title, meta, actions }: { title: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {meta}
      {actions}
    </header>
  ),
}))

const { DisputeDetailScreen } = await import("./DisputeDetailScreen")

const dispute = (over: Partial<DisputeDetail> = {}): DisputeDetail => ({
  id: "d1", orderId: "o1", orderNumber: "EFY-HVX2AE", customerName: "Priya Shah", amount: "84.60", currency: "AUD",
  reason: "product_not_received", status: "needs_response", dueBy: new Date(Date.now() + 2.5 * 86_400_000).toISOString(),
  evidenceSubmitted: false, openedAt: new Date().toISOString(), endedAt: null,
  providerUrl: "https://dashboard.stripe.com/test/disputes/dp_1", history: [], movements: [], heldRefunds: [],
  customer: { paidOrders: 12, disputes: 1 }, ...over,
})

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <DisputeDetailScreen disputeId="d1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  orders.orderDetailQuery.mockImplementation((id: string) => ({
    queryKey: ["orders", "detail", id],
    queryFn: async () => ({
      id, orderNumber: "EFY-HVX2AE", placedAt: null, currency: "AUD", grandTotalAmount: "84.60",
      items: [{ quantity: 2, productName: "Milk", variantLabel: "2 L" }],
      deliveryAddress: { line1: "5 Example St", city: "Doncaster", postcode: "3108" },
      packages: [{ arrival: { arrivedAt: new Date().toISOString(), proof: { method: "photo", imageUrl: "https://x/p.jpg", capturedAt: new Date().toISOString() } } }],
    }),
  }))
})

/** 130 US2. */
describe("a dispute's page", () => {
  it("says what the bank disputed, the time left, opens Stripe, and shows the order's facts", async () => {
    repo.getDispute.mockResolvedValue(dispute())
    show()
    expect(await screen.findByText("$84.60 disputed")).toBeInTheDocument()
    expect(screen.getAllByText("Needs an answer").length).toBeGreaterThan(0)
    expect(screen.getByText(/2 days left/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Open in Stripe/ })).toHaveAttribute("href", "https://dashboard.stripe.com/test/disputes/dp_1")
    expect(await screen.findByText("2 × Milk (2 L)")).toBeInTheDocument()
    expect(screen.getByText("5 Example St, Doncaster, 3108")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Photo/ })).toHaveAttribute("href", "https://x/p.jpg")
  })

  it("after a loss, offers to send or call off each held refund", async () => {
    repo.getDispute.mockResolvedValue(dispute({
      status: "lost", endedAt: new Date().toISOString(), dueBy: null,
      heldRefunds: [{ refundId: "r1", amount: "5.00", createdAt: new Date().toISOString(), reason: "item_not_supplied" }],
    }))
    show()
    expect(await screen.findByText("The bank returned the money to the customer")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Call off" })).toBeInTheDocument()
  })
})
