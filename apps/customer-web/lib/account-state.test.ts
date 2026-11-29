import { beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.fn()
vi.mock("@/lib/api/edge", () => ({ edgeApi: () => ({ get }), perCustomer: {} }))

import { accountState, refusedPath } from "./account-state"

const forbidden = { kind: "forbidden", title: "Not permitted", status: 403 }
const session = { idToken: "t" }
const active = (over: object) => ({ activeRequest: { closedOn: "2026-11-29", eraseOn: "2026-12-29", daysLeft: 23, past: false, canRestore: true, ...over } })
const answer = (me: unknown, preview: unknown) =>
  get.mockImplementation(async (path: string) => {
    const v = path === "/customer/v1/me" ? me : preview
    if ((v as { kind?: string })?.kind === "forbidden" || (v as { kind?: string })?.kind === "unavailable") throw v
    return v
  })

beforeEach(() => {
  get.mockReset()
})

describe("122: why an account was refused", () => {
  it("open accounts ask nothing more", async () => {
    answer({ id: "c" }, {})
    expect((await accountState(session)).kind).toBe("open")
    expect(get).toHaveBeenCalledTimes(1)
  })

  it("closing, past its date, and barred are told apart", async () => {
    answer(forbidden, active({}))
    expect((await accountState(session)).kind).toBe("closing")
    answer(forbidden, active({ past: true, canRestore: false }))
    expect((await accountState(session)).kind).toBe("gone")
    answer(forbidden, { activeRequest: null })
    expect((await accountState(session)).kind).toBe("barred")
  })

  it("an outage is never one of them", async () => {
    answer({ kind: "unavailable", title: "x", status: 503 }, active({}))
    expect((await accountState(session)).kind).toBe("unknown")
    get.mockImplementation(async (path: string) => Promise.reject(path === "/customer/v1/me" ? forbidden : { kind: "unavailable", title: "x", status: 503 }))
    expect((await accountState(session)).kind).toBe("unknown")
  })

  it("each has its page", () => {
    expect(["closing", "gone", "barred", "unknown"].map((k) => refusedPath(k as never))).toEqual([
      "/account/restore", "/account/restore", "/account/restricted", "/account/unavailable",
    ])
  })
})
