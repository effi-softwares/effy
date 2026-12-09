import { describe, expect, it } from "vitest"

import { firstMissing, isReviewSlot, REVIEW_ACCOUNTS, reviewAccount, sameStoreSlot } from "./review-access"

describe("REVIEW_ACCOUNTS (129)", () => {
  it("is four slots, one customer and one driver per store", () => {
    expect(REVIEW_ACCOUNTS.map((a) => a.slot)).toEqual(["apple-customer", "google-customer", "apple-driver", "google-driver"])
    for (const store of ["apple", "google"]) {
      expect(REVIEW_ACCOUNTS.filter((a) => a.store === store).map((a) => a.audience).sort()).toEqual(["customer", "driver"])
    }
  })

  it("uses only plus-addresses on hello@effyshopping.com, each once", () => {
    const addresses = REVIEW_ACCOUNTS.map((a) => a.address)
    expect(new Set(addresses).size).toBe(4)
    for (const a of addresses) expect(a).toMatch(/^hello\+[a-z-]+@effyshopping\.com$/)
  })

  it("pairs each slot with the other audience of its store", () => {
    expect(sameStoreSlot("apple-driver", "customer")).toBe("apple-customer")
    expect(sameStoreSlot("google-customer", "driver")).toBe("google-driver")
    expect(reviewAccount("nope")).toBeNull()
    expect(isReviewSlot("apple-driver")).toBe(true)
    expect(isReviewSlot("apple")).toBe(false)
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
