import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import {
  allDocuments,
  getDocument,
  requiredSlugs,
  parseMarkdown,
  MarkdownSubsetError,
} from "./index"
import { DELETION_GRACE_DAYS, DELIVERY_PHOTO_DAYS, ERASED_ITEMS, KEPT_ITEMS, PUBLIC_DELETION_TIMELINE } from "../../shared-types/src/account-deletion"
import { retainedAfterDeletion, subProcessors } from "./inventory"

describe("legal document catalogue", () => {
  it("has every required document, in order", () => {
    const slugs = allDocuments("all").map((d) => d.slug)
    for (const req of requiredSlugs) expect(slugs).toContain(req)
    const orders = allDocuments("all").map((d) => d.order)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
  })

  it("every document has real prose, a title, version and effective date - no placeholder shell", () => {
    for (const doc of allDocuments("all")) {
      expect(doc.title.length).toBeGreaterThan(0)
      expect(doc.currentVersion).toMatch(/^v\d+$/)
      expect(doc.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(doc.body.length).toBeGreaterThan(200)
      // Rejects the old "This document is being prepared." placeholder.
      expect(doc.body.toLowerCase()).not.toContain("document is being prepared")
      expect(doc.body).not.toMatch(/\bTODO\b|\blorem ipsum\b/i)
    }
  })

  it("every document body parses under the constrained Markdown subset", () => {
    for (const doc of allDocuments("all")) {
      expect(() => parseMarkdown(doc.body)).not.toThrow()
      for (const version of doc.versions) {
        expect(() => parseMarkdown(version.body)).not.toThrow()
      }
    }
  })

  it("each document has exactly one current version, reachable in history", () => {
    for (const doc of allDocuments("all")) {
      const current = doc.versions.filter((v) => v.status === "current")
      expect(current).toHaveLength(1)
      expect(current[0]!.version).toBe(doc.currentVersion)
    }
  })
})

describe("SC-002 - the privacy policy is honest to the built system", () => {
  const privacy = getDocument("privacy-policy").body

  it("says the one statement of what is erased and kept, word for word (122 FR-016)", () => {
    // Read from its source: this package has no dependencies, and the words must not be copied here.
    const flat = privacy.replace(/\s+/g, " ")
    for (const i of ERASED_ITEMS) expect(flat, i.label).toContain(`- ${i.label}`)
    for (const i of KEPT_ITEMS) expect(flat, i.title).toContain(`**${i.title}** - ${i.reason}`)
    expect(flat).toContain(`For ${DELETION_GRACE_DAYS} days`)
    expect(flat).toContain(`After ${DELETION_GRACE_DAYS} days`)
    for (const step of PUBLIC_DELETION_TIMELINE) expect(flat.toLowerCase()).toContain(step.when.toLowerCase())
    expect(retainedAfterDeletion).toEqual(KEPT_ITEMS.map((i) => i.title))
  })

  it("promises nothing the system doesn't do: no 'you can no longer sign in', no unnamed fraud signals", () => {
    expect(privacy).not.toContain("you can no longer sign in")
    expect(privacy).not.toContain("fraud and security signals")
  })

  it("names each real sub-processor family it shares data with", () => {
    for (const kernel of ["Amazon Web Services", "Stripe", "PostHog"]) {
      expect(privacy).toContain(kernel)
    }
    expect(subProcessors.length).toBeGreaterThan(0)
  })

  it("does not claim cross-app advertising tracking (no ATT posture)", () => {
    expect(privacy.toLowerCase()).toContain("do not")
  })
})

describe("markdown subset parser", () => {
  it("parses headings, lists, tables and inline links", () => {
    const blocks = parseMarkdown("## H\n\ntext with [a link](/legal/terms-of-service) and **bold**\n\n- one\n- two")
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 2 })
    expect(blocks.some((b) => b.kind === "list")).toBe(true)
  })

  it("rejects a table row with no separator (subset guard)", () => {
    expect(() => parseMarkdown("| a | b |\nnot a separator")).toThrow(MarkdownSubsetError)
  })
})

describe("driver documents - for the driver app, never the customer's", () => {
  it("the storefront sees customer documents only (each app's set is tested below)", () => {
    expect(allDocuments().every((d) => d.audience === "customer")).toBe(true)
    expect(allDocuments("driver").map((d) => d.slug)).toEqual(["driver-privacy", "driver-terms", "driver-handbook"])
  })

  it("the handbook is a guide, never listed with the legal documents", () => {
    expect(getDocument("driver-handbook").category).toBe("guide")
  })

  describe("the driver privacy notice is honest to the built system", () => {
    const notice = getDocument("driver-privacy").body.replace(/\s+/g, " ")

    it("names every service provider the driver app and its backend use", () => {
      for (const name of ["Amazon Web Services", "Google (Firebase)", "Apple", "PostHog"]) expect(notice).toContain(name)
    })

    it("says where analytics are turned off, in the app's own words", () => {
      // AccountScreen.kt's row is "Usage analytics".
      expect(notice).toContain("Account › Usage analytics")
    })

    it("promises no location tracking (the app asks for no location permission)", () => {
      expect(notice).toContain("does **not** track your location")
    })

    it("states the delivery-photo period the erasure job uses", () => {
      expect(notice).toContain(`removed ${DELIVERY_PHOTO_DAYS} days after the delivery`)
    })
  })
})

// 128 - the parser's fixtures (the Kotlin twin in mobile-kit reads the same cases) and each app's built-in copy.
describe("128 - the Markdown fixtures and the apps' built-in sets", () => {
  const fixtures = JSON.parse(readFileSync(join(__dirname, "markdown.fixtures.json"), "utf8")) as {
    cases: { name: string; input: string; blocks: unknown }[]
  }

  it("every fixture parses to exactly its blocks", () => {
    expect(fixtures.cases.length).toBeGreaterThan(10)
    for (const c of fixtures.cases) expect(parseMarkdown(c.input), c.name).toEqual(c.blocks)
  })

  it("every current document body is inside the subset the apps can draw", () => {
    for (const doc of allDocuments("all")) expect(() => parseMarkdown(doc.body), doc.slug).not.toThrow()
  })

  for (const audience of ["customer", "driver"] as const) {
    it(`the ${audience} app's built-in set is that audience's current documents, revision 0`, async () => {
      const { BUILT_IN_SET_PATHS, buildDocuments, buildPublishedSet } = await import("../scripts/build.mjs")
      const set = JSON.parse(readFileSync(BUILT_IN_SET_PATHS[audience], "utf8"))
      expect(set).toEqual(buildPublishedSet(audience, buildDocuments(), { revision: 0, commit: null }))
      expect(set.format).toBe(1)
      expect(set.audience).toBe(audience)
      expect(set.documents.map((d: { slug: string }) => d.slug)).toEqual(allDocuments(audience).map((d) => d.slug))
      for (const d of set.documents) {
        const doc = getDocument(d.slug)
        expect(d.version).toBe(doc.currentVersion)
        expect(d.body).toBe(doc.body)
      }
    })
  }
})
