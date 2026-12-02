import { describe, expect, it } from "vitest"

import { CATEGORY_ICONS } from "./category-icons"
import { HOME_HERO_LIMITS, heroGlyph, heroInk, heroInkRatio, normaliseGround } from "./home-hero"

describe("Home hero (126)", () => {
  it("holds the limits the spec and the database use", () => {
    expect(HOME_HERO_LIMITS).toEqual({ eyebrow: 24, headline: 40, supporting: 80, button: 18, query: 60 })
  })

  it("puts white words on the store's own grounds", () => {
    expect(heroInk("#047857")).toBe("light") // Effy green
    expect(heroInk("#2563EB")).toBe("light") // Effy blue
    expect(heroInk("#18181B")).toBe("light") // charcoal
  })

  it("puts dark words on a light colour", () => {
    expect(heroInk("#F59E0B")).toBe("dark") // amber
    expect(heroInk("#FFFFFF")).toBe("dark")
    expect(heroInkRatio("#F59E0B").ratio).toBeGreaterThanOrEqual(4.5)
  })

  it("refuses a colour on which neither reads", () => {
    expect(heroInk("#777777")).toBeNull()
    expect(heroInkRatio("#777777").ratio).toBeLessThan(4.5)
  })

  it("normalises a colour or says it is not one", () => {
    expect(normaliseGround(" #f59e0b ")).toBe("#F59E0B")
    expect(normaliseGround("#f59e0")).toBeNull()
    expect(normaliseGround("orange")).toBeNull()
  })

  it("picks the app's glyphs from the words, else a gift", () => {
    expect(heroGlyph("20% off fresh fruit & veg")).toBe("apple")
    expect(heroGlyph("Cheese, every way.")).toBe("milk")
    expect(heroGlyph("Fresh bread from local bakers")).toBe("apple") // first match wins, as in the app
    expect(heroGlyph("Sourdough and bread")).toBe("croissant")
    expect(heroGlyph("Tech and gadgets")).toBe("gift")
    expect(heroGlyph("Frozen favourites")).toBe("snowflake")
  })

  it("only ever names an icon both clients have", () => {
    const words = ["fruit", "milk", "bread", "fish", "meat", "rice", "snack", "coffee", "laundry", "tissue", "baby", "frozen", "deli", "pet", "nothing"]
    for (const w of words) expect(CATEGORY_ICONS).toContain(heroGlyph(w))
  })
})
