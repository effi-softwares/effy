import type { Banner } from "../promotion-groups"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api/edge", () => ({ edgeApi: vi.fn(), edgeApiPublic: vi.fn(), uncached: vi.fn() }))

import { starterSettings } from "@effy/shared-types"

vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))

const { SkinnedPromotion } = await import("./SkinnedPromotion")
const { isDesigned } = await import("./skin-designed")
const { HomeHero } = await import("./HomeHero")

/** A promotion wears its place's skin; Classic (or no skin) keeps the pre-095 drawing. */
const banner = (over: Partial<Banner> & Record<string, unknown> = {}) => ({
  key: "p1",
  title: "10% off the winter shop",
  subtitle: "3 times per customer",
  imageUrl: null,
  href: "/promotions/p1",
  code: null,
  terms: null,
  label: null,
  ...over,
})
const panel = { id: "s1", version: 1, layout: "panel" as const, size: "large" as const, settings: starterSettings("panel") }
const classic = { id: "s0", version: 1, layout: "classic" as const, size: "large" as const }

describe("SkinnedPromotion", () => {
  it("only a designed skin is drawn by the skin renderer", () => {
    expect(isDesigned(banner())).toBe(false)
    expect(isDesigned(banner({ skin: classic }))).toBe(false)
    expect(isDesigned(banner({ skin: panel }))).toBe(true)
  })

  it("draws the skin, linking to the offer", () => {
    render(<SkinnedPromotion banner={banner({ skin: panel })} groupKey="home-hero" />)
    expect(screen.getByTestId("promo-skin")).toHaveAttribute("data-layout", "panel")
    expect(screen.getByRole("link", { name: "View offer: 10% off the winter shop" })).toHaveAttribute("href", "/promotions/p1")
  })

  it("beside the Home hero (126), a side card wears its skin and a Classic one keeps its card", () => {
    const slide = { id: "h1", eyebrow: null, headline: "Fresh fruit", supporting: null, button: null, target: null, ground: "#047857", ink: "light" as const, glyph: "apple" as const, picture: null }
    render(<HomeHero slides={[slide]} side={[banner({ skin: panel }), banner({ key: "p2", title: "Classic one", skin: classic })]} />)
    expect(screen.getAllByTestId("promo-skin")).toHaveLength(1)
    expect(screen.getByRole("heading", { name: "Classic one" })).toBeInTheDocument()
  })
})

describe("⚠ server components can call what they import (095 dev outage)", () => {
  it("SkinnedPromotion.tsx (\"use client\") exports components only - a helper a server component calls lives in skin-designed.ts", async () => {
    const { readFileSync } = await import("node:fs")
    const src = readFileSync("app/(shop)/_components/SkinnedPromotion.tsx", "utf8")
    expect(src.startsWith('"use client"')).toBe(true)
    const exported = [...src.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1])
    expect(exported).toEqual(["SkinnedPromotion"])
  })
})
