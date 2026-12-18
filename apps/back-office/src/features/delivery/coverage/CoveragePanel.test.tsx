import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CoverageListDTO, CoveragePlaceResultDTO } from "@effy/shared-types"

const repo = vi.hoisted(() => ({
  listCoverage: vi.fn(),
  searchCoveragePlaces: vi.fn(),
  checkCoverage: vi.fn(),
  addCoveragePostcodes: vi.fn(),
  patchCoveragePostcodes: vi.fn(),
  removeCoveragePostcode: vi.fn(),
}))
vi.mock("../repo", async () => ({ ...(await vi.importActual<object>("../repo")), ...repo }))

const { renderList } = await import("@/test/renderList")
const { CoveragePanel } = await import("./CoveragePanel")

const list = (over: Partial<CoverageListDTO> = {}): CoverageListDTO => ({
  pageSize: 25,
  total: 2,
  totalCapped: false,
  page: 1,
  nextCursor: null,
  ignored: [],
  items: [
    {
      postcode: "3121",
      places: ["RICHMOND", "BURNLEY", "CREMORNE"],
      state: "VIC",
      distanceKm: "3.40",
      distanceSource: "computed",
      needsReview: false,
    },
    {
      postcode: "3900",
      places: ["BOX ONLY"],
      state: "VIC",
      distanceKm: "18.50",
      distanceSource: "manual",
      needsReview: true,
    },
  ],
  counts: { listed: 2, manualDistance: 1, needsReview: 1 },
  ...over,
})

const place = (over: Partial<CoveragePlaceResultDTO> = {}): CoveragePlaceResultDTO => ({
  postcode: "3141",
  state: "VIC",
  matched: "SOUTH YARRA",
  places: ["SOUTH YARRA"],
  listed: false,
  computedDistanceKm: "3.10",
  ...over,
})


const renderPanel = (canManage = true) => renderList(() => <CoveragePanel canManage={canManage} />, "/delivery")

/** The query string the list last asked the service for (103: the view is in the address, then on the wire). */
const lastQs = () => new URLSearchParams(String(repo.listCoverage.mock.lastCall?.[0] ?? ""))

beforeEach(() => {
  vi.clearAllMocks()
  repo.listCoverage.mockResolvedValue(list())
})

describe("Coverage - the list of postcodes Effy delivers to (076)", () => {
  it("shows each postcode with its places, distance and how the distance was obtained", async () => {
    renderPanel()
    const row = (await screen.findByText("3121")).closest("tr")!
    expect(within(row).getAllByText(/RICHMOND, BURNLEY, CREMORNE/).length).toBeGreaterThan(0)
    expect(within(row).getByText("3.40 km")).toBeInTheDocument()
    expect(within(row).getByText("worked out")).toBeInTheDocument()

    const manual = screen.getByText("3900").closest("tr")!
    expect(within(manual).getByText("entered by hand")).toBeInTheDocument()
    expect(within(manual).getByText("Review")).toBeInTheDocument()
    expect(screen.getByTestId("coverage-counts")).toHaveTextContent(
      "2 postcodes listed · 1 with a distance entered by hand · 1 to review",
    )
  })

  it("⚠ 133 - has no groups, no delivery-today switch and no selection: one flat list", async () => {
    renderPanel()
    await screen.findByText("3121")
    expect(screen.queryByText(/group/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/today/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/same-day/i)).not.toBeInTheDocument()
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
  })

  it("a customer-service agent reads everything and can change nothing (FR-026)", async () => {
    renderPanel(false)
    await screen.findByText("3121")
    expect(screen.queryByRole("button", { name: /add places/i })).not.toBeInTheDocument()
    // "Distance" is also a filter, so the row's own actions are asked of the row.
    const row = screen.getByText("3121").closest("tr")!
    expect(within(row).queryByRole("button")).not.toBeInTheDocument()
    // The checker is for everyone.
    expect(screen.getByRole("button", { name: /^check$/i })).toBeInTheDocument()
  })

  it("filters ask the service, not the page", async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText("3121")
    // The filter comes before the rows' own "Distance" buttons.
    await user.click(screen.getAllByRole("button", { name: "Distance" })[0]!)
    await user.click(await screen.findByRole("menuitem", { name: "To review" }))
    await waitFor(() => expect(lastQs().get("review")).toBe("true"))
    await user.type(screen.getByPlaceholderText("Place or postcode"), "rich")
    await waitFor(() => expect(lastQs().get("q")).toBe("rich"))
  })

  it("removing a postcode says what stops and that placed orders are not affected", async () => {
    const user = userEvent.setup()
    repo.removeCoveragePostcode.mockResolvedValue(undefined)
    renderPanel()
    const row = (await screen.findByText("3121")).closest("tr")!
    await user.click(within(row).getByRole("button", { name: "Remove" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent("RICHMOND, BURNLEY, CREMORNE will no longer be Delivered by Effy")
    expect(dialog).toHaveTextContent("Orders already placed there are not affected")
    await user.click(within(dialog).getByRole("button", { name: /remove from the list/i }))
    await waitFor(() => expect(repo.removeCoveragePostcode).toHaveBeenCalledWith("3121"))
  })
})

describe("Coverage - adding places by name", () => {
  it("tells same-named places apart, shows what each brings, and adds without a postcode or distance typed", async () => {
    const user = userEvent.setup()
    repo.searchCoveragePlaces.mockResolvedValue({
      results: [
        place({
          postcode: "2753",
          state: "NSW",
          matched: "RICHMOND",
          places: ["RICHMOND", "HOBARTVILLE"],
          computedDistanceKm: "712.80",
        }),
        place({ postcode: "3121", state: "VIC", matched: "RICHMOND", places: ["RICHMOND", "BURNLEY"], listed: true }),
      ],
    })
    repo.addCoveragePostcodes.mockResolvedValue({ added: ["2753"], alreadyListed: [] })
    renderPanel()
    await user.click(await screen.findByRole("button", { name: /add places/i }))
    await user.type(screen.getByLabelText("Place or postcode"), "richmond")

    const results = await screen.findByTestId("add-results")
    expect(results).toHaveTextContent("NSW")
    expect(results).toHaveTextContent("Also brings HOBARTVILLE")
    expect(results).toHaveTextContent("712.80 km from the pricing point")
    // Already on the list: shown, and cannot be picked again.
    expect(within(results).getByRole("checkbox", { name: /RICHMOND VIC 3121/ })).toBeDisabled()

    await user.click(within(results).getByRole("checkbox", { name: /RICHMOND NSW 2753/ }))
    await user.click(screen.getByRole("button", { name: "Add 1 postcode" }))
    await waitFor(() =>
      expect(repo.addCoveragePostcodes).toHaveBeenCalledWith({
        postcodes: [{ postcode: "2753", manualDistanceKm: null }],
        }),
    )
  })

  it("a place with no known location needs a distance from a person before it can be added", async () => {
    const user = userEvent.setup()
    repo.searchCoveragePlaces.mockResolvedValue({
      results: [place({ postcode: "3901", matched: "NEW ESTATE", places: ["NEW ESTATE"], computedDistanceKm: null })],
    })
    repo.addCoveragePostcodes.mockResolvedValue({ added: ["3901"], alreadyListed: [] })
    renderPanel()
    await user.click(await screen.findByRole("button", { name: /add places/i }))
    await user.type(screen.getByLabelText("Place or postcode"), "new")
    await user.click(await screen.findByRole("checkbox", { name: /NEW ESTATE VIC 3901/ }))

    expect(screen.getByRole("button", { name: "Add 1 postcode" })).toBeDisabled()
    await user.type(screen.getByLabelText("Distance from the pricing point (km)"), "42.5")
    await user.click(screen.getByRole("button", { name: "Add 1 postcode" }))
    await waitFor(() =>
      expect(repo.addCoveragePostcodes).toHaveBeenCalledWith({
        postcodes: [{ postcode: "3901", manualDistanceKm: "42.5" }],
        }),
    )
  })

  it("⚠ a whole postcode typed is searched as it is typed and ticked - 'type 3108, press Add' adds it", async () => {
    const user = userEvent.setup()
    repo.searchCoveragePlaces.mockResolvedValue({
      results: [place({ postcode: "3108", matched: "DONCASTER", places: ["DONCASTER"], computedDistanceKm: "14.20" })],
    })
    repo.addCoveragePostcodes.mockResolvedValue({ added: ["3108"], alreadyListed: [] })
    renderPanel()
    await user.click(await screen.findByRole("button", { name: /add places/i }))
    await user.type(screen.getByLabelText("Place or postcode"), "3108")

    expect(await screen.findByRole("checkbox", { name: /DONCASTER VIC 3108/ })).toBeChecked()
    expect(screen.queryByTestId("add-hint")).toBeNull()
    await user.click(screen.getByRole("button", { name: "Add 1 postcode" }))
    await waitFor(() =>
      expect(repo.addCoveragePostcodes).toHaveBeenCalledWith({
        postcodes: [{ postcode: "3108", manualDistanceKm: null }],
        }),
    )
  })

  it("a name searched says to tick a result while nothing is ticked", async () => {
    const user = userEvent.setup()
    repo.searchCoveragePlaces.mockResolvedValue({ results: [place()] })
    renderPanel()
    await user.click(await screen.findByRole("button", { name: /add places/i }))
    await user.type(screen.getByLabelText("Place or postcode"), "south")

    expect(await screen.findByTestId("add-hint")).toHaveTextContent("Tick the postcodes to add.")
    expect(screen.getByRole("checkbox", { name: /SOUTH YARRA VIC 3141/ })).not.toBeChecked()
    expect(screen.getByRole("button", { name: /^Add( \d+ postcodes?)?$/ })).toBeDisabled()
  })

  it("133 - a pasted list is added in one request; what could not be added is said, never a failure", async () => {
    const user = userEvent.setup()
    repo.addCoveragePostcodes.mockResolvedValue({
      added: ["3121", "3141"],
      alreadyListed: ["3181"],
      refused: [{ postcode: "9999", why: "malformed" }, { postcode: "3901", why: "no_distance" }],
    })
    renderPanel()
    await user.click(await screen.findByRole("button", { name: /add places/i }))
    await user.type(screen.getByLabelText("Or paste a list of postcodes"), "3121, 3141 3181\n9999;3901 3121")
    await user.click(screen.getByRole("button", { name: "Add 5 from the list" }))
    await waitFor(() =>
      expect(repo.addCoveragePostcodes).toHaveBeenCalledWith({
        postcodes: ["3121", "3141", "3181", "9999", "3901"].map((postcode) => ({ postcode })),
      }),
    )
    const said = await screen.findByTestId("add-imported")
    expect(said).toHaveTextContent("2 added.")
    expect(said).toHaveTextContent("Already on the list: 3181.")
    expect(said).toHaveTextContent("Not a known postcode: 9999.")
    expect(said).toHaveTextContent("No known location, so add these one by one with a distance: 3901.")
  })
})

describe("Coverage - the checker", () => {
  it("the checker says who delivers and why, in words a person can repeat", async () => {
    const user = userEvent.setup()
    repo.checkCoverage.mockResolvedValue({
      matches: [
        {
          postcode: "3121",
          places: ["RICHMOND", "BURNLEY"],
          state: "VIC",
          coverage: "effy",
          reason: "listed",
          distanceKm: "3.40",
          distanceSource: "computed",
            },
        {
          postcode: "7255",
          places: ["FLINDERS ISLAND"],
          state: "TAS",
          coverage: "none",
          reason: "courier_off",
          distanceKm: null,
          distanceSource: null,
        },
        {
          postcode: "9999",
          places: [],
          state: null,
          coverage: "none",
          reason: "unknown_postcode",
          distanceKm: null,
          distanceSource: null,
        },
      ],
    })
    renderPanel()
    await user.type(await screen.findByLabelText("Check a postcode or place"), "richmond")
    await user.click(screen.getByRole("button", { name: /^check$/i }))
    const items = within(await screen.findByTestId("check-results")).getAllByRole("listitem")
    expect(items[0]).toHaveTextContent("Delivered by Effy")
    expect(items[0]).toHaveTextContent(
      "On Effy's list. 3.40 km from the pricing point (worked out).",
    )
    expect(items[1]).toHaveTextContent("Cannot deliver")
    expect(items[1]).toHaveTextContent("Courier delivery is switched off, so nobody delivers there.")
    expect(items[2]).toHaveTextContent("Not a known postcode.")
  })
})
