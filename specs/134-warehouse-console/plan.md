# Implementation Plan: Warehouse Console

**Branch**: `dev` (no feature branch; the user commits) | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/134-warehouse-console/spec.md` (clarified 2026-12-18; four corrections made while
planning, recorded in its Clarifications). Backlog: PRD `docs/prd/2026-12-warehouse-prd.md` tasks B-01 to B-19. Starts from
the tree spec A (133) left; [research.md](research.md) R0 lists what A already did.

## Summary

Turn the shop console into the **warehouse console**. A package's status becomes its own stored state - one list of eight
words, no reads of round/hub tables (R1). A warehouse works by the **day's batch**, derived from the order's delivery day
(courier: the first cut-off after payment) and fixed at the cut-off (R2), with a summed **buy list** (R3) and uncapped **pack
sheets** (R4). **Can't supply** cancels and refunds the whole order through the one cancellation in
`@effy/edge-shared/payments`, by managers and staff, with no back-office step (R5). Courier orders are **sent by hand** with an
optional tracking link (R6); returned bags are **scanned in** through the existing read and hand-over writers (R7). "Packed
short", refund proposals, the warehouse line refund and the one-hour "ready by" promise are deleted (R8). Every user-facing
"shop" becomes "warehouse", held by a new guard (R9); warehouses get a required location (R10). One migration; no new service,
gateway or live kind.

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, React 19, Next.js 16); Kotlin 2.4.0 / Compose Multiplatform 1.11.1
(customer and driver apps - words only); SQL (PostgreSQL 16).

**Primary Dependencies**: Serverless Framework v3 (`apis/edge-api` stacks), `pg` raw SQL, Goose; TanStack
Router/Query/Table, shadcn/ui via `@effy/design-system`, `@effy/web-kit` (data-table, tour, activity-log, patterns
skeletons, console `PackageStatusPill`); `@effy/shared-types` (+ regenerated `CommerceDto.kt`); `packages/emails`;
`packages/legal-content`.

**Storage**: PostgreSQL 16, `public` schema. One migration `20261219090000_warehouse_console.sql` ([data-model.md](data-model.md)).

**Testing**: Vitest (unit, guards, contract), container tests on a local Postgres (repo notes), Kotlin host tests, the word
guards (`check-warehouse-words.sh` new), the tour tests (pinned to specs 106 and 107), `commerce-contract:check`,
`legal:check`.

**Target Platform**: AWS Lambda behind the shared and staff HTTP gateways (`ap-southeast-2`); shop-web and back-office (Vite
SPAs, Amplify Hosting); customer-web (SSR); customer and driver apps (Android, iOS).

**Project Type**: Monorepo - serverless backend + three web apps + two KMP apps.

**Performance Goals**: A 1,000-package batch reads in one request (≤ 1 s); pack sheets page 250 at a time and print in one
action (SC-002); can't supply completes in one transaction plus the provider refund call (as staff cancel does today).

**Constraints**: No new service, gateway, live kind or always-on compute (Principle III). No compatibility fields; removed
routes, states and words vanish. Operator runs the migration, deploys, `make legal-docs` and app builds (CLAUDE.md "Mode of
work"). Effy's clock for every day and cut-off (`OPERATING_TZ`).

**Scale/Scope**: ~1,000 orders/day, 1-5 warehouses. Routes: shared +7 −1 (186 → 192), staff −1 (202 → 201). Shop-web: 5 new
pages, Today/Orders/Insights edited, 5 new tours + ~12 rewritten; back-office: Warehouses rename + location, order page
edits; ~1,100 user-facing strings reworded across web, emails, notifications and the driver app.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 (below).*

| Principle | How this plan complies |
|-----------|------------------------|
| **I. Spec-driven** | Spec clarified (2 answers) and corrected during planning (4 simplifications, recorded in the spec). Tasks will cite B-xx IDs and R-numbers. |
| **II. Shared contracts** | New wire shapes in `@effy/shared-types` (`shop-batch.ts`, `warehouse-words.ts`; `package-status.ts`, `order-stage.ts` edited); `CommerceDto.kt` regenerated; `OrderStageWords.kt` pinned to `order-stage.fixtures.json`. The driver app shows the server's status word (no second word table). |
| **III. One serverless backend** | Routes only in existing stacks: `shop` (shared), `admin` and `orders` (staff), `commerce` (shared, DTO only). Shared 192, staff 201 of 300. Money stays in `@effy/edge-shared/payments`: can't supply is `refundService.cancel` with a `cantSupply` option (R5) - no second cancellation or refund path. |
| **IV. Auth isolation** | Shop routes on the shop pool, record-gated; `shop_manager` and `shop_staff` both allowed for ready, sent, can't supply and returns (operator rule). Staff routes unchanged in authority. No new pool, group or credential. |
| **V. Native-feel, design** | New console pages are `DataTable`/`StaticTable` lists or named boards on `@effy/web-kit` patterns, skeletons in each page's own shape, `AlertDialog` for the can't-supply confirmation, Effy toasts, tokens only, no card layouts (batch counts are a summary row, not metric cards). Tours on every new page (106). Customer app: words only. |
| **VI. Layered architecture** | Handler → service → repository per route. One writer per fact: `LEGAL_TRANSITIONS` (package state), `cancelOrder` (cancellation incl. can't supply), `recordHandovers`/`recordReads` (Sent hand-overs, returns), `days.ts` `cutoffInstant` (the cut-off), `notify()` (notifications). Guards hold each. |
| **VII. Observability** | EMF `Effy/Shop`: `CantSupply{reason}`, `CourierSent{link}`, `BagsReturned{outcome}`, `PackSheetsPrinted`; refund metrics from the refund service. No new alarm (refund failure alarms cover can't-supply refunds). PostHog shop-web events (R16). |
| **Real-world identifiers** | None added. Warehouse coordinates are business data entered by staff; the migration derives dev values from the platform's own place data. |

**Result: PASS.** Nothing in Complexity Tracking needs a principle exception; two accepted consequences are listed there.

## Project Structure

### Documentation (this feature)

```text
specs/134-warehouse-console/
├── spec.md, checklists/requirements.md
├── plan.md              # this file
├── research.md          # R0-R17
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── shop-api.md      # warehouse service: new, changed, removed routes
│   ├── staff-api.md     # admin warehouses, orders page, commerce customer DTO, notifications
│   └── words.md         # statuses, stages, console words, tours
└── tasks.md             # /speckit-tasks
```

### Source Code (what changes, by area)

```text
db/
├── migrations/20261219090000_warehouse_console.sql      NEW  (B-02, B-03, B-04, R8; data-model.md)
└── seeds/ (dev shops)                                   EDIT (locations, "warehouse" names)
scripts/
├── check-warehouse-words.sh (+ allow-list)              NEW  (B-01, R9)
├── check-shop-delivery-words.sh                         EDIT (old status words, collection words; B-16)
└── purge-orders.sh, reset-dev-data.sh                   EDIT (shop_run_figures gone)

packages/shared-types/src/
├── package-status.ts (+ test, guard)                    EDIT (8 words; B-16)
├── order-stage.ts (+ fixtures, test)                    EDIT (sent_by_courier)
├── shop-batch.ts                                        NEW  (batch, buy list, courier, returns DTOs)
├── warehouse-words.ts (+ test)                          NEW  (console words, CANT_SUPPLY_REASONS)
├── shop-order.ts, shop-order-console.ts, shop-insights.ts, shop-availability.ts   EDIT (no promise/at-risk/unavailable; new fields)
├── notification-categories.ts (+ fixtures)              EDIT (shop category words)
└── contract/CommerceDto.kt, commerce-schema.json        REGENERATE

apis/edge-api/shared/src/
├── status/{status,sql,facts,customer-stage}.ts (+ tests) REWRITE (R1: stored state only)
├── payments/refunds/{service,repository}.ts (+ tests)   EDIT (cantSupply option, departed states, held on dispute; R5)
├── delivery/days.ts                                     EDIT (export cutoffInstant; R2)
├── lib/refund-proposals.ts, lib/low-stock.ts words      DELETE / EDIT (R8, R11)
├── lib/order-completion.ts                              EDIT (not-coming = cant_supply, withdrawn)
├── notifications/{catalogue,customer-notices}.ts        EDIT (order_not_supplied, order_sent_by_courier, shop_order_cancelled; remove order_items_unavailable, shop_refund_proposed; stock words)
├── live/dispatch.ts                                     EDIT (delete announceCollectionShops and its callers)
├── live/order-moves.ts                                  EDIT (ops `dispatch` on ready/return)
├── review/* (demo shop creation)                        EDIT (location from postcode; R10)
└── index.ts                                             EDIT (exports)

apis/edge-api/shop/src/
├── batch/{repository,service}.ts + 2 handlers           NEW  (B-05, B-06)
├── cant-supply/ handler (+ service glue)                NEW  (B-08)
├── courier/{repository,service}.ts + 2 handlers         NEW  (B-09)
├── returns/{repository,service}.ts + 2 handlers         NEW  (B-12)
├── pick-lists/repository.ts + handler                   EDIT (pack sheets; B-07)
├── fulfillments/{types,repository,service,handler-support}.ts   EDIT (states, ready gate, no unfulfillable/short; R1, R8)
├── fulfillments/promise.ts                              DELETE (R8)
├── orders/*, today/*, insights/*, attention/*           EDIT (R12; no proposals, runs, short figures)
├── functions/order-refund-v1-post.ts                    DELETE (Clarification 2)
└── serverless.yml                                       EDIT (+7 −1 routes)

apis/edge-api/admin/src/shops/*                          EDIT (latitude/longitude, location_required; B-02, B-15)
apis/edge-api/orders/src/orders/*, activity/*            EDIT (package rows, cancel cause; no proposals)
apis/edge-api/orders/src/functions/refund-proposal-dismiss-v1-post.ts   DELETE (R8)
apis/edge-api/commerce/src/orders/*                      EDIT (stage sent_by_courier, courierTracking)
apis/edge-api/notifications/src/*                        EDIT (templates registered)
apis/edge-api/driver/src, fleet/src                      EDIT (status facts callers; announceCollectionShops removed)
apis/edge-api/shared/src/lib/gateway-capacity.contract.test.ts, docs/api/path-assignment.md   EDIT (R13)

apps/shop-web/src/
├── features/batch/{BatchScreen,BuyListScreen,PackSheetsScreen}.tsx (+ skeletons, print sheets, tests)   NEW (B-13)
├── features/courier/CourierScreen.tsx, features/returns/ReturnsScreen.tsx (+ tests)   NEW (B-13)
├── features/fulfillment/*                               EDIT (CantSupplyDialog, no short picks, no refund, no at-risk, status words)
├── features/today/*                                     REWRITE (batch summary; R12)
├── features/insights/*                                  EDIT (no runs, no short figures)
├── routes/*, components/layout/nav.ts                   EDIT (new routes and nav)
├── features/live/routes.ts                              EDIT (new query keys under `orders`)
├── features/tours/tours.ts (+ tests)                    EDIT (5 new, ~12 rewritten; B-14)
├── index.html, vite.config.ts                           EDIT ("Effy Warehouse")
└── every user-facing string                             EDIT (R9)

apps/back-office/src/
├── routes/shops.tsx → routes/warehouses.tsx             RENAME (/warehouses)
├── features/shops/*                                     EDIT (location field, words; B-15)
├── features/orders/*                                    EDIT (package rows, can't-supply detail, no proposals)
├── features/tours/tours.ts (+ tests)                    EDIT (warehouses, warehouse, raised versions)
└── every user-facing string                             EDIT (R9)

packages/web-kit/src/console/PackageStatusPill.tsx, patterns/StatusWord.tsx   EDIT (8 words)
packages/emails/templates/{order-not-supplied,order-sent-by-courier}/   NEW; order-items-unavailable/ DELETE; shop-welcome EDIT
packages/legal-content/src/documents/{refunds-returns/v3,driver-privacy/v2,driver-terms/v2}.md   NEW (R9)
apps/customer-web/                                       EDIT (sent_by_courier stage, Track parcel links)
apps/customer-mobile/.../checkout/domain/OrderStageWords.kt, order detail   EDIT (stage + links)
apps/driver-mobile/shared/src/commonMain/**              EDIT (words; Delivery.kt milestone values)
specs/106-guided-tours/spec.md, specs/107-backoffice-guided-tours/spec.md   EDIT (tour words the tests pin)
```

**Structure Decision**: Monorepo as built. No new package or service. New shop-service slices (`batch/`, `courier/`,
`returns/`) follow the existing handler → service → repository layout; shop-web adds feature folders beside
`fulfillment/`.

## Work Streams (for `/speckit-tasks`)

Ordered by dependency. Each cites PRD tasks and the research decision.

1. **Database** (B-02, B-03, B-04, R1, R8, R10): the migration (shop location + fill + checks; status list and mapping;
   can't-supply and courier columns; event types; refund reason; drops: `unavailable_quantity`, `shop_run_figures`,
   `cant_supply_units`, `cant_units`, `refund_proposal_dismissal`, attention kind, notification types); Down; seeds; scripts.
2. **Shared types and words** (B-16, R11): package status, order stage + fixtures, `shop-batch.ts`, `warehouse-words.ts`,
   category words, DTO edits; regenerate the commerce contract.
3. **Shared backend** (R1, R2, R5, R8): status map rewrite (and every caller), `cutoffInstant`, refund service
   `cantSupply` (+ container test incl. 20 concurrent), notifications, order completion, live (ops `dispatch`; delete
   `announceCollectionShops`), review demo-shop location, deletions (proposals).
4. **Warehouse service** (B-05..B-12, R2-R8, R12): batch + buy list, pack sheets, can't supply, courier, returns,
   fulfillments/orders/today/insights/attention edits, refund route removed, serverless routes; container tests.
5. **Admin, orders, commerce** (B-15, B-08, B-09): warehouse location rules; order page DTO and activity; proposal dismiss
   removed; customer stage + tracking.
6. **Notifications and emails** (B-17): two customer templates, one shop type, removed template, stock words.
7. **Words** (B-01, R9): the guard + allow-list; the rename across shop-web, back-office, web-kit, emails, notification
   words, server refusals, driver app; shop-web name; documents v3/v2.
8. **shop-web** (B-13, B-14): five pages with skeletons and print sheets, can't-supply dialog, Today rebuilt, Orders and
   Insights edits, nav, live keys, tours (+ spec 106 tables).
9. **Back-office** (B-15): Warehouses route and location field, order page, tours (+ spec 107 tables).
10. **Customer surfaces** (B-17): customer-web and the app show "Sent by courier" and Track parcel links.
11. **Docs and platform** (R13): gateway count and `path-assignment.md`; `FEATURE-HISTORY.md` entry; CLAUDE.md (feature
    list; the "decided, not built" note stays until C - D-05).
12. **Verification** (B-19): every guard, unit and container test; quickstart §1; the operator hand-off with exact commands
    and the deploy order.

## Post-Design Constitution Re-check

Re-checked after data-model and contracts: no new service, gateway, pool, live kind, colour or compute; every new fact has
one writer (can't supply inside `cancelOrder`; Sent and returns through the hand-over writer); every customer contract
carries no warehouse name, count or per-part status (tracking links are links only, shown only when every part is sent);
shared gateway 192, staff 201. **PASS.**

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|------|------------|--------------------------------------|
| `returning`, `with_driver`, `delivered`, `could_not_deliver` are defined in B but only fixtures produce them until spec C | B owns the package state list and its words (B-03, B-16); C only writes states | Defining them in C would change the status list and every screen twice |
| A past batch's "fixed at" time follows the current cut-off setting (the batch is derived, R2) | No batch table or cut-off job | A stored batch needs a scheduled writer and a reconcile for a display-only difference |
