import { createEvent, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api/edge", () => ({ edgeApi: vi.fn(), edgeApiPublic: vi.fn(), uncached: vi.fn() }))

import type { HomeHeroSlideDTO } from "@effy/shared-types"

const captured = vi.hoisted(() => [] as unknown[])
vi.mock("@/lib/telemetry", () => ({ capture: (e: unknown) => void captured.push(e) }))

const { HomeHero } = await import("./HomeHero")
const { heroHref } = await import("./hero-href")

const slide = (i: number, over: Partial<HomeHeroSlideDTO> = {}): HomeHeroSlideDTO => ({
  id: `s${i}`, eyebrow: null, headline: `Slide ${i}`, supporting: null, button: "Shop now", target: { kind: "sale" },
  ground: "#047857", ink: "light", glyph: "gift", picture: null, ...over,
})

const showing = (c: HTMLElement) =>
  Array.from(c.querySelectorAll("[aria-roledescription='slide']")).findIndex((s) => !s.hasAttribute("inert"))

describe("HomeHero (126) - the website's top of Home", () => {
  it("with no slide showing, a plain blue band with the search - never an empty top", () => {
    render(<HomeHero slides={[]} side={[]} />)
    expect(screen.getByTestId("home-hero-plain")).toBeInTheDocument()
    expect(screen.getByRole("search")).toBeInTheDocument()
  })

  it("draws every slide as the poster, only the showing one reachable", () => {
    const { container } = render(<HomeHero slides={[slide(1), slide(2), slide(3)]} side={[]} />)
    expect(screen.getAllByTestId("home-hero-poster")).toHaveLength(3)
    const slides = Array.from(container.querySelectorAll<HTMLElement>("[aria-roledescription='slide']"))
    expect(slides.map((s) => s.hasAttribute("inert"))).toEqual([false, true, true])
  })

  it("one slide is not a carousel: no controls", () => {
    render(<HomeHero slides={[slide(1)]} side={[]} />)
    expect(screen.queryByRole("button", { name: "Next slide" })).toBeNull()
  })

  it("turns with previous and next, wrapping, and with a swipe", () => {
    const { container } = render(<HomeHero slides={[slide(1), slide(2), slide(3)]} side={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Previous slide" }))
    expect(showing(container)).toBe(2)
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }))
    expect(showing(container)).toBe(0)
    const area = container.querySelector<HTMLElement>("[data-slide='0']")!.parentElement!
    // jsdom has no PointerEvent: the fields a finger carries are set on the event itself.
    const finger = (make: typeof createEvent.pointerDown, x: number) => {
      const e = make(area)
      Object.defineProperties(e, { pointerType: { value: "touch" }, clientX: { value: x } })
      fireEvent(area, e)
    }
    finger(createEvent.pointerDown, 300)
    finger(createEvent.pointerUp, 200)
    expect(showing(container)).toBe(1)
  })

  it("tells analytics which slide was shown and which was opened - its id only", () => {
    captured.length = 0
    render(<HomeHero slides={[slide(1)]} side={[]} />)
    fireEvent.click(screen.getByTestId("home-hero-button"))
    expect(captured).toEqual([
      { name: "home_hero_viewed", props: { slideId: "s1" } },
      { name: "home_hero_opened", props: { slideId: "s1" } },
    ])
  })

  it("leads where the app does", () => {
    expect(heroHref({ kind: "search", query: "mango & lime" })).toBe("/search?q=mango%20%26%20lime")
    expect(heroHref({ kind: "search", query: null })).toBe("/search")
    expect(heroHref({ kind: "sale" })).toBe("/search?saleOnly=true")
    expect(heroHref({ kind: "category", categoryKey: "fruit" })).toBe("/search?category=fruit")
    expect(heroHref({ kind: "product", productId: "p1" })).toBe("/product/p1")
    expect(heroHref({ kind: "promotion", promotionId: "pr1" })).toBe("/promotions/pr1")
    expect(heroHref(null)).toBeNull()
  })
})
