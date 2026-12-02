import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"

import { PROMOTION_GROUP_KEYS } from "@effy/shared-types"

vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a> }))

const { HomeHeroNote } = await import("./HomeHeroNote")

describe("126 FR-023 - the home-hero group says where the top of Home went", () => {
  it("on that group, points to Home hero", () => {
    render(<HomeHeroNote groupKey={PROMOTION_GROUP_KEYS.homeHero} />)
    expect(screen.getByText("The top of Home is now set in Home hero")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open Home hero" })).toHaveAttribute("href", "/home-hero")
  })

  it("says nothing on any other group", () => {
    const { container } = render(<HomeHeroNote groupKey={PROMOTION_GROUP_KEYS.homeSide} />)
    expect(container.firstChild).toBeNull()
  })
})
