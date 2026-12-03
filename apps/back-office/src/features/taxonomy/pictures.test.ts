import { describe, expect, it } from "vitest"

import type { TaxonomyCategoryDTO } from "@effy/shared-types"

import { cornersClear, fileProblem, keyOfFileName, matchPictureFiles, pixelProblem } from "./pictures"

function cat(id: string, parentId: string | null, over: Partial<TaxonomyCategoryDTO> = {}): TaxonomyCategoryDTO {
  return {
    id,
    parentId,
    key: id,
    name: id.toUpperCase(),
    position: 0,
    status: "active",
    icon: null,
    imageKey: null,
    imageUrl: null,
    synonyms: [],
    defaults: { storage: null, gstStatus: null, ageRestricted: null },
    resolved: null,
    productCount: 0,
    placementCount: 0,
    ...over,
  }
}

const file = (name: string, type = "image/png", size = 1000) => new File([new Uint8Array(size)], name, { type })

describe("127 - category pictures", () => {
  it("a file's name is its category's key", () => {
    expect(keyOfFileName("bakery.png")).toBe("bakery")
    expect(keyOfFileName("Fresh Fruit.webp")).toBe("fresh-fruit")
    expect(keyOfFileName("red_wine.PNG")).toBe("red-wine")
    expect(keyOfFileName("no-extension")).toBe("no-extension")
  })

  it("matches active categories only, with their path, and flags a second file for one category", () => {
    const categories = [cat("bakery", null), cat("bread", "bakery"), cat("old", null, { status: "retired" })]
    const rows = matchPictureFiles([file("bread.png"), file("old.png"), file("nothing.png"), file("Bread.webp", "image/webp")], categories)
    expect(rows.map((r) => [r.key, r.category?.id ?? null, r.path, r.duplicate])).toEqual([
      ["bread", "bread", "BAKERY › BREAD", false],
      ["old", null, "", false],
      ["nothing", null, "", false],
      ["bread", "bread", "BAKERY › BREAD", true],
    ])
  })

  it("PNG or WebP up to 10 MB", () => {
    expect(fileProblem({ type: "image/png", size: 10 })).toBeNull()
    expect(fileProblem({ type: "image/webp", size: 10 })).toBeNull()
    expect(fileProblem({ type: "image/jpeg", size: 10 })).toBe("type")
    expect(fileProblem({ type: "image/png", size: 11 * 1024 * 1024 })).toBe("large")
  })

  it("at least 512 px on the longer side, and clear corners", () => {
    expect(pixelProblem({ width: 1024, height: 1024, clearCorners: true })).toBeNull()
    expect(pixelProblem({ width: 512, height: 200, clearCorners: true })).toBeNull()
    expect(pixelProblem({ width: 500, height: 500, clearCorners: true })).toBe("small")
    expect(pixelProblem({ width: 1024, height: 1024, clearCorners: false })).toBe("opaque")
  })

  it("corners are clear only when every sampled alpha is near zero", () => {
    expect(cornersClear([0, 0, 3, 24])).toBe(true)
    expect(cornersClear([0, 0, 255])).toBe(false)
    expect(cornersClear([])).toBe(true)
  })
})
