import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { DeliveryQuoteDTO } from "@effy/shared-types"

import { chosenFee } from "@/lib/delivery-choice"

import { DeliveryFeeLines } from "./DeliveryFeeLines"

/**
 * The website and the app show the same delivery lines for one quote: the quote literal from the app's
 * `DeliveryWireContractTest.kt`, rendered here and compared with the strings the app's
 * `DeliveryFeeParityTest` asserts.
 */
const kotlin = readFileSync(
  resolve(__dirname, "../../../customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile/features/checkout/DeliveryWireContractTest.kt"),
  "utf8",
)
const wire = (name: string) =>
  JSON.parse(new RegExp(`const val ${name} =\\s*"""([^]*?)"""`).exec(kotlin)![1]!) as DeliveryQuoteDTO
const quote = wire("DELIVERY_QUOTE_WIRE")
const courierQuote = wire("DELIVERY_QUOTE_COURIER_WIRE")

/** What the app shows, as `DeliveryFeeParityTest.kt` writes it. */
export const EXPECTED = {
  effy: ["Delivery: $6.00"],
  courier: ["Courier delivery: $23.00"],
}

function shown(fee: NonNullable<ReturnType<typeof chosenFee>>): string[] {
  const { container } = render(<dl><DeliveryFeeLines fee={fee} currency="AUD" /></dl>)
  return Array.from(container.querySelectorAll("dl > div")).map((row) => {
    const [dt, dd] = Array.from(row.children)
    return `${dt!.textContent}: ${dd!.textContent}`
  })
}

describe("P25 - the same lines on the web as in the app", () => {
  it("Effy's one fee, whichever day (133: no surcharge)", () => {
    expect(shown(chosenFee(quote)!)).toEqual(EXPECTED.effy)
  })

  it("a courier order's one line", () => {
    expect(shown(chosenFee(courierQuote)!)).toEqual(EXPECTED.courier)
  })
})
