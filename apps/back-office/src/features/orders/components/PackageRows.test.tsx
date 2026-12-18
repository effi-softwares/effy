import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { OrderPackage } from "../model"
import { PackageRows } from "./PackageRows"

const pkg: OrderPackage = {
  statusView: null,
  fulfillmentId: "f1",
  packageCode: "7K3Q9M",
  shopId: "s1",
  shopName: "Fitzroy warehouse",
  status: "with_driver",
  itemCount: 2,
  subtotalAmount: "20.00",
  deliveredBy: "effy",
  arrival: null,
  milestones: [],
  cantSupply: null,
  courier: null,
}

describe("PackageRows - 089", () => {
  it("shows each package's code, as printed on its label, and who takes it in the shop's words", () => {
    render(
      <PackageRows
        packages={[pkg]}
      />,
    )
    expect(screen.getByLabelText("Package code")).toHaveTextContent("7K3Q9M")
    expect(screen.getByText(/Effy driver/)).toBeInTheDocument()
    // 133: no hand-over, arrival or assignment controls.
    expect(screen.queryByRole("button")).toBeNull()
  })
})

describe("PackageRows - 134", () => {
  it("names who couldn't supply it, why and when", () => {
    render(
      <PackageRows
        packages={[
          {
            ...pkg,
            status: "cant_supply",
            cantSupply: { reason: "damaged", note: "freezer failed", staffName: "Kim", at: "2026-12-18T01:00:00.000Z" },
          },
        ]}
      />,
    )
    expect(screen.getByText("Couldn’t supply")).toBeInTheDocument()
    expect(screen.getByText(/Damaged or unfit · “freezer failed” · Kim, /)).toBeInTheDocument()
  })

  it("shows when a courier parcel was sent, and its tracking link", () => {
    render(
      <PackageRows
        packages={[
          {
            ...pkg,
            deliveredBy: "courier",
            status: "sent_by_courier",
            courier: { sentAt: "2026-12-18T03:00:00.000Z", trackingUrl: "https://track.example.com/1" },
          },
        ]}
      />,
    )
    expect(screen.getByRole("term")).toHaveTextContent("Sent by courier")
    expect(screen.getByRole("link", { name: "Tracking link" })).toHaveAttribute("href", "https://track.example.com/1")
  })
})

describe("PackageRows - 096 bags", () => {
  const bags = {
    ...pkg,
    parcels: [
      {
        parcelId: "b1",
        code: "7K3Q9M",
        seq: 1,
        of: 2,
        zone: "ambient" as const,
        voided: false,
        printedCount: 1,
        custody: "with_driver" as const,
      },
      {
        parcelId: "b2",
        code: "WTMZHX",
        seq: 2,
        of: 2,
        zone: "frozen" as const,
        voided: false,
        printedCount: 2,
        custody: "packed" as const,
      },
      {
        parcelId: "b3",
        code: "R8PWX2",
        seq: 3,
        of: 2,
        zone: "ambient" as const,
        voided: true,
        printedCount: 1,
        custody: "at_shop" as const,
      },
    ],
  }

  it("lists each bag with its label and where it is; a removed bag is struck through", () => {
    render(
      <PackageRows
        packages={[bags]}
      />,
    )
    const table = screen.getByRole("list", { name: "Bags" })
    expect(table).toHaveTextContent("1 of 2")
    expect(table).toHaveTextContent("printed 2×")
    expect(table).toHaveTextContent("With driver")
    expect(table).toHaveTextContent("Removed")
    // Each bag's hand-overs are in the order's activity (104), not under the package.
    expect(screen.queryByText("Packed at the shop")).toBeNull()
  })

  it("highlights the bag a scan opened the order for", () => {
    render(
      <PackageRows
        packages={[bags]}
        highlight={{ parcelId: "b2" }}
      />,
    )
    expect(document.getElementById("parcel-b2")).toHaveAttribute("aria-current", "true")
    expect(document.getElementById("package-f1")).toHaveAttribute("data-highlighted", "true")
  })
})

describe("PackageRows - pilot fix 23, the delivery proof", () => {
  const show = (proof: NonNullable<OrderPackage["arrival"]>["proof"]) =>
    render(
      <PackageRows
        packages={[{ ...pkg, status: "delivered", arrival: { arrivedAt: "2026-11-30T05:12:00Z", source: "driver_proof", recordedBySub: null, note: null, proof } }]}
      />,
    )

  it("shows how it was proved, who and when, and the picture through its signed link", () => {
    show({ method: "photo", imageUrl: "https://signed.example/proof/d1/x.jpg", capturedAt: "2026-11-30T05:12:00Z", driverName: "Sam Rivera", note: "Behind the pot plant" })
    expect(screen.getByText(/Photo at the door · Sam Rivera/)).toBeInTheDocument()
    expect(screen.getByText("Behind the pot plant")).toBeInTheDocument()
    const img = screen.getByAltText("Where the order was left")
    expect(img).toHaveAttribute("src", "https://signed.example/proof/d1/x.jpg")
    expect(screen.getByTestId("delivery-proof-image")).toHaveAttribute("href", "https://signed.example/proof/d1/x.jpg")
  })

  it("a signature reads as one", () => {
    show({ method: "signature", imageUrl: "https://signed.example/s.png", capturedAt: "2026-11-30T05:12:00Z", driverName: null, note: null })
    expect(screen.getByText(/Signed for/)).toBeInTheDocument()
    expect(screen.getByAltText("The customer's signature")).toBeInTheDocument()
  })

  it("no proof recorded shows only the arrival", () => {
    show(null)
    expect(screen.queryByText("Proof")).toBeNull()
  })
})
