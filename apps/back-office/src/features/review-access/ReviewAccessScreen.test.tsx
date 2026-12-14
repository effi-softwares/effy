import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  REVIEW_SET_KEYS,
  REVIEW_SETS,
  reviewPersonName,
  setAccounts,
  type ReviewAccessView,
  type ReviewAccountRow,
  type ReviewSet,
  type ReviewSetView,
} from "@effy/shared-types"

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

function rows(set: ReviewSet, marked: boolean): ReviewAccountRow[] {
  return setAccounts(set).map((a) => ({
    slot: a.slot,
    set,
    address: a.address,
    person: reviewPersonName(a),
    audience: a.audience,
    account: { id: `id-${a.slot}`, name: reviewPersonName(a) },
    marked,
    ready: marked,
    checks:
      a.audience === "customer"
        ? { exists: true, marked, notClosing: true, savedAddress: true, pointsAtTarget: true }
        : { exists: true, marked, codeSet: marked, demoWorkOpen: marked },
  }))
}

const SET = (set: ReviewSet, over: Partial<ReviewSetView> = {}): ReviewSetView => ({
  set,
  on: false,
  endsAt: null,
  endsSoon: false,
  turnedOnBy: null,
  driverCode: { set: false, setAt: null },
  phoneCode: { set: false, setAt: null, phones: 0 },
  shop: { name: REVIEW_SETS[set].shop.name },
  vans: REVIEW_SETS[set].vans.map((v) => v.plate),
  accounts: rows(set, false),
  ...over,
})

const PAGE = (over: Partial<ReviewAccessView> = {}, sets: Partial<Record<ReviewSet, Partial<ReviewSetView>>> = {}): ReviewAccessView => ({
  sets: REVIEW_SET_KEYS.map((s) => SET(s, sets[s])),
  demoPostcode: "3999",
  lastUpkeepAt: null,
  mayEdit: true,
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

describe("Settings › Review access (129, amendment B)", () => {
  it("two sets, each off, each listing its own three people with what is missing", async () => {
    show()
    expect(await screen.findAllByText("Off. This set's reviewers can't sign in to the driver app.")).toHaveLength(2)
    for (const set of REVIEW_SET_KEYS) {
      const table = screen.getByRole("table", { name: `${REVIEW_SETS[set].store} set accounts` })
      for (const a of setAccounts(set)) {
        expect(within(table).getByText(reviewPersonName(a))).toBeTruthy()
        expect(within(table).getByText(new RegExp(a.address))).toBeTruthy()
      }
      // Never the other set's people.
      for (const a of setAccounts(set === "apple" ? "google" : "apple")) expect(within(table).queryByText(reviewPersonName(a))).toBeNull()
      expect(within(table).getAllByText("Not marked")).toHaveLength(3)
      expect(within(table).getAllByRole("button", { name: "Mark" })).toHaveLength(3)
    }
    expect(screen.getByText(REVIEW_SETS.apple.shop.name)).toBeTruthy()
    expect(screen.getByText(REVIEW_SETS.google.shop.name)).toBeTruthy()
    expect(screen.getByText("3999")).toBeTruthy()
    expect(await screen.findByText("No sign-ins with a review code yet.")).toBeTruthy()
  })

  it("one set on and ending soon: says until when for that set only, and warns", async () => {
    repo.getReviewAccess.mockResolvedValue(
      PAGE({}, { google: { on: true, endsAt: new Date(Date.now() + 86_400_000).toISOString(), endsSoon: true, accounts: rows("google", true) } }),
    )
    show()
    await screen.findByText(/^On until /)
    expect(screen.getAllByText(/^On until /)).toHaveLength(1)
    expect(screen.getAllByText("Off. This set's reviewers can't sign in to the driver app.")).toHaveLength(1)
    expect(screen.getByText(/Review access ends (today|tomorrow|in \d+ days)\. Extend it/)).toBeTruthy()
    const google = screen.getByRole("table", { name: "Google Play set accounts" })
    // The column head and the three rows.
    expect(within(google).getAllByText("Ready")).toHaveLength(4)
    expect(screen.getAllByRole("button", { name: "Turn off" })).toHaveLength(1)
  })

  it("a manager sees it all and can change nothing", async () => {
    repo.getReviewAccess.mockResolvedValue(PAGE({ mayEdit: false }))
    show()
    await screen.findByText("Only an administrator can change review access.")
    expect(screen.queryByRole("button", { name: "Turn on…" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Mark" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Set driver code…" })).toBeNull()
  })

  it("shows a set's new driver code once, with that store's form named", async () => {
    repo.newDriverCode.mockResolvedValue({ code: "482913", setAt: new Date().toISOString() })
    show()
    const user = userEvent.setup()
    // Wait for the page to settle (the lists below load after it), then find the button.
    await screen.findByText("No sign-ins with a review code yet.")
    await user.click(screen.getAllByRole("button", { name: "Set driver code…" })[1]!)
    await user.click(await screen.findByRole("button", { name: "Make code" }))
    expect(await screen.findByText("482913")).toBeTruthy()
    expect(screen.getByText(/only time the code is shown\. Paste it into Play Console now\. Both of this set's drivers/)).toBeTruthy()
    expect(repo.newDriverCode).toHaveBeenCalledWith("google")
  })

  it("129 A: makes a set's phone setup code and shows it once; says how many of its phones there are", async () => {
    repo.getReviewAccess.mockResolvedValue(
      PAGE({}, { apple: { on: true, endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), phoneCode: { set: true, setAt: new Date().toISOString(), phones: 2 } } }),
    )
    repo.newPhoneSetupCode.mockResolvedValue({ code: "K7P4QX2MN", setAt: new Date().toISOString() })
    show()
    const user = userEvent.setup()
    await screen.findByText("No sign-ins with a review code yet.")
    expect(screen.getByText(/2 of 10 set up now\./)).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Replace phone setup code…" }))
    expect(screen.getByText(/current setup code stops working at once/)).toBeTruthy()
    await user.click(await screen.findByRole("button", { name: "Replace code" }))
    expect(await screen.findByText("K7P4QX2MN")).toBeTruthy()
    expect(screen.getByText(/Paste it into the App Store Connect review notes now\. A phone set up with it offers only this set's two drivers/)).toBeTruthy()
    expect(repo.newPhoneSetupCode).toHaveBeenCalledWith("apple")
  })

  it("turns one set on with an end date", async () => {
    repo.setReviewAccess.mockResolvedValue(PAGE({}, { apple: { on: true, endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString() } }))
    show()
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole("button", { name: "Turn on…" }))[0]!)
    expect(screen.getByText("Turn on the App Store set")).toBeTruthy()
    const field = screen.getByLabelText("Ends on") as HTMLInputElement
    await user.type(field, field.min)
    await user.click(screen.getByRole("button", { name: "Turn on" }))
    expect(repo.setReviewAccess).toHaveBeenCalledWith("apple", { on: true, endsOn: field.min })
  })
})
