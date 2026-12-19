import type { LiveKind } from "@effy/shared-types"
import type { QueryKey } from "@tanstack/react-query"

const ORDERS: QueryKey = ["orders"]
const DRIVERS: QueryKey = ["drivers"]
const COVERAGE: QueryKey = ["back-office", "delivery", "coverage"]
const PRICING: QueryKey = ["back-office", "delivery", "plans"]
const DELIVERY_SETTINGS: QueryKey = ["back-office", "delivery", "settings"]
const REVIEW: QueryKey = ["product-review"]
const CUSTOMERS: QueryKey = ["customers"]
const TAXONOMY: QueryKey = ["taxonomy"]
const PRODUCTS: QueryKey = ["products"]
const SHOP_STOCK: QueryKey = ["admin", "shop-stock"]

export const LIVE_ROUTES: Partial<Record<LiveKind, readonly QueryKey[]>> = {
  // An order moved on (135: a failed drop, a retry): the exception lists change with it.
  orders: [ORDERS, ["exceptions"]],
  // A driver went on or off duty, or their vehicle changed; a run was planned, a route or stop moved on, an order became
  // complete (135): Dispatch, a route page, Exceptions and Settings › Routing re-read.
  dispatch: [DRIVERS, ["dispatch"], ["exceptions"], ["back-office", "delivery", "routing"]],
  review: [REVIEW],
  points: [CUSTOMERS, ORDERS],
  coverage: [COVERAGE],
  // A fee plan or the delivery settings changed (133: the settings page announces `pricing`).
  pricing: [PRICING, DELIVERY_SETTINGS],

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
