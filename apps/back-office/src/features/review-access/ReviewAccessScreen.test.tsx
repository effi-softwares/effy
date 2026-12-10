import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { REVIEW_ACCOUNTS, type ReviewAccessView, type ReviewAccountRow } from "@effy/shared-types"

const repo = vi.hoisted(() => ({
  getReviewAccess: vi.fn(),
  setReviewAccess: vi.fn(),
  markAccount: vi.fn(),
  unmarkAccount: vi.fn(),
  newDriverCode: vi.fn(),
  newPhoneSetupCode: vi.fn(),
  resetAccount: vi.fn(),
  getSignIns: vi.fn(),
  getReviewOrders: vi.fn(),
}))
vi.mock("./repo", () => repo)

const { ReviewAccessScreen } = await import("./ReviewAccessScreen")

function rows(marked: boolean): ReviewAccountRow[] {
  return REVIEW_ACCOUNTS.map((a) => ({
    slot: a.slot,
    address: a.address,
    audience: a.audience,
    store: a.store,
    account: { id: `id-${a.slot}`, name: `Review ${a.slot}` },
    marked,
    ready: marked,
    checks:
      a.audience === "customer"
        ? { exists: true, marked, notClosing: true, savedAddress: true, pointsAtTarget: true }
        : { exists: true, marked, codeSet: marked, codeSetAt: null, demoWorkOpen: marked },
  }))
}

const PAGE = (over: Partial<ReviewAccessView> = {}): ReviewAccessView => ({
  on: false,
  endsAt: null,
  endsSoon: false,
  turnedOnBy: null,
  lastUpkeepAt: null,
  mayEdit: true,
  accounts: rows(false),
  phoneCode: { set: false, setAt: null, phones: 0 },
  ...over,
})

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={qc}>
          <ReviewAccessScreen />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  return render(<RouterProvider router={router} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  repo.getReviewAccess.mockResolvedValue(PAGE())
  repo.getSignIns.mockResolvedValue({ items: [], capped: false })
  repo.getReviewOrders.mockResolvedValue({ items: [], capped: false })
})

describe("Settings › Review access (129)", () => {
  it("off: says reviewers can't sign in, and lists the four accounts with what is missing", async () => {
    show()
    await screen.findByText("Off. Store reviewers can't sign in to the driver app.")
    const table = screen.getByRole("table", { name: "Review accounts" })
    for (const a of REVIEW_ACCOUNTS) expect(within(table).getByText(new RegExp(a.address.replace("+", "\\+")))).toBeTruthy()
    expect(within(table).getAllByText("Not marked")).toHaveLength(4)
    expect(within(table).getAllByRole("button", { name: "Mark" })).toHaveLength(4)
    expect(await screen.findByText("No sign-ins with a review code yet.")).toBeTruthy()
  })

  it("on and ending soon: says until when, and warns", async () => {
    repo.getReviewAccess.mockResolvedValue(
      PAGE({ on: true, endsAt: new Date(Date.now() + 86_400_000).toISOString(), endsSoon: true, accounts: rows(true) }),
    )
    show()
    await screen.findByText(/^On until /)
    expect(screen.getByText(/Review access ends (today|tomorrow|in \d+ days)\. Extend it/)).toBeTruthy()
    // The column head and the four rows.
    expect(screen.getAllByText("Ready")).toHaveLength(5)
    expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy()
  })

  it("a manager sees it all and can change nothing", async () => {
    repo.getReviewAccess.mockResolvedValue(PAGE({ mayEdit: false }))
    show()
    await screen.findByText("Only an administrator can change review access.")
    expect(screen.queryByRole("button", { name: "Turn on…" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Mark" })).toBeNull()
  })

  it("shows a driver's new code once, with the store's form named", async () => {
    repo.getReviewAccess.mockResolvedValue(PAGE({ accounts: rows(true).map((r) => ({ ...r, checks: { ...r.checks, codeSet: false } })) }))
    repo.newDriverCode.mockResolvedValue({ code: "482913", setAt: new Date().toISOString() })
    show()
    const user = userEvent.setup()
    // Wait for the page to settle (the lists below load after it), then find the button.
    await screen.findByText("No sign-ins with a review code yet.")
    await user.click(screen.getAllByRole("button", { name: "Set code…" })[0]!)
    await user.click(await screen.findByRole("button", { name: "Make code" }))
    expect(await screen.findByText("482913")).toBeTruthy()
    expect(screen.getByText(/only time the code is shown\. Paste it into App Store Connect now/)).toBeTruthy()
    expect(repo.newDriverCode).toHaveBeenCalledWith("apple-driver")
  })

  it("129 A: makes a review phone setup code and shows it once; says how many review phones there are", async () => {
    repo.getReviewAccess.mockResolvedValue(PAGE({ on: true, endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), phoneCode: { set: true, setAt: new Date().toISOString(), phones: 2 } }))
    repo.newPhoneSetupCode.mockResolvedValue({ code: "K7P4QX2MN", setAt: new Date().toISOString() })
    show()
    const user = userEvent.setup()
    await screen.findByText("No sign-ins with a review code yet.")
    expect(screen.getByText("2 of 10 set up now.")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Replace setup code…" }))
    expect(screen.getByText(/current setup code stops working at once/)).toBeTruthy()
    await user.click(await screen.findByRole("button", { name: "Replace code" }))
    expect(await screen.findByText("K7P4QX2MN")).toBeTruthy()
    expect(screen.getByText(/Paste it into the review notes of both stores now/)).toBeTruthy()
    expect(repo.newPhoneSetupCode).toHaveBeenCalledTimes(1)
  })

  it("turns on with an end date", async () => {
    repo.setReviewAccess.mockResolvedValue(PAGE({ on: true, endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }))
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Turn on…" }))
    const field = screen.getByLabelText("Ends on") as HTMLInputElement
    await user.type(field, field.min)
    await user.click(screen.getByRole("button", { name: "Turn on" }))
    expect(repo.setReviewAccess).toHaveBeenCalledWith({ on: true, endsOn: field.min })
  })
})
