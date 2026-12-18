import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ShopCourierDTO } from "@effy/shared-types"

vi.mock("@tanstack/react-router", async () => (await import("@/features/batch/__tests__/router-mock")).routerMock)

const getCourier = vi.hoisted(() => vi.fn())
const markSent = vi.hoisted(() => vi.fn())
vi.mock("../repo", () => ({ getCourier, markSent }))

import { CourierScreen } from "../CourierScreen"

function courier(over: Partial<ShopCourierDTO> = {}): ShopCourierDTO {
  return {
    toSend: [
      {
        fulfillmentId: "f1",
        orderNumber: "EFY-2001",
        paidAt: "2026-12-17T22:00:00.000Z",
        bagCount: 2,
        recipientName: "Ada Lovelace",
        address: { recipientName: "Ada Lovelace", phone: null, line1: "27 Rathdowne St", line2: null, city: "Fitzroy", region: "VIC", postalCode: "3065", country: "AU" },
      },
    ],
    sent: [{ fulfillmentId: "f9", orderNumber: "EFY-1999", sentAt: "2026-12-16T03:00:00.000Z", sentBy: "Kim", trackingUrl: null }],
    ...over,
  }
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{children}</QueryClientProvider>)
}

afterEach(() => vi.clearAllMocks())

describe("Courier to send (134 B-09)", () => {
  it("shows each packed courier order with its address, and what went recently", async () => {
    getCourier.mockResolvedValue(courier())
    wrap(<CourierScreen />)
    const row = (await screen.findByText("EFY-2001")).closest("tr")!
    expect(within(row).getByText("27 Rathdowne St")).toBeInTheDocument()
    expect(within(row).getByText("Fitzroy VIC 3065")).toBeInTheDocument()
    expect(screen.getByText("EFY-1999").closest("tr")).toHaveTextContent("No link")
  })

  it("marks a parcel sent with its tracking link", async () => {
    getCourier.mockResolvedValue(courier())
    markSent.mockResolvedValue(undefined)
    wrap(<CourierScreen />)
    await userEvent.click(await screen.findByRole("button", { name: "Mark sent" }))
    const dialog = await screen.findByRole("dialog")
    await userEvent.type(within(dialog).getByLabelText("Tracking link (optional)"), "https://track.example.com/123")
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark sent" }))
    await waitFor(() => expect(markSent).toHaveBeenCalledWith("f1", "https://track.example.com/123"))
  })

  it("refuses a link that is not a full https address", async () => {
    getCourier.mockResolvedValue(courier())
    wrap(<CourierScreen />)
    await userEvent.click(await screen.findByRole("button", { name: "Mark sent" }))
    const dialog = await screen.findByRole("dialog")
    await userEvent.type(within(dialog).getByLabelText("Tracking link (optional)"), "track.example.com/123")
    expect(within(dialog).getByText("Paste the full tracking link, starting with https://")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Mark sent" })).toBeDisabled()
  })

  it("marks a parcel sent with no link", async () => {
    getCourier.mockResolvedValue(courier())
    markSent.mockResolvedValue(undefined)
    wrap(<CourierScreen />)
    await userEvent.click(await screen.findByRole("button", { name: "Mark sent" }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Mark sent" }))
    await waitFor(() => expect(markSent).toHaveBeenCalledWith("f1", null))
  })

  it("adds a link to a parcel already sent", async () => {
    getCourier.mockResolvedValue(courier())
    markSent.mockResolvedValue(undefined)
    wrap(<CourierScreen />)
    await userEvent.click(await screen.findByRole("button", { name: "Add link" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/They aren't told again/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText("Tracking link (optional)"), "https://track.example.com/9")
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(markSent).toHaveBeenCalledWith("f9", "https://track.example.com/9"))
  })
})
