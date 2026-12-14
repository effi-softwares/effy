/**
 * Store reviewer access (129, constitution v4.4.0; amendment B, v4.6.0): TWO review sets - one for App Store review, one for
 * Google Play review - that never meet. Each set has a customer, two drivers, its own demo shop, vans, phone setup code,
 * review phones and switch. ⚠ The six addresses are approved by the operator (2026-12-12) for these accounts ONLY and are
 * written nowhere else (`review-addresses.guard.test.ts`). ⚠ Every word a reviewer can read here - a person, a shop, a
 * street, a phone - is an ordinary name: never "review", "demo", "test" or a store's name (`review-access.test.ts`). No
 * Kotlin twin: neither app learns that review accounts exist.
 */

/** A review set: internal keys, never shown to a reviewer. */
export type ReviewSet = "apple" | "google"
export const REVIEW_SET_KEYS = ["apple", "google"] as const satisfies readonly ReviewSet[]
export type ReviewAudience = "customer" | "driver"

export function isReviewSet(value: unknown): value is ReviewSet {
  return value === "apple" || value === "google"
}

export interface ReviewRecipient {
  name: string
  line1: string
  note: string | null
}

export interface ReviewVan {
  plate: string
  make: string
  model: string
  year: number
  canCarryChilled: boolean
}

export interface ReviewSetFacts {
  set: ReviewSet
  /** Back-office only. */
  store: string
  /** Back-office only: where the credentials go. */
  form: string
  /** The set's demo shop, a hidden fulfilment node like any other (code as shops are coded). */
  shop: { code: string; name: string; line1: string }
  /** The customer's saved address line (street only; the suburb is `DEMO_SUBURB`, the postcode the demo postcode). */
  customerLine1: string
  /** Who the set's demo deliveries go to: fictional people at the demo postcode, which no real address uses. */
  recipients: readonly [ReviewRecipient, ReviewRecipient, ReviewRecipient]
  /** The set's own vans: made for it by `make review-ready`, never a real van. Plates are fictional (EFY-9##). */
  vans: readonly ReviewVan[]
}

/** The demo postcode's suburb, as a reviewer reads it on an address. */
export const DEMO_SUBURB = "Kingsmere"

export const REVIEW_SETS: Record<ReviewSet, ReviewSetFacts> = {
  apple: {
    set: "apple",
    store: "App Store",
    form: "App Store Connect",
    shop: { code: "CLR01", name: "Corner Larder", line1: "2 Larder Lane" },
    customerLine1: "21 Larder Lane",
    recipients: [
      { name: "Grace Whitfield", line1: "3 Larder Lane", note: "Leave at the door." },
      { name: "Tom Ashby", line1: "7 Larder Lane", note: null },
      { name: "Priya Nair", line1: "12 Larder Lane", note: null },
    ],
    vans: [
      { plate: "EFY-901", make: "Toyota", model: "HiAce", year: 2024, canCarryChilled: true },
      { plate: "EFY-902", make: "Ford", model: "Transit Custom", year: 2023, canCarryChilled: true },
    ],
  },
  google: {
    set: "google",
    store: "Google Play",
    form: "Play Console",
    shop: { code: "LWP01", name: "Laneway Pantry", line1: "1 Orchard Row" },
    customerLine1: "18 Orchard Row",
    recipients: [
      { name: "Hannah Cole", line1: "4 Orchard Row", note: "Leave at the door." },
      { name: "Sam Patel", line1: "9 Orchard Row", note: null },
      { name: "Mia Fraser", line1: "15 Orchard Row", note: null },
    ],
    vans: [
      { plate: "EFY-911", make: "Hyundai", model: "Staria Load", year: 2024, canCarryChilled: true },
      { plate: "EFY-912", make: "Renault", model: "Trafic", year: 2023, canCarryChilled: true },
    ],
  },
}

export const REVIEW_ACCOUNTS = [
  { slot: "apple-customer", set: "apple", audience: "customer", address: "olivia.hart@effyshopping.com", givenName: "Olivia", familyName: "Hart" },
  { slot: "apple-driver-1", set: "apple", audience: "driver", address: "liam.brooks@effyshopping.com", givenName: "Liam", familyName: "Brooks" },
  { slot: "apple-driver-2", set: "apple", audience: "driver", address: "noah.reid@effyshopping.com", givenName: "Noah", familyName: "Reid" },
  { slot: "google-customer", set: "google", audience: "customer", address: "emma.lane@effyshopping.com", givenName: "Emma", familyName: "Lane" },
  { slot: "google-driver-1", set: "google", audience: "driver", address: "jack.turner@effyshopping.com", givenName: "Jack", familyName: "Turner" },
  { slot: "google-driver-2", set: "google", audience: "driver", address: "ava.collins@effyshopping.com", givenName: "Ava", familyName: "Collins" },
] as const satisfies readonly {
  slot: string
  set: ReviewSet
  audience: ReviewAudience
  address: string
  givenName: string
  familyName: string
}[]

export type ReviewSlot = (typeof REVIEW_ACCOUNTS)[number]["slot"]
export type ReviewAccount = (typeof REVIEW_ACCOUNTS)[number]

export function reviewAccount(slot: string): ReviewAccount | null {
  return REVIEW_ACCOUNTS.find((a) => a.slot === slot) ?? null
}

export function isReviewSlot(value: unknown): value is ReviewSlot {
  return typeof value === "string" && REVIEW_ACCOUNTS.some((a) => a.slot === value)
}

/** "Liam Brooks". */
export function reviewPersonName(a: Pick<ReviewAccount, "givenName" | "familyName">): string {
  return `${a.givenName} ${a.familyName}`
}

/** A set's accounts, in page order: the customer, driver 1, driver 2. */
export function setAccounts(set: ReviewSet): ReviewAccount[] {
  return REVIEW_ACCOUNTS.filter((a) => a.set === set)
}

/** The set's customer slot: a set's demo work is owned by its own customer. */
export function customerSlot(set: ReviewSet): ReviewSlot {
  return REVIEW_ACCOUNTS.find((a) => a.set === set && a.audience === "customer")!.slot
}

/** A review customer's balance is topped up to this (A$1,000 at 1 c a point). "Points low" below half of it. */
export const REVIEW_POINTS_TARGET = 100_000
/** A review order is cancelled, points returned, this long after it was placed. */
export const REVIEW_ORDER_HOURS = 24
/** At most this many review phones per set (129 A, amendment B) are registered at once; the setup code refuses past it. */
export const REVIEW_PHONES_MAX = 10
/** A review phone's name: "Effy phone 1", "Effy phone 2", … (the lowest number no live phone has). */
export const REVIEW_PHONE_NAME = "Effy phone"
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

// ── Back-office DTOs (contracts/review-access-api.md) ─────────────────────────────────────────────────────────

export interface ReviewAccountChecks {
  exists: boolean
  marked: boolean
  /** Customers. */
  notClosing?: boolean
  savedAddress?: boolean
  pointsAtTarget?: boolean
  /** Drivers: the set's code is set. */
  codeSet?: boolean
  /** Drivers; meaningful only while the set's access is on. */
  demoWorkOpen?: boolean
}

export interface ReviewAccountRow {
  slot: ReviewSlot
  set: ReviewSet
  address: string
  /** The person's name as the list writes it ("Liam Brooks"). */
  person: string
  audience: ReviewAudience
  account: { id: string; name: string } | null
  marked: boolean
  ready: boolean
  checks: ReviewAccountChecks
}

export interface ReviewCodeState {
  set: boolean
  setAt: string | null
}

export interface ReviewPhoneCodeState extends ReviewCodeState {
  /** The set's review phones registered now (at most `REVIEW_PHONES_MAX`). */
  phones: number
}

export interface ReviewSetView {
  set: ReviewSet
  on: boolean
  /** ISO 8601; null when off. */
  endsAt: string | null
  endsSoon: boolean
  turnedOnBy: string | null
  /** The one code both of the set's drivers sign in with. Never the code. */
  driverCode: ReviewCodeState
  /** The set's review phone setup code (129 A). Never the code. */
  phoneCode: ReviewPhoneCodeState
  /** The set's demo shop; null until `make review-ready` has made it. */
  shop: { name: string } | null
  /** Plates of the set's own vans. */
  vans: string[]
  /** Always three, in `REVIEW_ACCOUNTS` order: the customer, driver 1, driver 2. */
  accounts: ReviewAccountRow[]
}

export interface ReviewAccessView {
  /** Always two, in `REVIEW_SET_KEYS` order. */
  sets: ReviewSetView[]
  /** The demo postcode both sets deliver to (`make review-seed`); null until it exists. */
  demoPostcode: string | null
  lastUpkeepAt: string | null
  /** Whether the reader may change anything (an Administrator). */
  mayEdit: boolean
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
