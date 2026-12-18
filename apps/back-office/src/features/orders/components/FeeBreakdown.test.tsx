import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { DeliveryFeeBreakdownDTO } from "@effy/shared-types"

import { FeeBreakdown } from "./FeeBreakdown"

const stored: DeliveryFeeBreakdownDTO = {
  v: 2,
  kind: "effy",
  plan: { id: "p1", name: "Spring 2026" },
  inputs: { km: 12.4, grams: 6200, basketCents: 1500 },
  parts: {
    baseCents: 300,
    distanceCents: 200,
    distanceBandUpperKm: 20,
    weightCents: 150,
    weightBandUpperGrams: 15000,
    parcels: null,
    rawCents: 650,
    roundedCents: 650,
    clamp: null,
    deliveryCents: 650,
    freeApplied: false,
    smallOrderCents: 300,
    totalCents: 950,
  },
  lines: [
    { kind: "delivery", amount: "6.50" },
    { kind: "small_order", amount: "3.00" },
  ],
}

describe("How the delivery fee was built (077 FR-037, 133 F2/F3)", () => {
  it("names the plan, every step with its band, and the lines the customer was shown", () => {
    render(<FeeBreakdown breakdown={stored} />)
    expect(screen.getByText("Priced by Spring 2026 when the order was placed.")).toBeInTheDocument()
    expect(screen.getByText("12.4 km - the band up to 20 km")).toBeInTheDocument()
    expect(screen.getByText("6.2 kg - the band up to 15 kg")).toBeInTheDocument()
    expect(screen.getByText("the basket was AUD 15.00")).toBeInTheDocument()
    expect(screen.getByText("AUD 9.50")).toBeInTheDocument()
    // 133: no window, no surcharge.
    expect(screen.queryByText(/surcharge/i)).toBeNull()
  })

  it("prices a courier order parcel by parcel", () => {
    render(
      <FeeBreakdown
        breakdown={{
          ...stored,
          kind: "courier",
          inputs: { km: null, grams: 9000, basketCents: 4000 },
          parts: {
            ...stored.parts,
            distanceCents: 0,
            distanceBandUpperKm: null,
            parcels: [
              { share: 1, grams: 4500, baseCents: 600, weightCents: 100, weightBandUpperGrams: 5000 },
              { share: 1, grams: 4500, baseCents: 600, weightCents: 100, weightBandUpperGrams: 5000 },
            ],
            rawCents: 1400,
            roundedCents: 1400,
            deliveryCents: 1400,
            smallOrderCents: 0,
            totalCents: 1400,
          },
          lines: [{ kind: "courier", amount: "14.00" }],
        }}
      />,
    )
    expect(screen.getByText("Parcel 1")).toBeInTheDocument()
    expect(screen.getByText("Parcel 2 weight")).toBeInTheDocument()
    expect(screen.getAllByText("4.5 kg - the band up to 5 kg")).toHaveLength(2)
    expect(screen.getByText("Courier delivery")).toBeInTheDocument()
    expect(screen.queryByText("Distance")).toBeNull()
  })

  it("says when the free-delivery amount was reached", () => {
    render(
      <FeeBreakdown
        breakdown={{
          ...stored,
          parts: { ...stored.parts, freeApplied: true, deliveryCents: 0, smallOrderCents: 0, totalCents: 0 },
          lines: [
            { kind: "delivery", amount: "6.50" },
            { kind: "free_delivery", amount: "-6.50" },
          ],
        }}
      />,
    )
    expect(screen.getByText(/reached the free-delivery amount/)).toBeInTheDocument()
    expect(screen.getByText("AUD −6.50")).toBeInTheDocument()
  })
})
