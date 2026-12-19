import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { BackOfficeRole, ExceptionRowDTO } from "@effy/shared-types"

import { onePage, renderList } from "@/test/renderList"

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock("@/lib/api", () => ({ api }))
const roles = vi.hoisted(() => ({ current: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))
vi.mock("@/lib/telemetry", () => ({ track: vi.fn() }))

const { ExceptionsScreen } = await import("./ExceptionsScreen")

const row = (over: Partial<ExceptionRowDTO> = {}): ExceptionRowDTO => ({
  orderId: "o1",
  orderNumber: "EF-1001",
  deliveryDate: "2026-12-18",
  customerSuburb: "St Kilda",
  list: "not_delivered",
  reason: "no_driver",
  why: null,
  attempts: 0,
  attemptsLimit: 2,
  bags: null,
  nextDate: null,
  refund: null,
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  roles.current = ["manager"]
  api.get.mockImplementation((url: string) => {
    if (url.includes("list=retrying"))
      return Promise.resolve(onePage([row({ list: "retrying", reason: null, why: "failed_drop", attempts: 1, bags: "returning" })]))
    if (url.includes("list=could_not_deliver"))
      return Promise.resolve(onePage([row({ list: "could_not_deliver", reason: null, refund: { status: "submitted", amount: "42.50" } })]))
    return Promise.resolve(onePage([row()]))
  })
  api.post.mockResolvedValue({})
})

describe("Exceptions (135)", () => {
  it("lists orders that missed their day, with why, and offers both actions to a manager", async () => {
    renderList(ExceptionsScreen, "/exceptions")
    expect(await screen.findByRole("link", { name: "EF-1001" })).toHaveAttribute("href", "/orders/o1")
    expect(screen.getByText("No driver free")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Move to next delivery day" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cancel and refund" })).toBeInTheDocument()
  })

  it("says which attempt a retry is on and where its bags are", async () => {
    renderList(ExceptionsScreen, "/exceptions?list=retrying")
    expect(await screen.findByText("Failed drop · attempt 1 of 2")).toBeInTheDocument()
    expect(screen.getByText("Coming back")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Cancel and refund" })).not.toBeInTheDocument()
  })

  it("a could-not-deliver order shows its refund in words and has no actions", async () => {
    renderList(ExceptionsScreen, "/exceptions?list=could_not_deliver")
    expect(await screen.findByText("Refund $42.50 · On its way to the customer")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Move to next delivery day" })).not.toBeInTheDocument()
  })

  it("Cancel and refund asks first, then cancels through the order's one cancellation", async () => {
    renderList(ExceptionsScreen, "/exceptions")
    await userEvent.click(await screen.findByRole("button", { name: "Cancel and refund" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent("refunded in full, the delivery fee included")
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel and refund" }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/orders/v1/orders/o1/cancel", {}))
  })

  it("customer support reads the lists without actions", async () => {
    roles.current = ["csa"]
    renderList(ExceptionsScreen, "/exceptions")
    await screen.findByRole("link", { name: "EF-1001" })
    expect(screen.queryByRole("button", { name: "Move to next delivery day" })).not.toBeInTheDocument()
  })
})
