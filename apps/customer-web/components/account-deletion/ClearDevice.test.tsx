import { render } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const resetIdentity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn(), resetIdentity }))

import { addToCart, readCart } from "@/lib/cart-store"
import { getRecentlyViewedIds, recordView } from "@/lib/recently-viewed"
import { readSavedIds } from "@/lib/saved-store"

import { ClearDevice } from "./ClearDevice"

describe("122: the browser after its account is closed", () => {
  beforeEach(() => window.localStorage.clear())

  it("holds no cart, saved items or recently viewed products of that account", () => {
    addToCart({ variantId: "v1", productId: "p1", name: "Milk", imageUrl: null, unitPriceAmount: "5.00", currency: "AUD", quantity: 2, packageKey: "pkg_a" })
    expect(readCart().lines).toHaveLength(1)
    window.localStorage.setItem("effy:saved:v1", JSON.stringify({ ids: ["p1"] }))
    recordView("p1")

    render(<ClearDevice />)

    expect(readCart().lines).toEqual([])
    expect(readSavedIds()).toEqual([])
    expect(getRecentlyViewedIds()).toEqual([])
    expect(resetIdentity).toHaveBeenCalledOnce()
  })
})
