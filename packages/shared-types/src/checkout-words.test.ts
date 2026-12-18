import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { ITEM_UNAVAILABLE_MESSAGE } from "./checkout"

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = JSON.parse(readFileSync(resolve(here, "checkout-words.fixtures.json"), "utf8")) as { itemUnavailable: string }

describe("checkout words (114, 133)", () => {
  it("the fixture is the constant", () => {
    expect(ITEM_UNAVAILABLE_MESSAGE).toBe(fixtures.itemUnavailable)
  })

  it("the customer app embeds the same fixture, and says the same words", () => {
    const app = resolve(here, "../../../apps/customer-mobile/shared/src")
    const kt = readFileSync(resolve(app, "commonTest/kotlin/com/effyshopping/customer/mobile/features/checkout/CheckoutWordsFixture.kt"), "utf8")
    expect(JSON.parse(kt.slice(kt.indexOf('"""') + 3, kt.lastIndexOf('"""')))).toEqual(fixtures)
    const words = readFileSync(resolve(app, "commonMain/kotlin/com/effyshopping/customer/mobile/features/checkout/presentation/CheckoutWords.kt"), "utf8")
    const value = (name: string) => new RegExp(`const val ${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(words)?.[1]
    expect({ itemUnavailable: value("ITEM_UNAVAILABLE") }).toEqual(fixtures)
  })
})
