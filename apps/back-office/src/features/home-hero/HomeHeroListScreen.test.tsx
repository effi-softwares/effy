import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { AdminHomeHeroSlideDTO, BackOfficeRole } from "@effy/shared-types"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}))
vi.mock("@/lib/telemetry", () => ({ track: vi.fn() }))
vi.mock("@effy/web-kit/activity-log", () => ({ ActivityButton: () => <button>Activity</button>, ActivityLogDrawer: () => null }))

const roleState = vi.hoisted(() => ({ roles: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/queries", () => ({
  sessionQuery: {
    queryKey: ["auth", "session"],
    queryFn: async () => ({ status: "signed-in", identity: { roles: roleState.roles } }),
  },
}))

const repo = vi.hoisted(() => ({ listSlides: vi.fn(), reorderSlides: vi.fn(), slideAction: vi.fn() }))
vi.mock("./repo", () => repo)

const { HomeHeroListScreen, periodWords } = await import("./HomeHeroListScreen")

const slide = (id: string, over: Partial<AdminHomeHeroSlideDTO> = {}): AdminHomeHeroSlideDTO => ({
  id, state: "showing", position: 0, hidden: false, eyebrow: null, headline: `Slide ${id}`, supporting: null, button: null, link: null,
  ground: "#047857", ink: "light", glyph: "gift", picture: null, startsAt: null, endsAt: null, version: 1, updatedAt: "", updatedBy: "s", ...over,
})

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => {
  vi.clearAllMocks()
  roleState.roles = ["manager"]
})

describe("126 - the slides, in order", () => {
  it("lists every slide with its state and says how many are showing", async () => {
    repo.listSlides.mockResolvedValue({
      slides: [slide("a"), slide("b", { state: "scheduled", startsAt: "2026-12-10T00:00:00Z" }), slide("c", { state: "leads_nowhere", link: { kind: "category", query: null, categoryId: null, productId: null, promotionId: null, name: null } })],
      showing: 1,
    })
    wrap(<HomeHeroListScreen />)
    expect(await screen.findByText("1 showing")).toBeInTheDocument()
    const rows = within(screen.getByRole("list", { name: "Slides, in order" })).getAllByRole("listitem")
    expect(rows.map((r) => r.querySelector("a")?.textContent)).toEqual(["Slide a", "Slide b", "Slide c"])
    expect(within(rows[1]!).getByText("Scheduled")).toBeInTheDocument()
    expect(within(rows[2]!).getByText(/aisle is no longer available/)).toBeInTheDocument()
  })

  it("Move down saves the whole new order; each row has a drag handle", async () => {
    repo.listSlides.mockResolvedValue({ slides: [slide("a"), slide("b"), slide("c")], showing: 3 })
    repo.reorderSlides.mockResolvedValue({ slides: [] })
    wrap(<HomeHeroListScreen />)
    expect(await screen.findByRole("button", { name: "Drag Slide a to reorder" })).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole("button", { name: "Move down" })[0]!)
    await waitFor(() => expect(repo.reorderSlides).toHaveBeenCalledWith(["b", "a", "c"]))
    await userEvent.click(screen.getAllByRole("button", { name: "Move up" })[2]!)
    await waitFor(() => expect(repo.reorderSlides).toHaveBeenLastCalledWith(["b", "c", "a"]))
  })

  it("hides and shows from the version listed", async () => {
    repo.listSlides.mockResolvedValue({ slides: [slide("a", { version: 7 }), slide("b", { hidden: true, state: "hidden" })], showing: 1 })
    repo.slideAction.mockResolvedValue(slide("a"))
    wrap(<HomeHeroListScreen />)
    await userEvent.click(await screen.findByRole("button", { name: "Hide Slide a" }))
    await waitFor(() => expect(repo.slideAction).toHaveBeenCalledWith("a", "hide", 7))
    await userEvent.click(screen.getByRole("button", { name: "Show Slide b" }))
    await waitFor(() => expect(repo.slideAction).toHaveBeenLastCalledWith("b", "show", 1))
  })

  it("read-only staff see the order but cannot change it", async () => {
    roleState.roles = ["csa"]
    repo.listSlides.mockResolvedValue({ slides: [slide("a"), slide("b")], showing: 2 })
    wrap(<HomeHeroListScreen />)
    expect(await screen.findByText("Slide a")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Move down" })).toBeNull()
    expect(screen.queryByText("New slide")).toBeNull()
  })

  it("says each period in words", () => {
    expect(periodWords({ startsAt: null, endsAt: null })).toBe("Always")
    expect(periodWords({ startsAt: "2026-12-10T00:00:00Z", endsAt: null })).toMatch(/^From /)
    expect(periodWords({ startsAt: null, endsAt: "2026-12-20T00:00:00Z" })).toMatch(/^Until /)
  })
})
