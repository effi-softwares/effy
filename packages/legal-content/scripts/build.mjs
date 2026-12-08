/** Shared build for legal:gen, legal:check and `make legal-docs`: the website's TS and the apps' published sets (128) from the Markdown. */
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const HERE = dirname(fileURLToPath(import.meta.url))
export const PKG = join(HERE, "..")
export const SRC = join(PKG, "src")
const DOCS = join(SRC, "documents")
const REPO = join(PKG, "..", "..")

export const TS_PATH = join(SRC, "generated", "documents.ts")
// 128: each app's built-in copy of its audience's published set (contracts/published-set.md), read through the same decoder
// as the set published to the media CDN by `make legal-docs`.
export const CUSTOMER_SET_PATH = join(REPO, "apps/customer-mobile/shared/src/commonMain/composeResources/files/legal-documents.json")
export const DRIVER_SET_PATH = join(REPO, "apps/driver-mobile/shared/src/commonMain/composeResources/files/legal-documents.json")
export const BUILT_IN_SET_PATHS = { customer: CUSTOMER_SET_PATH, driver: DRIVER_SET_PATH }
// 128: the Markdown parser's fixtures (the TypeScript parser is tested against them; the Kotlin twin in mobile-kit gets
// an embedded copy, since a Kotlin common test cannot read a file).
export const MARKDOWN_FIXTURES_PATH = join(SRC, "markdown.fixtures.json")
export const MARKDOWN_FIXTURE_KT_PATH = join(REPO, "packages/mobile-kit/commonTest/legal/LegalMarkdownFixture.kt")
export const CONSENT_TS_PATH = join(SRC, "generated", "consent.ts")
export const CONSENT_KT_PATH = join(
  REPO,
  "apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/features/legal/generated/MarketingConsent.kt",
)
const CONSENT_FIELDS = ["version", "heading", "body", "yes", "no", "footnote", "stopOffers", "stopNews"]
// 115: the words for turning on marketing EMAIL.
const EMAIL_CONSENT_FIELDS = ["version", "heading", "body", "yes", "no"]

function readWording(file, fields) {
  const raw = JSON.parse(readFileSync(join(SRC, "consent", file), "utf8"))
  const out = {}
  for (const f of fields) {
    if (typeof raw[f] !== "string" || raw[f].trim() === "") throw new Error(`consent/${file}: '${f}' is missing or empty`)
    out[f] = raw[f]
  }
  return out
}

const identifiers = JSON.parse(readFileSync(join(SRC, "identifiers.json"), "utf8"))
const manifest = JSON.parse(readFileSync(join(SRC, "manifest.json"), "utf8"))

function parseFrontMatter(raw, where) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw)
  if (!m) throw new Error(`${where}: missing front matter`)
  const meta = {}
  for (const line of m[1].split("\n")) {
    const kv = /^([a-zA-Z]+):\s*(.*)$/.exec(line.trim())
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "")
  }
  return { meta, body: m[2].trim() }
}

function substitute(text, where) {
  return text.replace(/\{\{([a-zA-Z]+)\}\}/g, (_, key) => {
    if (!(key in identifiers)) throw new Error(`${where}: unknown identifier token {{${key}}}`)
    return identifiers[key]
  })
}

export function buildDocuments() {
  // Manifest integrity: no stray document dirs.
  const dirs = existsSync(DOCS) ? readdirSync(DOCS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []
  const slugs = new Set(manifest.map((m) => m.slug))
  for (const d of dirs) {
    if (!slugs.has(d)) throw new Error(`Document directory '${d}' is not listed in manifest.json`)
  }

  const built = []
  for (const entry of manifest) {
    if (!["customer", "driver"].includes(entry.audience)) throw new Error(`manifest.json: '${entry.slug}' has no audience (customer | driver)`)
    const dir = join(DOCS, entry.slug)
    if (!existsSync(dir)) throw new Error(`Missing document directory for slug '${entry.slug}'`)
    const versionFiles = readdirSync(dir)
      .filter((f) => /^v\d+\.md$/.test(f))
      .sort((a, b) => parseInt(b.slice(1)) - parseInt(a.slice(1)))
    if (versionFiles.length === 0) throw new Error(`No version files (vN.md) for '${entry.slug}'`)

    const versions = versionFiles.map((f) => {
      const where = `${entry.slug}/${f}`
      const { meta, body } = parseFrontMatter(readFileSync(join(dir, f), "utf8"), where)
      for (const req of ["title", "version", "effectiveDate", "status"]) {
        if (!meta[req]) throw new Error(`${where}: front matter missing '${req}'`)
      }
      return { ...meta, body: substitute(body, where) }
    })
    const current = versions.find((v) => v.status === "current")
    if (!current) throw new Error(`${entry.slug}: no version with status: current`)

    built.push({
      slug: entry.slug,
      title: current.title,
      category: entry.category,
      audience: entry.audience,
      order: entry.order,
      currentVersion: current.version,
      effectiveDate: current.effectiveDate,
      body: current.body,
      versions: versions.map((v) => ({ version: v.version, effectiveDate: v.effectiveDate, status: v.status, body: v.body })),
    })
  }
  built.sort((a, b) => a.order - b.order)
  return built
}

export function emitTs(built) {
  const header = `// GENERATED by scripts/gen.mjs - DO NOT EDIT. Run: pnpm --filter @effy/legal-content legal:gen\n// Canonical source: packages/legal-content/src/documents/*/v*.md\nimport type { LegalDocument } from "../types"\n\n`
  return header + `export const documents: LegalDocument[] = ${JSON.stringify(built, null, 2)}\n`
}

/**
 * 128 - one audience's published set (specs/128-in-app-documents/contracts/published-set.md): the CURRENT version of
 * each of its documents, in list order. The ONE builder - `legal:gen` writes it into each app (revision 0) and
 * `make legal-docs` publishes it to the media CDN (a real revision and commit).
 */
export function buildPublishedSet(audience, built, { revision, commit }) {
  if (!["customer", "driver"].includes(audience)) throw new Error(`buildPublishedSet: unknown audience '${audience}'`)
  const documents = built
    .filter((d) => d.audience === audience)
    .sort((a, b) => a.order - b.order)
    .map((d) => ({
      slug: d.slug,
      title: d.title,
      category: d.category,
      order: d.order,
      version: d.currentVersion,
      effectiveDate: d.effectiveDate,
      body: d.body,
    }))
  if (documents.length === 0) throw new Error(`buildPublishedSet: no ${audience} documents`)
  return { format: 1, audience, revision, commit, documents }
}

/** The copy built into an app: revision 0, no commit - any published set is newer. */
export function emitBuiltInSet(audience, built) {
  return JSON.stringify(buildPublishedSet(audience, built, { revision: 0, commit: null }), null, 2) + "\n"
}

/** The parser fixtures, embedded for mobile-kit's Kotlin tests (121's AppUpdateFixture.kt pattern). */
export function emitMarkdownFixtureKotlin() {
  const json = readFileSync(MARKDOWN_FIXTURES_PATH, "utf8")
  if (json.includes('"""')) throw new Error("markdown.fixtures.json may not contain three double quotes in a row")
  return `// GENERATED by packages/legal-content/scripts/gen.mjs - DO NOT EDIT.
// Source: packages/legal-content/src/markdown.fixtures.json (legal:check fails a copy that differs).
package com.effyshopping.mobile.kit.legal

/** The Markdown parser's fixtures, shared with the TypeScript parser (128). Embedded: commonTest cannot read a file. */
internal const val LEGAL_MARKDOWN_FIXTURE: String = """
${json.replace(/\$/g, "${'$'}")}"""
`
}

/** 111 - Effy's marketing consent wording (src/consent/marketing.json): every field present and non-empty. */
export function buildConsent() {
  return { marketing: readWording("marketing.json", CONSENT_FIELDS), email: readWording("marketing-email.json", EMAIL_CONSENT_FIELDS) }
}

export function emitConsentTs(c) {
  return `// GENERATED by scripts/gen.mjs - DO NOT EDIT. Run: pnpm --filter @effy/legal-content legal:gen
// Canonical sources: packages/legal-content/src/consent/marketing.json, marketing-email.json

/** Effy's own words for the marketing ask (111). A change is a new \`version\`. */
export const MARKETING_CONSENT = ${JSON.stringify(c.marketing, null, 2)} as const

export type MarketingConsentWording = typeof MARKETING_CONSENT

/** Effy's own words for turning on marketing email (115). A change is a new \`version\`. */
export const MARKETING_EMAIL_CONSENT = ${JSON.stringify(c.email, null, 2)} as const

export type MarketingEmailConsentWording = typeof MARKETING_EMAIL_CONSENT
`
}

export function emitConsentKotlin(c) {
  const esc = (s) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$")
  const props = CONSENT_FIELDS.map((f) => `    const val ${f} = "${esc(c.marketing[f])}"`).join("\n")
  const emailProps = EMAIL_CONSENT_FIELDS.map((f) => `    const val ${f} = "${esc(c.email[f])}"`).join("\n")
  return `// GENERATED by packages/legal-content/scripts/gen.mjs - DO NOT EDIT.
// Canonical sources: packages/legal-content/src/consent/marketing.json, marketing-email.json
package com.effyshopping.customer.mobile.features.legal.generated

/** Effy's own words for the marketing ask (111). A change is a new \`version\`. */
object MarketingConsent {
${props}
}

/** Effy's own words for turning on marketing email (115). A change is a new \`version\`. */
object MarketingEmailConsent {
${emailProps}
}
`
}

export const requiredSlugs = manifest.map((m) => m.slug)
