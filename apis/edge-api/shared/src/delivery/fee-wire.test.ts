import { describe, expect, it } from "vitest";

import { effyFee, feeLines } from "./engine";
import { feeDTO, storedBreakdown } from "./fee-wire";
import type { Plan } from "./plan";
import type { PricedFee } from "./quote";

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: "plan-1", name: "Spring", kind: "effy", isActive: true, activatedAt: null, baseCents: 300,
  distanceBands: [{ upperKm: 20, addCents: 200 }, { upperKm: null, addCents: 500 }],
  weightBands: [{ upperGrams: 10000, addCents: 100 }],
  freeOverCents: null, smallOrderUnderCents: null, smallOrderFeeCents: 0,
  maxParcelGrams: 0, stepCents: 50, floorCents: 400, capCents: 4000,
  ...over,
});

function priced(p: Plan, basketCents: number): PricedFee {
  const breakdown = effyFee({ km: 12.4, grams: 6200, basketCents, plan: p });
  return { planId: p.id, planName: p.name, breakdown, lines: feeLines(breakdown), totalCents: breakdown.totalCents };
}

describe("feeDTO - what a customer is given", () => {
  it("is lines and a total, as 2-dp strings, and nothing else", () => {
    const dto = feeDTO(priced(plan(), 5400));
    expect(dto).toEqual({ lines: [{ kind: "delivery", amount: "6.00" }], totalAmount: "6.00" });
    expect(Object.keys(dto)).toEqual(["lines", "totalAmount"]);
  });

  it("the free-delivery line is negative, and the lines still sum to the total", () => {
    const dto = feeDTO(priced(plan({ freeOverCents: 5000 }), 5400));
    expect(dto.lines.at(-1)).toEqual({ kind: "free_delivery", amount: "-6.00" });
    expect(dto.totalAmount).toBe("0.00");
  });
});

describe("storedBreakdown - what the order keeps", () => {
  it("names the plan, the inputs and every step, with the same lines the customer saw", () => {
    const fee = priced(plan(), 5400);
    expect(storedBreakdown(fee)).toEqual({
      v: 2, kind: "effy", plan: { id: "plan-1", name: "Spring" },
      inputs: { km: 12.4, grams: 6200, basketCents: 5400 },
      parts: {
        baseCents: 300, distanceCents: 200, distanceBandUpperKm: 20, weightCents: 100, weightBandUpperGrams: 10000,
        parcels: null, rawCents: 600, roundedCents: 600, clamp: null, deliveryCents: 600, freeApplied: false,
        smallOrderCents: 0, totalCents: 600,
      },
      lines: feeDTO(fee).lines,
    });
  });
});
