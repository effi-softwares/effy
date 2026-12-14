import { describe, expect, it } from "vitest"

import {
  customerSlot,
  DEMO_SUBURB,
  firstMissing,
  isReviewSet,
  isReviewSlot,
  REVIEW_ACCOUNTS,
  REVIEW_PHONE_NAME,
  REVIEW_SET_KEYS,
  REVIEW_SETS,
  reviewAccount,
  reviewPersonName,
  setAccounts,
} from "./review-access"

describe("REVIEW_ACCOUNTS (129 amendment B)", () => {
  it("is two sets of three: a customer and two drivers each", () => {
    expect(REVIEW_ACCOUNTS.map((a) => a.slot)).toEqual([
      "apple-customer", "apple-driver-1", "apple-driver-2",
      "google-customer", "google-driver-1", "google-driver-2",
    ])
    for (const set of REVIEW_SET_KEYS) {
      expect(setAccounts(set).map((a) => a.audience)).toEqual(["customer", "driver", "driver"])
      expect(setAccounts(set).every((a) => a.slot.startsWith(`${set}-`))).toBe(true)
    }
  })

  it("uses six different first.last addresses on effyshopping.com, never a plus-address", () => {
    const addresses = REVIEW_ACCOUNTS.map((a) => a.address)
    expect(new Set(addresses).size).toBe(6)
    for (const a of REVIEW_ACCOUNTS) {
      expect(a.address).toBe(`${a.givenName}.${a.familyName}@effyshopping.com`.toLowerCase())
    }
  })

  it("finds a slot's set and a set's customer", () => {
    expect(customerSlot("apple")).toBe("apple-customer")
    expect(customerSlot("google")).toBe("google-customer")
    expect(reviewAccount("nope")).toBeNull()
    expect(isReviewSlot("apple-driver-2")).toBe(true)
    expect(isReviewSlot("apple-driver")).toBe(false)
    expect(isReviewSet("google")).toBe(true)
    expect(isReviewSet("both")).toBe(false)
  })
})

describe("what a reviewer can read is ordinary", () => {
  // Every name a reviewer meets: the people, the shops, the streets, the suburb, a phone's name.
  const visible = [
    ...REVIEW_ACCOUNTS.map((a) => reviewPersonName(a)),
    ...REVIEW_ACCOUNTS.map((a) => a.address),
    ...REVIEW_SET_KEYS.flatMap((s) => {
      const f = REVIEW_SETS[s]
      return [f.shop.name, f.shop.line1, f.customerLine1, ...f.recipients.flatMap((r) => [r.name, r.line1, r.note ?? ""])]
    }),
    DEMO_SUBURB,
    REVIEW_PHONE_NAME,
  ]

  it("never says review, demo, test, apple, google, play or store", () => {
    expect(visible.filter((v) => /review|demo|test|apple|google|play|store|sample|dummy/i.test(v))).toEqual([])
  })

  it("never repeats a person, a shop or a van across the two sets", () => {
    const people = [...REVIEW_ACCOUNTS.map((a) => reviewPersonName(a)), ...REVIEW_SET_KEYS.flatMap((s) => REVIEW_SETS[s].recipients.map((r) => r.name))]
    expect(new Set(people).size).toBe(people.length)
    const shops = REVIEW_SET_KEYS.flatMap((s) => [REVIEW_SETS[s].shop.code, REVIEW_SETS[s].shop.name])
    expect(new Set(shops).size).toBe(shops.length)
    const plates = REVIEW_SET_KEYS.flatMap((s) => REVIEW_SETS[s].vans.map((v) => v.plate))
    expect(new Set(plates).size).toBe(plates.length)
    for (const p of plates) expect(p).toMatch(/^EFY-9\d\d$/)
  })
})

describe("firstMissing", () => {
  it("names the first missing check in page order", () => {
    expect(firstMissing({ audience: "customer", checks: { exists: false, marked: false } }, true)).toBe("no_account")
    expect(firstMissing({ audience: "customer", checks: { exists: true, marked: true, notClosing: true, savedAddress: false, pointsAtTarget: false } }, true)).toBe("no_saved_address")
    expect(firstMissing({ audience: "driver", checks: { exists: true, marked: true, codeSet: true, demoWorkOpen: false } }, false)).toBeNull()
    expect(firstMissing({ audience: "driver", checks: { exists: true, marked: true, codeSet: true, demoWorkOpen: false } }, true)).toBe("no_demo_work")
  })
})
