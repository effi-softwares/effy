import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sendEmail = vi.fn()
const emitMetric = vi.fn()
vi.mock("@effy/email-kit/send", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }))
vi.mock("@effy/edge-shared", () => ({
  emitMetric: (...a: unknown[]) => emitMetric(...a),
  HOUSEKEEPING_METRIC_NAMESPACE: "Effy/Housekeeping",
  logger: { error: vi.fn(), info: vi.fn() },
}))

import { sendAccountClosed, sendAccountErased, sendAccountRestored } from "./emails"

beforeEach(() => {
  vi.clearAllMocks()
  sendEmail.mockResolvedValue({ outcome: "sent" })
  vi.stubEnv("WEB_SITE_URL", "https://shop.example")
})
afterEach(() => vi.unstubAllEnvs())

describe("122: the emails about an account", () => {
  it("closed: dates in words, the year only when it changes, and the way back", async () => {
    await sendAccountClosed("a@example.com", "2026-12-06", "2027-01-05")
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(
      "account-closed",
      { closedOn: "6 December", eraseOn: "5 January 2027", restoreUrl: "https://shop.example/account/restore" },
      { to: "a@example.com", audience: "customer" },
      expect.anything(),
    )
  })

  it("a failed send is metered and never thrown", async () => {
    sendEmail.mockResolvedValueOnce({ outcome: "failed" })
    await sendAccountRestored("a@example.com", "2026-12-06")
    sendEmail.mockRejectedValueOnce(new Error("ses"))
    await sendAccountErased("a@example.com", "2026-12-29")
    expect(emitMetric.mock.calls.map((c) => c[1])).toEqual(["ClosureEmailFailed", "ClosureEmailFailed"])
  })

  it("an unset site address loses the email, not the closure", async () => {
    vi.stubEnv("WEB_SITE_URL", "")
    await sendAccountClosed("a@example.com", "2026-11-29", "2026-12-29")
    expect(sendEmail).not.toHaveBeenCalled()
    expect(emitMetric).toHaveBeenCalledOnce()
  })
})
