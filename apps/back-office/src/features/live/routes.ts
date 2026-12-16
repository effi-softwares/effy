import type { LiveKind } from "@effy/shared-types"
import type { QueryKey } from "@tanstack/react-query"

const ORDERS: QueryKey = ["orders"]
const DISPATCH: QueryKey = ["dispatch"]
const DRIVERS: QueryKey = ["drivers"]
const EXCEPTIONS: QueryKey = ["exceptions"]
const SLOTS: QueryKey = ["back-office", "delivery", "slots"]
const COVERAGE: QueryKey = ["back-office", "delivery", "coverage"]
const PRICING: QueryKey = ["back-office", "delivery", "plans"]
const REVIEW: QueryKey = ["product-review"]
const CUSTOMERS: QueryKey = ["customers"]
const TAXONOMY: QueryKey = ["taxonomy"]
const PRODUCTS: QueryKey = ["products"]
const SHOP_STOCK: QueryKey = ["admin", "shop-stock"]
// The Overview's runs and shops behind: a run changes on `dispatch`, a shop readying a package on `orders`.
const OVERVIEW_RUNS: QueryKey = ["dispatch", "overview"]

export const LIVE_ROUTES: Partial<Record<LiveKind, readonly QueryKey[]>> = {
  orders: [ORDERS, OVERVIEW_RUNS],
  dispatch: [DISPATCH, DRIVERS, EXCEPTIONS],
  slots: [SLOTS],
  review: [REVIEW],
  points: [CUSTOMERS, ORDERS],
  coverage: [COVERAGE],
  pricing: [PRICING],
  // The category tree, a form or the attribute library changed (101).
  taxonomy: [TAXONOMY],
  // A hold, a release, an Effy-created product or an import's progress (102); a change also leaves review.
  products: [PRODUCTS, REVIEW],
  // A promotion, a display group or a Home hero slide (126) changed: open promotion and Home hero screens re-read.
  promotions: [
    ["back-office", "promotions"],
    ["back-office", "promotion-groups"],
    ["back-office", "home-hero"],
  ],
  // A message was written, sent, stopped or withdrawn, or moved on while sending (112).
  messages: [["back-office", "messages"]],
  // A clean-up ran, or the abandon time changed (113).
  housekeeping: [["settings", "housekeeping"]],
  // Stock moved: a sale, or checkouts holding or releasing it (114) - a product's "in checkouts" and a shop's
  // low-stock counts.
  stock: [PRODUCTS, SHOP_STOCK],
  // A team member was added or changed, or the sign-in check ran (119): the list, every person page, and your own
  // record (a change to you is in force on your next request - the shell follows it).
  // An Effy phone, a sign-in on one, or a driver's PIN changed (124): the phone screens, a waiting code, driver pages.
  phones: [["phones"], DRIVERS],
  // Review access, a review account, a code, demo work or the upkeep changed (129).
  reviewers: [["settings", "review-access"]],
  // A card dispute was recorded or moved on, or a refund held for one settled (130).
  disputes: [["disputes"], ORDERS],
  team: [
    ["back-office", "team"],
    ["back-office", "me"],
  ],
}
