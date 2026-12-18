import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { FulfillmentStatus } from "./model"

const transitionFulfillment = vi.hoisted(() => vi.fn())
const cantSupply = vi.hoisted(() => vi.fn())
vi.mock("./repo", () => ({
  transitionFulfillment,
  cantSupply,
  listFulfillments: vi.fn(),
  getFulfillment: vi.fn(),
}))

import { CantSupplyDialog } from "./components/CantSupplyDialog"
import { StateActions, stateNote } from "./components/StateControl"

const target = (status: FulfillmentStatus) => ({ id: "f1", orderNumber: "EFY-10023", status })

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

describe("StateActions - the header's lifecycle control", () => {
  beforeEach(() => {
    transitionFulfillment.mockReset()
    transitionFulfillment.mockResolvedValue({ id: "f1", orderNumber: "EFY-10023", status: "picking", items: [] })
  })

  it("offers 'Start picking' from received and submits the transition", async () => {
    wrap(<StateActions detail={target("received")} />)
    await userEvent.click(screen.getByRole("button", { name: /start picking/i }))
    expect(transitionFulfillment).toHaveBeenCalledWith("f1", { to: "picking" })
  })

  it("offers 'Mark ready' from picking", async () => {
    wrap(<StateActions detail={target("picking")} />)
    await userEvent.click(screen.getByRole("button", { name: /^mark ready$/i }))
    expect(transitionFulfillment).toHaveBeenCalledWith("f1", { to: "ready_for_pickup" })
  })

  // `from` is state the operator acted on - it must never reach the wire.
  it("sends only the transition, never the source state", async () => {
    wrap(<StateActions detail={target("picking")} />)
    await userEvent.click(screen.getByRole("button", { name: /^mark ready$/i }))
    expect(transitionFulfillment.mock.calls[0]![1]).not.toHaveProperty("from")
  })

  it("offers no completing action once ready, only the permitted reversal", async () => {
    wrap(<StateActions detail={target("ready_for_pickup")} />)
    expect(screen.queryByRole("button", { name: /mark ready/i })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /reopen picking/i }))
    expect(transitionFulfillment).toHaveBeenCalledWith("f1", { to: "picking" })
  })

  it.each(["with_driver", "sent_by_courier", "delivered", "cant_supply", "withdrawn"] as const)("offers nothing once %s", (s) => {
    wrap(<StateActions detail={target(s)} />)
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})

describe("stateNote", () => {
  it("says a cancelled order was cancelled, not that the warehouse failed", () => {
    expect(stateNote("withdrawn")).toMatch(/this order was cancelled/i)
    expect(stateNote("withdrawn")).not.toMatch(/couldn't supply|failed to/i)
  })

  it("says the customer was refunded in full after can't supply", () => {
    expect(stateNote("cant_supply")).toMatch(/refunded in full/i)
  })
})

// Can't supply (134): the whole order is cancelled and refunded at once, by a manager or staff.
describe("CantSupplyDialog (134 B-08)", () => {
  beforeEach(() => {
    cantSupply.mockReset()
    cantSupply.mockResolvedValue({ orderCancelled: true, refund: { status: "pending", amount: "57.80" } })
  })

  it("names the consequence before it acts", () => {
    wrap(<CantSupplyDialog target={target("picking")} open onOpenChange={() => {}} />)
    expect(screen.getByText(/cancels the whole order and refunds the customer in full/i)).toBeInTheDocument()
    expect(screen.getByText(/can't be undone/i)).toBeInTheDocument()
    expect(cantSupply).not.toHaveBeenCalled()
  })

  it("sends the chosen reason from the fixed list", async () => {
    const onOpenChange = vi.fn()
    wrap(<CantSupplyDialog target={target("picking")} open onOpenChange={onOpenChange} />)
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: /why can't you supply/i })).getByRole("radio", { name: "Damaged or unfit" }),
    )
    await userEvent.click(screen.getByRole("button", { name: /^cancel and refund$/i }))
    await waitFor(() => expect(cantSupply).toHaveBeenCalledWith("f1", { reason: "damaged", note: null }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it("cannot be declared as Other without saying what happened", async () => {
    wrap(<CantSupplyDialog target={target("picking")} open onOpenChange={() => {}} />)
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: /why can't you supply/i })).getByRole("radio", { name: "Other" }),
    )
    const confirm = screen.getByRole("button", { name: /^cancel and refund$/i })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/what happened\?/i), "the chiller failed")
    expect(confirm).toBeEnabled()
    await userEvent.click(confirm)
    await waitFor(() => expect(cantSupply).toHaveBeenCalledWith("f1", { reason: "other", note: "the chiller failed" }))
  })

  it("says so when the order was already cancelled, and refunds nothing twice", async () => {
    cantSupply.mockRejectedValue({ kind: "conflict", status: 409, type: "https://effy/problems/already_cancelled" })
    wrap(<CantSupplyDialog target={target("picking")} open onOpenChange={() => {}} />)
    await userEvent.click(screen.getByRole("button", { name: /^cancel and refund$/i }))
    expect(await screen.findByText("This order was already cancelled.")).toBeInTheDocument()
  })
})
