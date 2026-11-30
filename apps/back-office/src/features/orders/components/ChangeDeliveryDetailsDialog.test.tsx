import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const changeDeliveryDetails = vi.hoisted(() => vi.fn())
vi.mock("../repo", async () => ({ ...(await vi.importActual<object>("../repo")), changeDeliveryDetails }))

const { ChangeDeliveryDetailsDialog } = await import("./ChangeDeliveryDetailsDialog")

const ADDRESS = { recipientName: "Amelia Thompson", line1: "41 Lydiard St", city: "Richmond", region: "VIC", postalCode: "3121", phone: "0412 345 678", country: "AU" }

function show(address: Record<string, unknown> = ADDRESS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ChangeDeliveryDetailsDialog orderId="o1" address={address} instructions={{ handover: null, note: null }} open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  changeDeliveryDetails.mockReset()
})

/** Pilot fix 25. */
describe("ChangeDeliveryDetailsDialog", () => {
  it("starts from the order's details, and sends the corrected ones with the reason", async () => {
    changeDeliveryDetails.mockResolvedValue({ changeId: "c1", changedAt: "2026-11-30T01:00:00Z" })
    show()
    expect(screen.getByLabelText("Street address")).toHaveValue("41 Lydiard St")
    await userEvent.clear(screen.getByLabelText("Street address"))
    await userEvent.type(screen.getByLabelText("Street address"), "14 Lydiard St")
    await userEvent.type(screen.getByLabelText("Why"), "Customer rang")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(changeDeliveryDetails).toHaveBeenCalledWith("o1", {
        address: { recipientName: "Amelia Thompson", line1: "14 Lydiard St", line2: null, city: "Richmond", region: "VIC", postalCode: "3121", phone: "0412 345 678" },
        instructions: { handover: null, note: null },
        reason: "Customer rang",
      }),
    )
  })

  it("names what's wrong before sending: a phone a driver can call, a four-digit postcode, a reason", async () => {
    show({ ...ADDRESS, phone: "", postalCode: "31" })
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByText("Enter a phone number so your driver can reach you.")).toBeInTheDocument()
    expect(screen.getByText("A postcode is four digits.")).toBeInTheDocument()
    expect(screen.getByText("Say why the details are changing.")).toBeInTheDocument()
    expect(changeDeliveryDetails).not.toHaveBeenCalled()
  })

  it("says a refusal in its own words, never the server's", async () => {
    changeDeliveryDetails.mockImplementation(async () => {
      throw { kind: "unknown", status: 409, title: "Conflict", code: "coverage_changed", detail: "raw server words" }
    })
    show()
    await userEvent.type(screen.getByLabelText("Why"), "Moved house")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't delivered the way this order is/)
    expect(screen.queryByText("raw server words")).toBeNull()
  })
})
