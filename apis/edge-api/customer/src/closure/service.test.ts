import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../customer/repo", () => ({ findByCognitoSub: vi.fn() }))
vi.mock("./repo", async () => {
  const actual = await vi.importActual<typeof import("./repo")>("./repo")
  return {
    // The real constants, so the tests cannot agree with a stubbed window.
    GRACE_PERIOD_DAYS: actual.GRACE_PERIOD_DAYS,
    IN_TRANSIT_BLOCK_DAYS: actual.IN_TRANSIT_BLOCK_DAYS,
    findBlockingOrders: vi.fn(),
    findLiveRequest: vi.fn(),
    findPointsHeld: vi.fn(async () => ({ points: 0, valueCents: 0 })),
    findUnpaidOrders: vi.fn(async () => []),
    closeAccount: vi.fn(),
    restoreAccount: vi.fn(),
  }
})
vi.mock("@effy/edge-shared/payments", () => ({ abandonOrder: vi.fn(), stripeGateway: { paymentInFlight: vi.fn(async () => false) } }))
vi.mock("./emails", () => ({ sendAccountClosed: vi.fn(async () => undefined), sendAccountRestored: vi.fn(async () => undefined) }))
vi.mock("../password/cognito", () => ({
  sendEmailVerificationCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  globalSignOut: vi.fn(),
}))

import { abandonOrder, stripeGateway } from "@effy/edge-shared/payments"
import { ERASED_ITEMS, KEPT_ITEMS } from "@effy/shared-types"

import { findByCognitoSub } from "../customer/repo"
import * as cognito from "../password/cognito"
import { sendAccountClosed, sendAccountRestored } from "./emails"
import {
  ClosureAlreadyRequestedError,
  ClosureBlockedError,
  ClosureFinalError,
  ClosureNotRestorableError,
  NoLiveClosureRequestError,
  PaymentInProgressError,
  previewClosure,
  requestClosure,
  restoreClosure,
  sendClosureChallenge,
} from "./service"
import {
  closeAccount,
  findBlockingOrders,
  findLiveRequest,
  findPointsHeld,
  findUnpaidOrders,
  restoreAccount,
  GRACE_PERIOD_DAYS,
  IN_TRANSIT_BLOCK_DAYS,
  type BlockingOrderRow,
} from "./repo"

import type { CustomerRow } from "../customer/model"

const customer = (over: Partial<CustomerRow> = {}): CustomerRow =>
  ({
    id: "c-1",
    cognito_sub: "sub-1",
    email: "shopper@example.com",
    given_name: "Janith",
    family_name: "Madarasinghe",
    phone: null,
    status: "active",
    closure_state: "open",
    has_password: false,
    password_updated_at: null,
    created_at: new Date("2026-07-14T00:00:00Z"),
    updated_at: new Date("2026-07-14T00:00:00Z"),
    ...over,
  }) as CustomerRow

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000)

const blockingOrder = (over: Partial<BlockingOrderRow> = {}): BlockingOrderRow => ({
  id: "o-1",
  order_number: "EFY-HVX2AE",
  status: "paid",
  created_at: daysAgo(1),
  clears_at: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
  ...over,
})

const CLOSED = {
  customer: customer({ closure_state: "closing" }),
  requestedAt: new Date("2026-08-03T00:00:00Z"),
  eraseAfter: new Date("2026-09-02T00:00:00Z"),
}
const live = (over: Record<string, unknown> = {}) =>
  ({
    id: "r-1",
    customer_id: "c-1",
    requested_at: new Date("2026-11-29T02:00:00Z"),
    erase_after: new Date("2026-12-29T02:00:00Z"),
    verification_method: "email_code",
    cancelled_at: null,
    cancelled_reason: null,
    ...over,
  }) as never

beforeEach(() => {
  // `clearAllMocks` keeps implementations, so the defaults are re-stated for each test.
  vi.clearAllMocks()
  vi.mocked(findLiveRequest).mockResolvedValue(null)
  vi.mocked(findBlockingOrders).mockResolvedValue([])
  vi.mocked(findUnpaidOrders).mockResolvedValue([])
  vi.mocked(cognito.verifyEmailCode).mockResolvedValue(undefined)
  vi.mocked(cognito.globalSignOut).mockResolvedValue(undefined)
  vi.mocked(cognito.sendEmailVerificationCode).mockResolvedValue("s•••@example.com")
  vi.mocked(stripeGateway.paymentInFlight).mockResolvedValue(false)
  vi.mocked(closeAccount).mockResolvedValue(CLOSED)
})

describe("the two windows are NOT the same number", () => {
  /** The grace period (30d) and the order block (7d) answer different questions and must not be equal. */
  it("keeps the order block SHORTER than the grace period", () => {
    expect(IN_TRANSIT_BLOCK_DAYS).toBeLessThan(GRACE_PERIOD_DAYS)
    expect(IN_TRANSIT_BLOCK_DAYS).toBe(7)
    expect(GRACE_PERIOD_DAYS).toBe(30)
  })
})

describe("previewClosure", () => {
  it("reports no blockers for a customer with nothing in flight", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())

    const preview = await previewClosure("sub-1")

    expect(preview.blockers).toEqual([])
    expect(preview.activeRequest).toBeNull()
    expect(preview.retained.length).toBeGreaterThan(0)
  })

  // Told before they confirm. Absent, not "0", when nothing is at stake or the read failed.
  it("says how many points would be lost, and stays silent when there are none or the read fails", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    expect(await previewClosure("sub-1")).not.toHaveProperty("pointsHeld")

    vi.mocked(findPointsHeld).mockResolvedValueOnce({ points: 1250, valueCents: 1250 })
    expect(await previewClosure("sub-1")).toMatchObject({ pointsHeld: 1250, pointsValueAmount: "12.50" })

    vi.mocked(findPointsHeld).mockRejectedValueOnce(new Error("down"))
    const failed = await previewClosure("sub-1")
    expect(failed).not.toHaveProperty("pointsHeld")
    expect(failed.blockers).toEqual([])
  })

  /** Never null: a block must state its end. */
  it("gives every blocker the latest day it can block and a route to act on", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    // 10pm in Melbourne on the 5th is still the 5th there, and already the 5th in UTC: a day on Effy's clock.
    vi.mocked(findBlockingOrders).mockResolvedValue([blockingOrder({ clears_at: new Date("2026-12-04T15:00:00Z") })])

    const preview = await previewClosure("sub-1")

    const b = preview.blockers[0]!
    expect(b.clearsOn).toBe("2026-12-05")
    expect(b.reference).toBe("EFY-HVX2AE")
    expect(b.href).toContain("o-1")
    expect(b.target).toEqual({ kind: "order", id: "o-1" })
  })

  it("names only a paid order on its way: an unpaid checkout never blocks (113)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findBlockingOrders).mockResolvedValue([blockingOrder({ id: "o-paid", status: "paid" })])

    const preview = await previewClosure("sub-1")

    expect(preview.blockers.map((b) => b.kind)).toEqual(["order_in_transit"])
    expect(preview.blockers[0]).not.toHaveProperty("resolvableByShopper")
  })

  it("sends the one statement of what is erased and kept (122 FR-016)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    const p = await previewClosure("sub-1")
    expect(p.erased).toEqual(ERASED_ITEMS)
    expect(p.retained).toEqual(KEPT_ITEMS)
    expect(p.retained.find((r) => r.key === "misuse")?.reason).toMatch(/barred/)
  })

  it("dates are days on Effy's clock, not UTC's (122 R14)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    // 1:30am on 30 November in Melbourne, still the 29th in UTC.
    const p = await previewClosure("sub-1", new Date("2026-11-29T14:30:00Z"))
    expect([p.closesOn, p.eraseOn, p.givenName]).toEqual(["2026-11-30", "2026-12-30", "Janith"])
  })

  /** No balance or refund is modelled, so neither may be named as a blocker. */
  it("never emits a blocker the platform does not actually model", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findBlockingOrders).mockResolvedValue([blockingOrder()])

    const preview = await previewClosure("sub-1")
    const kinds = preview.blockers.map((b) => b.kind)

    expect(kinds).not.toContain("outstanding_balance")
    expect(kinds).not.toContain("pending_refund")
    kinds.forEach((k) => expect(["order_awaiting_payment", "order_in_transit"]).toContain(k))
  })

  describe("a live request (what a refused sign-in reads)", () => {
    const at = async (now: string, over: Partial<CustomerRow> = {}) => {
      vi.mocked(findByCognitoSub).mockResolvedValue(customer({ closure_state: "closing", ...over }))
      vi.mocked(findLiveRequest).mockResolvedValue(live())
      return (await previewClosure("sub-1", new Date(now))).activeRequest
    }

    it("counts calendar days and offers restore", async () => {
      expect(await at("2026-12-06T01:00:00Z")).toEqual({
        closedOn: "2026-11-29", eraseOn: "2026-12-29", daysLeft: 23, past: false, canRestore: true,
      })
    })

    it("the last day is 0 days left and still restorable", async () => {
      expect(await at("2026-12-29T01:59:00Z")).toMatchObject({ daysLeft: 0, past: false, canRestore: true })
    })

    it("past the moment it is final", async () => {
      expect(await at("2026-12-29T02:00:00Z")).toMatchObject({ daysLeft: 0, past: true, canRestore: false })
    })

    it("a barred account sees its date and can't restore", async () => {
      expect(await at("2026-12-06T01:00:00Z", { status: "barred" })).toMatchObject({ eraseOn: "2026-12-29", canRestore: false })
    })
  })
})

describe("requestClosure", () => {
  it("verifies the code BEFORE writing anything, then revokes every session", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())

    const result = await requestClosure("sub-1", "access-token", "123456")

    expect(cognito.verifyEmailCode).toHaveBeenCalledWith("access-token", "123456")
    expect(closeAccount).toHaveBeenCalled()
    expect(cognito.globalSignOut).toHaveBeenCalledWith("access-token")
    expect(result).toEqual({ closedOn: "2026-08-03", eraseOn: "2026-09-02", maskedDestination: "s•••@example.com" })

    // A session that cannot produce a valid code must never reach the write.
    const verifyOrder = vi.mocked(cognito.verifyEmailCode).mock.invocationCallOrder[0]!
    const writeOrder = vi.mocked(closeAccount).mock.invocationCallOrder[0]!
    expect(verifyOrder).toBeLessThan(writeOrder)
  })

  it("does not write when the code is rejected", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(cognito.verifyEmailCode).mockRejectedValue(
      Object.assign(new Error("bad code"), { name: "CodeMismatchException" }),
    )

    await expect(requestClosure("sub-1", "access-token", "000000")).rejects.toThrow()
    expect(closeAccount).not.toHaveBeenCalled()
  })

  /** Re-evaluated at confirmation: an order can be placed after the preview. */
  it("re-checks blockers at confirmation time", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findBlockingOrders).mockResolvedValue([blockingOrder()])

    await expect(requestClosure("sub-1", "access-token", "123456")).rejects.toBeInstanceOf(
      ClosureBlockedError,
    )
    expect(cognito.verifyEmailCode).not.toHaveBeenCalled()
    expect(closeAccount).not.toHaveBeenCalled()
  })

  it("refuses a second closure while one is already live", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer({ closure_state: "closing" }))

    await expect(requestClosure("sub-1", "access-token", "123456")).rejects.toBeInstanceOf(
      ClosureAlreadyRequestedError,
    )
  })

  it("closes unpaid checkouts after the code and before the account (113 FR-007)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findUnpaidOrders).mockResolvedValue([{ id: "o-unpaid", order_number: "EFY-UNPAID", intent: "pi_1" }])
    vi.mocked(abandonOrder).mockResolvedValue({ result: "abandoned" })

    await requestClosure("sub-1", "access-token", "123456")

    expect(abandonOrder).toHaveBeenCalledWith({ gateway: stripeGateway }, "o-unpaid")
    const verify = vi.mocked(cognito.verifyEmailCode).mock.invocationCallOrder[0]!
    const abandon = vi.mocked(abandonOrder).mock.invocationCallOrder[0]!
    const write = vi.mocked(closeAccount).mock.invocationCallOrder[0]!
    expect(verify).toBeLessThan(abandon)
    expect(abandon).toBeLessThan(write)
  })

  it("refuses with the order number when a payment is going through, and closes nothing", async () => {
    for (const result of ["in_progress", "unreachable", "paid"] as const) {
      vi.mocked(closeAccount).mockClear()
      vi.mocked(findByCognitoSub).mockResolvedValue(customer())
      vi.mocked(findUnpaidOrders).mockResolvedValue([{ id: "o-unpaid", order_number: "EFY-UNPAID", intent: "pi_1" }])
      vi.mocked(abandonOrder).mockResolvedValue({ result })

      const err = await requestClosure("sub-1", "access-token", "123456").catch((e: unknown) => e)
      expect(err).toBeInstanceOf(PaymentInProgressError)
      expect((err as PaymentInProgressError).orderNumber).toBe("EFY-UNPAID")
      expect(closeAccount).not.toHaveBeenCalled()
    }
  })

  it("a payment already moving refuses BEFORE the code is spent (122 FR-008)", async () => {
    for (const answer of [async () => true, async () => Promise.reject(new Error("stripe down"))]) {
      vi.mocked(cognito.verifyEmailCode).mockClear()
      vi.mocked(findByCognitoSub).mockResolvedValue(customer())
      vi.mocked(findUnpaidOrders).mockResolvedValue([{ id: "o-unpaid", order_number: "EFY-UNPAID", intent: "pi_1" }])
      vi.mocked(stripeGateway.paymentInFlight).mockImplementation(answer)

      await expect(requestClosure("sub-1", "access-token", "123456")).rejects.toBeInstanceOf(PaymentInProgressError)
      expect(cognito.verifyEmailCode).not.toHaveBeenCalled()
      expect(abandonOrder).not.toHaveBeenCalled()
    }
  })

  it("never asks the provider about a checkout that never reached it", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findUnpaidOrders).mockResolvedValue([{ id: "o", order_number: "EFY-1", intent: null }])
    vi.mocked(abandonOrder).mockResolvedValue({ result: "abandoned" })
    await requestClosure("sub-1", "access-token", "123456")
    expect(stripeGateway.paymentInFlight).not.toHaveBeenCalled()
  })

  it("a closed account is reported closed even when signing out everywhere fails (122 FR-009)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(cognito.globalSignOut).mockRejectedValue(new Error("throttled"))
    await expect(requestClosure("sub-1", "access-token", "123456")).resolves.toMatchObject({ eraseOn: "2026-09-02" })
  })

  it("emails the customer once, after the account is closed (122 FR-014)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    await requestClosure("sub-1", "access-token", "123456")
    expect(sendAccountClosed).toHaveBeenCalledExactlyOnceWith("shopper@example.com", "2026-08-03", "2026-09-02")
    expect(vi.mocked(closeAccount).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(sendAccountClosed).mock.invocationCallOrder[0]!)
  })

  /** A barred customer may still delete their account: barring is not a hold on their data. */
  it("lets a BARRED customer close their account", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer({ status: "barred" }))

    await expect(requestClosure("sub-1", "access-token", "123456")).resolves.toMatchObject({
      eraseOn: "2026-09-02",
    })
  })
})

describe("sendClosureChallenge", () => {
  it("will not put a code in an inbox for a request that cannot succeed", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(findBlockingOrders).mockResolvedValue([blockingOrder()])

    await expect(sendClosureChallenge("sub-1", "access-token")).rejects.toBeInstanceOf(
      ClosureBlockedError,
    )
    expect(cognito.sendEmailVerificationCode).not.toHaveBeenCalled()
  })

  it("asks for the deletion email, not the verify-your-address one (122 FR-013)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    await sendClosureChallenge("sub-1", "access-token")
    expect(cognito.sendEmailVerificationCode).toHaveBeenCalledWith("access-token", "account-deletion")
  })

  it("falls back to a masked address when Cognito reports no destination", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(cognito.sendEmailVerificationCode).mockResolvedValue(undefined)

    const result = await sendClosureChallenge("sub-1", "access-token")

    expect(result.maskedDestination).toBe("s•••@example.com")
    expect(result.maskedDestination).not.toContain("shopper@")
  })
})

describe("restoreClosure", () => {
  it("cancels a live request and reopens the account", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer({ closure_state: "closing" }))
    vi.mocked(restoreAccount).mockResolvedValue(customer({ closure_state: "open" }))

    await expect(restoreClosure("sub-1")).resolves.toHaveProperty("restoredAt")
    expect(sendAccountRestored).toHaveBeenCalledOnce()
  })

  it("refuses once the date the customer was told has passed (113 FR-009)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer({ closure_state: "closing" }))
    vi.mocked(restoreAccount).mockResolvedValue(null)
    vi.mocked(findLiveRequest).mockResolvedValue({
      id: "r-1", customer_id: "c-1", requested_at: new Date("2026-01-01T00:00:00Z"),
      erase_after: new Date(Date.now() - 60_000), verification_method: "email_code",
      cancelled_at: null, cancelled_reason: null,
    } as never)

    await expect(restoreClosure("sub-1")).rejects.toBeInstanceOf(ClosureFinalError)
  })

  it("a barred account can't be restored, and no email says it was (122 FR-012)", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer({ closure_state: "closing", status: "barred" }))
    vi.mocked(restoreAccount).mockResolvedValue(null)
    vi.mocked(findLiveRequest).mockResolvedValue(live({ erase_after: new Date(Date.now() + 86_400_000) }))
    await expect(restoreClosure("sub-1")).rejects.toBeInstanceOf(ClosureNotRestorableError)
    expect(sendAccountRestored).not.toHaveBeenCalled()
  })

  it("answers distinctly when there was nothing to restore", async () => {
    vi.mocked(findByCognitoSub).mockResolvedValue(customer())
    vi.mocked(restoreAccount).mockResolvedValue(null)

    await expect(restoreClosure("sub-1")).rejects.toBeInstanceOf(NoLiveClosureRequestError)
  })
})
