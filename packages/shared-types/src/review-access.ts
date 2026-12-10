/**
 * Store reviewer access (129, constitution v4.4.0): the four review accounts, the limits, and the DTOs of back-office ›
 * Settings › Review access. ⚠ The four addresses are approved by the operator (2026-12-09) for these accounts ONLY and are
 * written nowhere else (`review-addresses.guard.test.ts`). No Kotlin twin: neither app learns that review accounts exist.
 */

export type ReviewStore = "apple" | "google"
export type ReviewAudience = "customer" | "driver"

export const REVIEW_ACCOUNTS = [
  { slot: "apple-customer", address: "hello+review-apple@effyshopping.com", audience: "customer", store: "apple" },
  { slot: "google-customer", address: "hello+review-google@effyshopping.com", audience: "customer", store: "google" },
  { slot: "apple-driver", address: "hello+driver-apple@effyshopping.com", audience: "driver", store: "apple" },
  { slot: "google-driver", address: "hello+driver-google@effyshopping.com", audience: "driver", store: "google" },
] as const satisfies readonly { slot: string; address: string; audience: ReviewAudience; store: ReviewStore }[]

export type ReviewSlot = (typeof REVIEW_ACCOUNTS)[number]["slot"]
export type ReviewAccount = (typeof REVIEW_ACCOUNTS)[number]

export function reviewAccount(slot: string): ReviewAccount | null {
  return REVIEW_ACCOUNTS.find((a) => a.slot === slot) ?? null
}

export function isReviewSlot(value: unknown): value is ReviewSlot {
  return typeof value === "string" && REVIEW_ACCOUNTS.some((a) => a.slot === value)
}

/** The other audience's slot for the same store: a review driver's demo orders belong to this customer. */
export function sameStoreSlot(slot: ReviewSlot, audience: ReviewAudience): ReviewSlot {
  const store = reviewAccount(slot)!.store
  return REVIEW_ACCOUNTS.find((a) => a.store === store && a.audience === audience)!.slot
}

/** A review customer's balance is topped up to this (A$1,000 at 1 c a point). "Points low" below half of it. */
export const REVIEW_POINTS_TARGET = 100_000
/** A review order is cancelled, points returned, this long after it was placed. */
export const REVIEW_ORDER_HOURS = 24
/** At most this many review phones (129 A, constitution v4.5.0) are registered at once; the setup code refuses past it. */
export const REVIEW_PHONES_MAX = 10
/** A review phone's name: "Review phone 1", "Review phone 2", … (the lowest number no live phone has). */
export const REVIEW_PHONE_NAME = "Review phone"
/** Review access's end is at most this many days after today, on Effy's clock. */
export const REVIEW_ACCESS_MAX_DAYS = 30
/** The page warns when review access ends within this many days. */
export const REVIEW_ACCESS_WARN_DAYS = 3
/** A demo set nobody has touched for this long is replaced. */
export const REVIEW_DEMO_IDLE_HOURS = 12
/** Proof photos on demo work are deleted this long after they were taken. */
export const REVIEW_DEMO_PHOTO_DAYS = 7
/** Code sign-ins and review orders shown on the page (`StaticTable`, capped). */
export const REVIEW_LIST_CAP = 50

/** The one review-only sentence a customer can read: 409 `review_points_only`'s detail. */
export const REVIEW_POINTS_ONLY_SENTENCE =
  "This account pays with points only, and the basket costs more than its points. Remove some items to continue."

/** Demo content a reviewer sees. */
export const DEMO_SHOP_NAME = "Effy Demo Pantry"
export const DEMO_RECIPIENTS = [
  { name: "Demo recipient 1", line1: "1 Demo Street", note: "Leave at the door." },
  { name: "Demo recipient 2", line1: "2 Demo Street", note: null },
  { name: "Demo recipient 3", line1: "3 Demo Street", note: null },
] as const

// ── Back-office DTOs (contracts/review-access-api.md) ─────────────────────────────────────────────────────────

export interface ReviewAccountChecks {
  exists: boolean
  marked: boolean
  /** Customers. */
  notClosing?: boolean
  savedAddress?: boolean
  pointsAtTarget?: boolean
  /** Drivers. */
  codeSet?: boolean
  codeSetAt?: string | null
  /** Drivers; meaningful only while review access is on. */
  demoWorkOpen?: boolean
}

export interface ReviewAccountRow {
  slot: ReviewSlot
  address: string
  audience: ReviewAudience
  store: ReviewStore
  account: { id: string; name: string } | null
  marked: boolean
  ready: boolean
  checks: ReviewAccountChecks
}

export interface ReviewAccessView {
  on: boolean
  /** ISO 8601; null when off. */
  endsAt: string | null
  endsSoon: boolean
  turnedOnBy: string | null
  lastUpkeepAt: string | null
  /** Whether the reader may change anything (an Administrator). */
  mayEdit: boolean
  /** Always four, in `REVIEW_ACCOUNTS` order. */
  accounts: ReviewAccountRow[]
  /** The review setup code (129 A): a store reviewer makes their own phone a review Effy phone with it. Never the code. */
  phoneCode: ReviewPhoneCodeState
}

export interface ReviewPhoneCodeState {
  set: boolean
  setAt: string | null
  /** Review phones registered now (at most `REVIEW_PHONES_MAX`). */
  phones: number
}

export interface ReviewSignInRow {
  slot: ReviewSlot
  at: string
  app: "driver"
}

export interface ReviewOrderRow {
  orderId: string
  orderNumber: string
  slot: ReviewSlot
  placedAt: string
  total: string
  state: "placed" | "cancelled"
  cancelsAt: string | null
}

export interface ReviewCapped<T> {
  items: T[]
  capped: boolean
}

export type ReviewAccessRequest = { on: true; endsOn: string } | { on: false }

/** The first missing check, in the order the page states it; null when ready. */
export type ReviewNotReady =
  | "no_account"
  | "not_marked"
  | "closing"
  | "no_saved_address"
  | "points_low"
  | "no_code"
  | "no_demo_work"

export function firstMissing(row: Pick<ReviewAccountRow, "audience" | "checks">, accessOn: boolean): ReviewNotReady | null {
  const c = row.checks
  if (!c.exists) return "no_account"
  if (!c.marked) return "not_marked"
  if (row.audience === "customer") {
    if (c.notClosing === false) return "closing"
    if (c.savedAddress === false) return "no_saved_address"
    if (c.pointsAtTarget === false) return "points_low"
    return null
  }
  if (c.codeSet === false) return "no_code"
  if (accessOn && c.demoWorkOpen === false) return "no_demo_work"
  return null
}

export const REVIEW_NOT_READY_WORDS: Record<ReviewNotReady, string> = {
  no_account: "No account at this address",
  not_marked: "Not marked",
  closing: "Closing",
  no_saved_address: "No saved demo address",
  points_low: "Points low",
  no_code: "No code",
  no_demo_work: "No demo work yet",
}
