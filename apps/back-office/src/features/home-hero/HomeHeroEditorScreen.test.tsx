import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { AdminHomeHeroSlideDTO, BackOfficeRole } from "@effy/shared-types"

const navigate = vi.hoisted(() => vi.fn())
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => navigate,
  useSearch: () => ({}),
}))
vi.mock("@/lib/telemetry", () => ({ track: vi.fn() }))

const roleState = vi.hoisted(() => ({ roles: ["manager"] as BackOfficeRole[] }))
vi.mock("@/features/auth/queries", () => ({
  sessionQuery: {
    queryKey: ["auth", "session"],
    queryFn: async () => ({ status: "signed-in", identity: { roles: roleState.roles } }),
  },
}))

const repo = vi.hoisted(() => ({
  listSlides: vi.fn(),
  getSlide: vi.fn(),
  createSlide: vi.fn(),
  updateSlide: vi.fn(),
  deleteSlide: vi.fn(),
  slideAction: vi.fn(),
  reorderSlides: vi.fn(),
  uploadPicture: vi.fn(),
  removePicture: vi.fn(),
}))
vi.mock("./repo", () => repo)

const { HomeHeroEditorScreen } = await import("./HomeHeroEditorScreen")

const SLIDE: AdminHomeHeroSlideDTO = {
  id: "s1", state: "showing", position: 0, hidden: false, eyebrow: "This week", headline: "Fresh fruit", supporting: null,
  button: "Shop fruit", link: { kind: "sale", query: null, categoryId: null, productId: null, promotionId: null, name: null },
  ground: "#047857", ink: "light", glyph: "apple", picture: null, startsAt: null, endsAt: null, version: 3,
  updatedAt: "2026-12-02T00:00:00Z", updatedBy: "s",
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => {
  vi.clearAllMocks()
  roleState.roles = ["manager"]
})

describe("126 - the slide editor", () => {
  it("counts each field against its limit and previews as you type", async () => {
    wrap(<HomeHeroEditorScreen />)
    const headline = await screen.findByLabelText("Headline")
    await userEvent.type(headline, "Fresh fruit")
    expect(screen.getByText("11/40")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Fresh fruit" })).toBeInTheDocument() // the phone preview
  })

  it("says the ratio, and refuses a colour neither words read on before saving", async () => {
    wrap(<HomeHeroEditorScreen />)
    const colour = await screen.findByLabelText("Colour")
    expect(screen.getByText(/White words · \d/)).toBeInTheDocument()
    await userEvent.clear(colour)
    await userEvent.type(colour, "#777777")
    expect(screen.getByText(/hard to read/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Create slide" })).toBeDisabled()
  })

  it("creates with the destination and button, then opens the slide", async () => {
    repo.createSlide.mockResolvedValue({ ...SLIDE, id: "new" })
    wrap(<HomeHeroEditorScreen />)
    await userEvent.type(await screen.findByLabelText("Headline"), "Deals this week")
    await userEvent.click(screen.getByRole("radio", { name: "On sale" }))
    await userEvent.type(screen.getByLabelText("Button"), "See deals")
    await userEvent.click(screen.getByRole("button", { name: "Create slide" }))
    await waitFor(() =>
      expect(repo.createSlide).toHaveBeenCalledWith(
        expect.objectContaining({ headline: "Deals this week", button: "See deals", link: expect.objectContaining({ kind: "sale" }), ground: "#047857", startsAt: null }),
      ),
    )
    expect(navigate).toHaveBeenCalledWith({ to: "/home-hero/$slideId", params: { slideId: "new" } })
  })

  it("saves from the version read; a stale version shows the newer one and says why", async () => {
    repo.getSlide.mockResolvedValueOnce(SLIDE).mockResolvedValue({ ...SLIDE, version: 4, headline: "Their headline" })
    repo.updateSlide.mockRejectedValue({ kind: "conflict", status: 409, title: "Conflict", type: "https://effyshopping.com/problems/slide-changed" })
    wrap(<HomeHeroEditorScreen slideId="s1" />)
    await userEvent.click(await screen.findByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(repo.updateSlide).toHaveBeenCalledWith("s1", expect.objectContaining({ version: 3 })))
    expect(await screen.findByText(/Someone else changed this slide/)).toBeInTheDocument()
    expect(await screen.findByDisplayValue("Their headline")).toBeInTheDocument()
  })

  it("read-only staff are told who can change it", async () => {
    roleState.roles = ["csa"]
    wrap(<HomeHeroEditorScreen />)
    expect(await screen.findByText(/needs a manager or an administrator/)).toBeInTheDocument()
  })
})
