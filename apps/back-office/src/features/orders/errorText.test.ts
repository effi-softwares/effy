import { describe, expect, it } from "vitest"

import { DAY_CHANGE_COPY, dayChangeError } from "./errorText"

const domainError = (status: number, kind: string, code?: string) => ({ kind, status, code, title: "t", detail: "raw server prose" })

describe("dayChangeError (133)", () => {
  it("says every refusal in back-office's own words, never the server's", () => {
    for (const [code, words] of Object.entries(DAY_CHANGE_COPY)) {
      expect(dayChangeError(domainError(409, "conflict", code))).toBe(words)
    }
    expect(dayChangeError(domainError(409, "conflict", "something_new"))).not.toMatch(/raw server prose/)
  })

  it("asks for the missing parts of a malformed request", () => {
    expect(dayChangeError(domainError(422, "validation"))).toMatch(/say why/i)
  })

  it("tells the operator to retry a cold service", () => {
    expect(dayChangeError(domainError(503, "unavailable"))).toMatch(/try again/i)
  })
})
