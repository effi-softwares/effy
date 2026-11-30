import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  formatPhoneCode, initialsOf, normalisePhoneCode, PHONE_CODE_ALPHABET, PHONE_CODE_LENGTH, phoneWords, pinProblem,
  SHARED_PHONE_WORDS, shortName, type PinProblem,
} from "./shared-phones"

const here = dirname(fileURLToPath(import.meta.url))
interface Fixtures {
  words: Record<string, string>
  pins: { pin: string; phone: string | null; problem: PinProblem | null }[]
  names: { name: string; others: string[]; short: string; initials: string }[]
  codes: { input: string; code: string | null }[]
  canonical: { method: string; path: string; time: string; nonce: string; body: string; expected: string }[]
}
const raw = readFileSync(resolve(here, "shared-phones.fixtures.json"), "utf8")
const fixtures = JSON.parse(raw) as Fixtures

describe("shared driver phones: words and rules (124)", () => {
  it("the fixture's words are the constants, every one", () => {
    expect(fixtures.words).toEqual(SHARED_PHONE_WORDS)
  })

  it.each(fixtures.pins)("pinProblem($pin)", ({ pin, phone, problem }) => {
    expect(pinProblem(pin, phone)).toBe(problem)
  })

  it.each(fixtures.names)("shortName($name)", ({ name, others, short, initials }) => {
    expect(shortName(name, others)).toBe(short)
    expect(initialsOf(name)).toBe(initials)
  })

  it.each(fixtures.codes)("normalisePhoneCode($input)", ({ input, code }) => {
    expect(normalisePhoneCode(input)).toBe(code)
  })

  it("a code's alphabet has no look-alikes and its groups are threes", () => {
    for (const c of "01ILOU") expect(PHONE_CODE_ALPHABET).not.toContain(c)
    expect(formatPhoneCode("K7P4QX2MN")).toBe("K7P 4QX 2MN")
    expect(PHONE_CODE_LENGTH).toBe(9)
  })

  it.each(fixtures.canonical)("the canonical string a phone signs ($method $path)", (c) => {
    const hash = createHash("sha256").update(c.body).digest("hex")
    expect(["effy-phone-v1", c.method, c.path, c.time, c.nonce, hash].join("\n")).toBe(c.expected)
  })

  it("phoneWords fills every placeholder, and leaves a missing one visible", () => {
    expect(phoneWords("pin.wrong.many", { n: 3 })).toBe("That PIN isn't right. 3 tries left.")
    expect(phoneWords("endShift.text")).toContain("{phone}")
  })

  it("says nothing with an emoji or a dash for a pause", () => {
    for (const w of Object.values(SHARED_PHONE_WORDS)) expect(w).not.toMatch(/[\u{1F300}-\u{1FAFF}]|[–—]/u)
  })

  // The driver app embeds the same file: commonTest cannot read one.
  const copy = resolve(here, "../../../apps/driver-mobile/shared/src/commonTest/kotlin/com/effyshopping/driver/mobile/core/phones/SharedPhonesFixture.kt")
  it("the driver app embeds the same fixture", () => {
    expect(existsSync(copy)).toBe(true)
    const kt = readFileSync(copy, "utf8")
    const parts = [...kt.matchAll(/"""([\s\S]*?)"""/g)].map((m) => m[1]!)
    expect(JSON.parse(parts.join(""))).toEqual(fixtures)
  })
})
