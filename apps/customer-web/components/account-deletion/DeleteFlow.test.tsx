import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ERASED_ITEMS, KEPT_ITEMS, type ClosurePreviewDTO } from "@effy/shared-types"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
const requestClosureCode = vi.fn()
const closeAccount = vi.fn()
vi.mock("./actions", () => ({
  requestClosureCode: () => requestClosureCode(),
  closeAccount: (code: string) => closeAccount(code),
}))
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))
const cooldown = vi.hoisted(() => ({ left: 0 }))
vi.mock("@/lib/otp-cooldown", () => ({ secondsUntilResend: () => cooldown.left, markCodeSent: vi.fn() }))

import { DeleteFlow } from "./DeleteFlow"

const preview = (over: Partial<ClosurePreviewDTO> = {}): ClosurePreviewDTO => ({
  blockers: [],
  erased: ERASED_ITEMS.map((i) => ({ ...i })),
  retained: KEPT_ITEMS.map((i) => ({ ...i })),
  closesOn: "2026-11-29",
  eraseOn: "2026-12-29",
  activeRequest: null,
  givenName: "Janith",
  pointsHeld: 1250,
  pointsValueAmount: "12.50",
  ...over,
})
const blocker = (reference: string, clearsOn: string) => ({
  kind: "order_in_transit" as const, reference, href: `/orders/${reference}`, target: { kind: "order" as const, id: reference }, clearsOn,
})
const open = async () => {
  requestClosureCode.mockResolvedValue({ ok: true, maskedDestination: "j•••@example.com" })
  render(<DeleteFlow preview={preview()} keepHref="/account/privacy" />)
  await userEvent.click(screen.getByTestId("closure-continue"))
  return screen.findByTestId("closure-code-dialog")
}
const type = (digits: string) => userEvent.type(screen.getByLabelText("Code from your email"), digits)

beforeEach(() => {
  vi.clearAllMocks()
  cooldown.left = 0
})
afterEach(cleanup)

describe("122: deleting an account on the website", () => {
  it("says the dates, the points, what is erased and what is kept, before anything is sent", () => {
    render(<DeleteFlow preview={preview()} keepHref="/account/privacy" />)
    expect(screen.getByText("Until 29 December")).toBeInTheDocument()
    expect(screen.getByText("You'll lose 1,250 points ($12.50)")).toBeInTheDocument()
    for (const i of ERASED_ITEMS) expect(screen.getByText(i.label)).toBeInTheDocument()
    for (const i of KEPT_ITEMS) expect(screen.getByText(i.reason)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Keep my account" })).toHaveAttribute("href", "/account/privacy")
    expect(requestClosureCode).not.toHaveBeenCalled()
  })

  it("is silent about points when there are none", () => {
    render(<DeleteFlow preview={preview({ pointsHeld: undefined })} keepHref="/x" />)
    expect(screen.queryByText(/You'll lose/)).toBeNull()
  })

  it("needs all six digits, and sends them once", async () => {
    await open()
    expect(screen.getByTestId("closure-confirm")).toBeDisabled()
    // Settled at the end: React entangles async transitions, so one left hanging would hold up every later test.
    let settle = (_: unknown) => {}
    closeAccount.mockReturnValueOnce(new Promise((r) => (settle = r)))
    await type("731058")
    await userEvent.click(screen.getByTestId("closure-confirm"))
    expect(closeAccount).toHaveBeenCalledExactlyOnceWith("731058")
    expect(screen.getByTestId("closure-confirm")).toBeDisabled()
    expect(screen.getByTestId("closure-cancel")).toBeDisabled()
    settle({ ok: false, error: "x" })
    await screen.findByText("x")
  })

  it("a wrong code, or a payment going through, keeps the person here", async () => {
    await open()
    closeAccount.mockResolvedValueOnce({ ok: false, error: "A payment for order EFY-1 is going through. Try again in a few minutes." })
    await type("731058")
    await userEvent.click(screen.getByTestId("closure-confirm"))
    expect(await screen.findByText(/A payment for order EFY-1/)).toBeInTheDocument()
    expect(screen.getByTestId("closure-code-dialog")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId("closure-confirm")).toBeEnabled())
  })

  it("offers another code only once the wait is over", async () => {
    cooldown.left = 24
    await open()
    expect(screen.getByTestId("closure-resend-countdown")).toHaveTextContent("Resend in 24s")
    expect(screen.queryByTestId("closure-resend")).toBeNull()
  })

  it("sends another code", async () => {
    await open()
    await userEvent.click(screen.getByTestId("closure-resend"))
    expect(requestClosureCode).toHaveBeenCalledTimes(2)
    expect(await screen.findByText(/New code sent/)).toBeInTheDocument()
  })

  it("reads the page again when an order became blocking meanwhile", async () => {
    requestClosureCode.mockResolvedValue({ ok: false, error: "x", stale: true })
    render(<DeleteFlow preview={preview()} keepHref="/x" />)
    await userEvent.click(screen.getByTestId("closure-continue"))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it("blocked: names every order, one latest date, and links only for someone who can open them", () => {
    const blocked = preview({ blockers: [blocker("EFY-1", "2026-12-03"), blocker("EFY-2", "2026-12-05")] })
    const { rerender } = render(<DeleteFlow preview={blocked} keepHref="/x" />)
    expect(screen.getByText("5 December")).toBeInTheDocument()
    expect(screen.queryByText("3 December")).toBeNull()
    expect(screen.getByRole("link", { name: "Order EFY-1" })).toHaveAttribute("href", "/orders/EFY-1")
    expect(screen.queryByTestId("closure-continue")).toBeNull()

    rerender(<DeleteFlow preview={blocked} keepHref="/x" orderLinks={false} />)
    expect(screen.queryByRole("link", { name: /Order EFY/ })).toBeNull()
    expect(screen.getByText("Order EFY-2")).toBeInTheDocument()
  })
})
