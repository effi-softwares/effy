/** The content model for Effy's legal and informational documents (not a DB schema). */

export type DocumentSlug =
  | "privacy-policy"
  | "terms-of-service"
  | "refunds-returns"
  | "delivery-policy"
  | "promotions-terms"
  | "food-safety-allergens"
  | "cookies-tracking"
  | "acceptable-use"
  | "eula"
  | "about"
  | "driver-privacy"
  | "driver-terms"
  | "driver-handbook"

/**
 * `legal` = an agreement/notice; `info` = informational (about, acknowledgements); `guide` = how to do the work (the driver
 * handbook), served at its own address, never under /legal.
 */
export type DocumentCategory = "legal" | "info" | "guide"

/**
 * Who a document is written for. `customer` documents are the storefront's and the customer app's (the generated Kotlin
 * carries only these); `driver` documents are linked from the driver app and published on the website for the stores.
 */
export type DocumentAudience = "customer" | "driver"

export interface DocumentVersion {
  version: string // v1, v2, …
  effectiveDate: string // ISO date (yyyy-mm-dd)
  status: "current" | "superseded"
  /** The raw Markdown body (constrained subset - see markdown.ts) with identifiers already substituted. */
  body: string
}

export interface LegalDocument {
  slug: DocumentSlug
  title: string
  category: DocumentCategory
  audience: DocumentAudience
  order: number
  currentVersion: string
  effectiveDate: string
  body: string // current version body
  versions: DocumentVersion[] // newest first, includes current
}

/** Constrained Markdown subset, parsed once and rendered on web and mobile. */

export interface InlineRun {
  text: string
  bold?: boolean
  italic?: boolean
  href?: string
}

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; runs: InlineRun[] }
  | { kind: "paragraph"; runs: InlineRun[] }
  | { kind: "list"; ordered: boolean; items: InlineRun[][] }
  | { kind: "table"; header: InlineRun[][]; rows: InlineRun[][][] }
