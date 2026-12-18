import type { FeePlanInput, FeePlanKind, FeePlanDTO } from "@effy/shared-types"

export interface PlanDraft {
  name: string
  baseAmount: string
  distanceBands: { upperKm: string; addAmount: string }[]
  weightBands: { upperKg: string; addAmount: string }[]
  freeOverAmount: string
  smallOrderUnderAmount: string
  smallOrderFeeAmount: string
  /** Courier only: the heaviest parcel, in kg. */
  maxParcelKg: string
  roundingStepAmount: string
  floorAmount: string
  capAmount: string
}

export function emptyDraft(kind: FeePlanKind): PlanDraft {
  return {
    name: "",
    baseAmount: kind === "courier" ? "" : "0.00",
    distanceBands: kind === "courier" ? [] : [{ upperKm: "", addAmount: "" }],
    weightBands: [{ upperKg: "", addAmount: "0.00" }],
    freeOverAmount: "",
    smallOrderUnderAmount: "",
    smallOrderFeeAmount: "",
    maxParcelKg: kind === "courier" ? "22" : "",
    roundingStepAmount: "0.50",
    floorAmount: "",
    capAmount: "",
  }
}

export function draftFrom(p: FeePlanDTO, copy: boolean): PlanDraft {
  return {
    name: copy ? `${p.name} (copy)` : p.name,
    baseAmount: p.baseAmount,
    distanceBands: p.distanceBands.map((b) => ({
      upperKm: b.upperKm === null ? "" : String(Number(b.upperKm)),
      addAmount: b.addAmount,
    })),
    weightBands: p.weightBands.map((b) => ({ upperKg: String(b.upperGrams / 1000), addAmount: b.addAmount })),
    freeOverAmount: p.freeOverAmount ?? "",
    smallOrderUnderAmount: p.smallOrderUnderAmount ?? "",
    smallOrderFeeAmount: p.smallOrderFeeAmount ?? "",
    maxParcelKg: p.maxParcelGrams === null ? "" : String(p.maxParcelGrams / 1000),
    roundingStepAmount: p.roundingStepAmount,
    floorAmount: p.floorAmount,
    capAmount: p.capAmount,
  }
}

const blankToNull = (s: string) => (s.trim() === "" ? null : s.trim())

export function toInput(kind: FeePlanKind, d: PlanDraft): FeePlanInput {
  const distance = d.distanceBands
    .filter((b) => b.upperKm.trim() !== "" || b.addAmount.trim() !== "")
    .map((b) => ({ upperKm: blankToNull(b.upperKm), addAmount: b.addAmount.trim() }))
  const open = distance.filter((b) => b.upperKm === null)
  return {
    kind,
    name: d.name.trim(),
    baseAmount: d.baseAmount.trim() || "0.00",
    distanceBands: [...distance.filter((b) => b.upperKm !== null), ...open],
    weightBands: d.weightBands
      .filter((b) => b.upperKg.trim() !== "" || b.addAmount.trim() !== "")
      .map((b) => ({ upperGrams: Math.round(Number(b.upperKg) * 1000), addAmount: b.addAmount.trim() })),
    freeOverAmount: blankToNull(d.freeOverAmount),
    smallOrderUnderAmount: kind === "effy" ? blankToNull(d.smallOrderUnderAmount) : null,
    smallOrderFeeAmount: kind === "effy" ? blankToNull(d.smallOrderFeeAmount) : null,
    maxParcelGrams: kind === "courier" && d.maxParcelKg.trim() !== "" ? Math.round(Number(d.maxParcelKg) * 1000) : null,
    roundingStepAmount: d.roundingStepAmount.trim(),
    floorAmount: d.floorAmount.trim(),
    capAmount: d.capAmount.trim(),
  }
}
