// Types for the parts of build.mjs read from TypeScript (128): the ops publish (`@effy/legal-content/published`) and
// this package's tests. build.mjs stays plain JavaScript so legal:gen and legal:check run on bare Node.
import type { LegalDocument } from "../src/types"

export type PublishedAudience = "customer" | "driver"

export interface PublishedDocument {
  slug: string
  title: string
  category: string
  order: number
  version: string
  effectiveDate: string
  body: string
}

/** specs/128-in-app-documents/contracts/published-set.md */
export interface PublishedSet {
  format: 1
  audience: PublishedAudience
  revision: number
  commit: string | null
  documents: PublishedDocument[]
}

/** Every document, its current version first; throws on a manifest or front-matter problem. */
export function buildDocuments(): LegalDocument[]

export function buildPublishedSet(
  audience: PublishedAudience,
  built: readonly Pick<LegalDocument, "slug" | "title" | "category" | "audience" | "order" | "currentVersion" | "effectiveDate" | "body">[],
  options: { revision: number; commit: string | null },
): PublishedSet

export function emitBuiltInSet(audience: PublishedAudience, built: readonly LegalDocument[]): string

export const BUILT_IN_SET_PATHS: Record<PublishedAudience, string>
