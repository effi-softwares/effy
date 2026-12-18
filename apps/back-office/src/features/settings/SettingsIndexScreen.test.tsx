import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import type { BackOfficeRole } from "@effy/shared-types"

const roles = vi.hoisted(() => ({ current: ["admin"] as BackOfficeRole[] }))
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))

import { NAV_GROUPS } from "@/components/shell/nav"

import { SETTINGS_GROUPS, SettingsIndexScreen, visibleSettings } from "./SettingsIndexScreen"

const settingsLeaves = NAV_GROUPS.find((g) => g.label === "Settings")!
  .items.flatMap((i) => i.subs ?? [i])
  .filter((l) => l.key !== "settings")
const entries = SETTINGS_GROUPS.flatMap((g) => g.entries)

function show(as: BackOfficeRole[]) {
  roles.current = as
  const qc = new QueryClient()
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={qc}>
          <SettingsIndexScreen />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/settings"] }),
  })
  return render(<RouterProvider router={router} />)
}

describe("Settings index (settings redesign)", () => {
  it("lists exactly the sidebar's settings pages, at the same addresses, behind the same roles", () => {
    expect(entries.map((e) => e.key).sort()).toEqual(settingsLeaves.map((l) => l.key).sort())
    for (const leaf of settingsLeaves) {
      const entry = entries.find((e) => e.key === leaf.key)!
      expect(entry.to, leaf.key).toBe(leaf.to)
      expect(entry.requiredRole, leaf.key).toBe(leaf.requiredRole)
    }
  })

  it("keeps the administrator-only pages from everyone else", () => {
    const keys = (r: BackOfficeRole[]) => visibleSettings(r).flatMap((g) => g.entries.map((e) => e.key))
    expect(keys(["admin"])).toEqual(expect.arrayContaining(["tax", "team"]))
    for (const r of [["manager"], ["csa"]] as BackOfficeRole[][]) {
      expect(keys(r)).not.toContain("tax")
      expect(keys(r)).not.toContain("team")
    }
    // 113, 129: the Business group keeps only Clean-ups and Review access for them (every role may look at both).
    expect(visibleSettings(["csa"]).find((g) => g.title === "Business")?.entries.map((e) => e.key)).toEqual(["housekeeping", "review-access"])
  })

  it("draws each page as a link with its sentence", async () => {
    show(["admin"])
    const link = await screen.findByRole("link", { name: /Delivery days/ })
    expect(link).toHaveAttribute("href", "/settings/delivery/days")
    expect(link).toHaveTextContent("The daily cut-off, orders a day")
    expect(screen.getByRole("link", { name: /Team and access/ })).toHaveAttribute("href", "/settings/team")
  })

  it("shows customer support only Clean-ups under Business", async () => {
    show(["csa"])
    await screen.findByRole("link", { name: /Coverage/ })
    expect(screen.getByRole("link", { name: /Clean-ups/ })).toHaveAttribute("href", "/settings/housekeeping")
    expect(screen.queryByRole("link", { name: /Tax and invoices/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Team and access/ })).not.toBeInTheDocument()
  })
})
