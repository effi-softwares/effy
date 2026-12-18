import { describe, expect, it } from "vitest"

import { LOCATION_HELP, LOCATION_OUTSIDE, locationText, parseLocation } from "./location"

describe("a warehouse's location (134)", () => {
  it("reads a pasted pair, with or without a comma", () => {
    expect(parseLocation("-37.8136, 144.9631")).toEqual({ ok: true, value: { latitude: "-37.813600", longitude: "144.963100" } })
    expect(parseLocation(" -37.8136 144.9631 ")).toEqual({ ok: true, value: { latitude: "-37.813600", longitude: "144.963100" } })
  })

  it("is no location when empty", () => {
    expect(parseLocation("  ")).toEqual({ ok: true, value: null })
  })

  it("asks for the pair when it is not one", () => {
    expect(parseLocation("Fitzroy")).toEqual({ ok: false, error: LOCATION_HELP })
    expect(parseLocation("-37.8136")).toEqual({ ok: false, error: LOCATION_HELP })
  })

  it("catches the two numbers swapped", () => {
    expect(parseLocation("144.9631, -37.8136")).toEqual({ ok: false, error: LOCATION_OUTSIDE })
  })

  it("shows a saved point without trailing zeros", () => {
    expect(locationText({ latitude: "-37.813600", longitude: "144.963100" })).toBe("-37.8136, 144.9631")
    expect(locationText(null)).toBe("")
  })
})

describe("the location refusals, in the console's words", async () => {
  const { shopMutationError } = await import("./errorText")
  const refused = (status: number, code: string) => ({ kind: "conflict", status, type: `https://effyshopping.com/problems/${code}` })

  it("names each refusal", () => {
    expect(shopMutationError(refused(409, "location_required"))).toBe("Add the warehouse's location before activating it")
    expect(shopMutationError(refused(422, "location_required_while_active"))).toBe(
      "An active warehouse needs its location - suspend it first to clear it",
    )
    expect(shopMutationError(refused(422, "location_out_of_range"))).toBe(LOCATION_OUTSIDE)
  })
})
