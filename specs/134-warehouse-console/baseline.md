# Baseline before 134 (2026-12-18)

## T001 - test state before any change

| Suite | Result |
|-------|--------|
| `pnpm -r typecheck` | pass |
| `@effy/shared-types` | 690 pass |
| `@effy/edge-shared` | 1110 pass, 303 skipped (container) |
| `@effy/edge-shop` | 385 pass, 150 skipped |
| `@effy/edge-orders` | 23 pass, 74 skipped |
| `@effy/edge-admin` | 246 pass, 71 skipped |
| `@effy/edge-commerce` | 250 pass, 91 skipped |
| `@effy/shop-web` | 535 pass |
| `@effy/back-office` | 370 pass |
| `@effy/web-kit` | 268 pass, **exit 1 before 134**: 2 unhandled errors in `src/activity-log/__tests__/ActivityLogDrawer.test.tsx` ("resizes from its left edge by keyboard…") |

Failing before 133 and still listed in `specs/133-delivery-days-checkout/baseline.md` (container suites): admin
promotions groups, shop `availability/repository.container` "103: pages through…", shared `shopper-handler` role re-run,
catalog list/import/taxonomy container cases.

## T002 - what 134 removes or rewords (from FEATURE-HISTORY 055, 089, 090, 096, 099, 106, 107, 110, 120, 133 and a tree search)

| From | Item | 134 action |
|------|------|-----------|
| 020/055 | `unfulfillable` state + reason, "a person decides the refund", `lib/refund-proposals.ts`, `refund_proposal_dismissal` + the orders dismiss route, attention `refund_proposed`, `shop_refund_proposed` | replaced by Can't supply (R5) / deleted (R8) |
| pilot fix 20 | short picks (`fulfillment_item.unavailable_quantity`), `emptyShelfFromPick`, `tellItemsUnavailable`, `order_items_unavailable` + email, commerce `shortfalls` on the customer order | deleted (R8) |
| 055 / 130 | shop manager line refund `POST /shop/v1/orders/{orderId}/refunds`, `RefundSheet` | deleted (Clarification 2) |
| 020 | `fulfillments/promise.ts` (ready 60 min after payment, at risk) | deleted (R8) |
| 049/063 | `collected` state; status facts from rounds/hub/holds/arrivals | stored state only (R1) |
| 099 | Today's collection runs and courier pickups, `announceCollectionShops`, `MAX_PICK_LISTS` | Today rebuilt (R12), pack sheets (R4) |
| Insights redesign 2 | `shop_run_figures`, units-short figures (`cant_supply_units`, `cant_units`) | dropped (R12) |
| 058 | trigger `shop_ops_portion_changed` names `unfulfillable` | rewritten to `cant_supply` |
| 106/107 | shop-web and back-office tours that say "shop" or describe runs/refunds | rewritten, versions raised (R15) |
| 120 | toasts/sounds | unchanged |
| scripts | `check-shop-delivery-words.sh` | extended (B-16); new `check-warehouse-words.sh` |

Tree search (2026-12-18) for `unfulfillable|unavailable_quantity|refund_proposed|refund-proposals|shop_run_figures|MAX_PICK_LISTS|readyBy|atRisk|order_items_unavailable|announceCollectionShops|collected`:
152 files, incl. commerce `orders/repository.ts` (customer shortfalls), customer `closure/repo.ts`, `erasure/repository.ts`,
orders `refunds.ts`, `reports/money.ts`, `delivery-day/service.ts`, shared `documents/delivery-note.ts`, `review/demo-work.ts`,
fleet `drivers/sql.ts`, the driver app's `collection` feature (spec C deletes it) and the generated contracts. Hits of
"collected" in privacy documents and consent code are ordinary English.

## T065 - "warehouse" words (2026-12-18)

`scripts/check-warehouse-words.sh` (rules in `check-warehouse-words.py`, research R9): **336 hits before → 0 after**
(314 once SQL and log lines were excluded as code). Two named exceptions in `scripts/warehouse-words.allow`: the admin
messages service's refusals that name the wire value `shop` ("customer, driver or shop"). Out of the guard's scope on
purpose: `composeResources/files/` (the apps' built-in documents, worded in `packages/legal-content` - refunds-returns v3,
driver-privacy v2, driver-terms v2 written; the driver handbook still describes the hub and is spec C's).

Found while rewording: a rewording pass that replaced a literal exactly "Shop" everywhere in its file renamed five
identifiers (`ShopperPreview`, `ShopTaxonomy`, `setShopId`, `pendingShopPrice`, `data.byShop`) and one email message
parameter (`{shop}`). The type-check and `email-kit compile` caught them; the guard now ignores `{param}` placeholders.

## T101 - dead-word sweep (2026-12-18)

Swept `unfulfillable|unavailable_quantity|refund_proposal|MAX_PICK_LISTS|readyBy|atRisk|shop_run_figures|
announceCollectionShops|order_items_unavailable|pick_shortfall` over apis, the three web apps, packages and both apps.
Left on purpose: `readyByHour` (Insights' time-to-ready by hour - a different fact); the migrations (history); the
driver app's and `driver.ts`/`dispatch.ts`'s `collected` (the driver engine, rewritten by spec C); the customer's
"Out for delivery" (`order-stage.ts`, the customer's words for `on_the_way`). Everything else deleted or reworded.

## Pre-existing failures seen again at the end (not 134)

- customer app host tests: `UnitPriceWordsTest` expects 17 fixture cases, finds 22 (file untouched by 134).
- container: shop `availability/repository.container` (fixture breaks `product_option_value_position_check`), admin
  `promotions.container` (reaches for `DB_HOST`), shared `shopper-handler` (cluster-wide role on a re-run), catalog
  list/import/taxonomy (`S3_MEDIA_BUCKET`, page-past-end) - as listed above.
