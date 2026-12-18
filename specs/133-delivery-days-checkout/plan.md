# Implementation Plan: Delivery Days and Checkout

**Branch**: `dev` (no feature branch; the user commits) | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/133-delivery-days-checkout/spec.md` (clarified 2026-12-17). Backlog: PRD
`docs/prd/2026-12-warehouse-prd.md` tasks A-01 to A-47, plus the B/C deletions brought forward by research R1 (operator
decision, 2026-12-17).

## Summary

Replace the window model with **delivery days**. One pure rule (`days.ts`, F1) gives the next delivery day from the
cut-off, closed weekdays and dates, the warehouses' closed days and pauses, and the daily limit; the customer may pick a
later choosable day. The day's load is counted from `order.delivery_date` under a per-day advisory lock at the payment
intent (R2). The fee engine loses every surcharge and prices courier per parcel (F2, F3; R5). Courier is offered off the
list while its switch is on and a courier plan is active, and must be accepted (R6). Stock no longer decides a sale;
payment writes a to-buy quantity (R7). Back-office gets Settings › Delivery days, Delivery fees (plans, simulator, cost per
drop, pricing point, courier switch) and a flat Coverage list; staff change an order's day through one new route (R9).
Everything only the window/hub/courier-service model needed is deleted, including the fleet, driver and shop code that
read it (R1). One migration; dev orders purged first.

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, React 19, Next.js 16); Kotlin 2.4.0 / Compose Multiplatform 1.11.1
(customer app); SQL (PostgreSQL 16).

**Primary Dependencies**: Serverless Framework v3 (`apis/edge-api` stacks), `pg` raw SQL, Goose; TanStack Router/Query/
Form/Table, shadcn/ui via `@effy/design-system`, `@effy/web-kit` (data-table, tour, activity-log, settings layout);
Ktor + the customer kit (`EffySheet`); `@effy/shared-types` (+ generated `CommerceDto.kt`); `packages/emails`;
`packages/legal-content`.

**Storage**: PostgreSQL 16 (`public` schema). One migration `20261218090000_delivery_days.sql` ([data-model.md](data-model.md)).

**Testing**: Vitest (unit, guards, contract), container tests on local Postgres (repo notes), Kotlin `commonTest`, the
design-system and word guards, `commerce-contract:check`, `legal:check`.

**Target Platform**: AWS Lambda behind the shared and staff HTTP gateways (`ap-southeast-2`); customer-web (Amplify
Hosting, SSR); back-office and shop-web (Vite SPAs); customer app on Android and iOS.

**Project Type**: Monorepo - serverless backend + three web apps + one KMP app (the driver app is untouched, R1).

**Performance Goals**: The quote stays one round trip with the day rule over ≤ 60 days in memory; the intent's day lock is
held for one count query (≤ 50 ms). 50 concurrent intents for one day serialise correctly (SC-002).

**Constraints**: No new service, gateway or always-on compute (Principle III). No compatibility fields; removed routes
vanish. Operator runs `purge-orders`, the migration, the seed, Terraform and deploys (CLAUDE.md "Mode of work"). Effy's clock
for every date (`OPERATING_TZ`).

**Scale/Scope**: ~1,000 orders/day at launch; 7-30 choosable days; ~200 listed postcodes. Code: ~61 routes removed, 4
added; 20+ shared delivery files deleted; 4 back-office pages rewritten, 9 deleted.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 (below).*

| Principle | How this plan complies |
|-----------|------------------------|
| **I. Spec-driven** | Spec clarified (3 answers) and two spec corrections made during research (FR-001 pause wording, "unknown postcode", fee line label). Tasks will cite A-xx IDs. |
| **II. Shared contracts** | Every wire shape is in `@effy/shared-types`; the app's `CommerceDto.kt` is regenerated (`commerce-contract:gen/check`); words in one TS file with one Kotlin twin pinned to one fixture file (R12). The driver contract is not changed (R1). |
| **III. One serverless backend** | Routes only in existing stacks: `commerce` (shared), `admin` + `orders` (staff). Staff gateway −45 net, shared −12 ([contracts/removed-routes.md](contracts/removed-routes.md)). No new compute; the AppSync announcement pattern is reused. Money stays in `@effy/edge-shared/payments` (finalize). |
| **IV. Auth isolation** | Customer routes on the customer pool; settings writes admin + manager; change day admin + manager + CSA (R9); shop routes unchanged in authority. No new pool, group or credential. |
| **V. Native-feel, design** | Console pages on `@effy/web-kit` settings layout, `DataTable` for Coverage, `ActivityLogDrawer` for settings and order logs, skeletons in each page's own shape, tours rewritten (A-39). Customer app: day chooser is an `EffySheet` (no dialogs/menus, `mobile-guard.sh`); web day chooser inside the step on the shadcn overlay rules. No card layouts; tokens only. |
| **VI. Layered architecture** | Handler → service → repository per route; one writer per fact: `days.ts` (the day), `changeDeliveryDay` (a day change), the engine (the fee), checkout's order insert (who delivers), finalize (to-buy). Guards hold each (R16). |
| **VII. Observability** | EMF metrics: `DeliveryQuotes{outcome}`, `DeliveryDayRefused{code}`, `DayFull`, `NoDeliveryDay`, `DeliveryDayChanged{actor}`, `StockDeducted{outcome: full|to_buy}`, `DeliveryQuoteFailures` (kept). Alarms (Terraform, operator applies): keep `DeliveryQuoteFailures`; **new** `NoDeliveryDay ≥ 1 in 15 min` (settings leave no open day); delete `EffyWindowsNoneDefined`, `StockBlocked`, `SlotBookings{over_capacity}` (`commerce-alarms.tf`), `stock-holds.tf`, `courier-alarms.tf`, `dispatch.tf`, the `wave-planner` and `courier-late-sweep` entries in `background-functions.tf`. PostHog: R13. |
| **Real-world identifiers** | None added. The courier estimate wording is the business's text, not an identifier. |

**Result: PASS.** One recorded consequence (not a principle deviation) in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/133-delivery-days-checkout/
├── spec.md, checklists/requirements.md
├── plan.md              # this file
├── research.md          # R1-R17
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── commerce-checkout.md
│   ├── admin-delivery.md
│   ├── orders-delivery-day.md
│   ├── words.md
│   └── removed-routes.md
└── tasks.md             # /speckit-tasks
```

### Source Code (what changes, by area)

```text
db/
├── migrations/20261218090000_delivery_days.sql          NEW  (A-01..A-09, R8, data-model.md)
└── seeds/047_delivery_dev.sql                           REWRITE (A-46)
scripts/purge-orders.sh, seed-list-volumes.sh            EDIT (dropped tables)

packages/shared-types/src/
├── delivery-day.ts + delivery-day.fixtures.json + .test NEW (A-27, contracts/words.md)
├── delivery.ts, delivery-fee.ts, delivery-admin.ts       EDIT (contracts/*)
├── delivery-type.ts (+ fixtures)                         EDIT
├── effy-windows.ts (+fixtures, test), delivery-window.ts (+fixtures, test)  DELETE (A-26)
├── housekeeping.ts                                       EDIT (no stock hold time)
└── contract/CommerceDto.kt, commerce-schema.json         REGENERATE

apis/edge-api/shared/src/
├── delivery/days.ts (+ test, container test, guard)      NEW  (A-10, R4)
├── delivery/day-change.ts (changeDeliveryDay)            NEW  (R9)
├── delivery/engine.ts, quote.ts, plan.ts, coverage.ts, fee-wire.ts, index.ts   EDIT (A-11, R5, R6)
├── delivery/delivery-type.ts                             DELETE (R8)
├── delivery/{slots,windows,schedule,override,consignment,courier-pickup,zone,hub-checkin,hub-sort,round-stage,
│   shop-collection,driver-work,held,parcel-return}.ts + tests/guards   DELETE (A-12, R1)
├── lib/availability.ts (+ guard)                         EDIT (A-13)
├── lib/{collection-deadline,driver-coverage,driver-eligibility}.ts + tests  DELETE (R1)
├── stock/holds.ts (+ tests), stock/announce.ts            DELETE / EDIT (A-08)
├── payments/finalize.ts, abandon.ts, refunds/*            EDIT (A-14, A-15, R3)
├── status/*                                              EDIT (no consignment/hand-off input)
├── review/demo-work.ts, review/sql.ts                    EDIT (no per-package delivery; review orders get a day)
├── notifications/catalogue.ts, customer-notices.ts       EDIT (order_delivery_changed words; drop order_with_courier)
└── documents/* (delivery note, tax invoice)              EDIT (day line, no window)

apis/edge-api/commerce/src/
├── checkout/{quote,service,store,respond,delivery-choice}.ts  EDIT/REWRITE (A-16..A-18, R11)
├── cart/*, saved/*, lists/*                               EDIT (A-19)
└── orders/*                                              EDIT (customer DTO: day/estimate)

apis/edge-api/admin/src/delivery/
├── pricing.{service,repository}.ts                       EDIT (A-24: settings, plans, simulator, cost model, closed dates)
├── coverage.{service,repository,list}.ts                 EDIT (A-25)
├── courier-services.*                                    DELETE (A-23)
└── functions/delivery-closed-date-{add,remove}-*.ts      NEW; 12 handlers DELETE

apis/edge-api/orders/src/
├── delivery-day/{service,repository}.ts + 2 handlers     NEW  (A-21, A-22)
├── orders/{repository,service}.ts, activity/*            EDIT (A-22)
├── handoff/, consignments/, delivery-move/, arrival/, orders/assignments.ts, courier sweep   DELETE (A-20)
└── housekeeping/*                                        EDIT (no stock hold time)

apis/edge-api/fleet/src/   slots/ deliverydays/ hub/ planner/ dispatch/ assignments/ capabilities/ coverage/ readiness/
                           sequence/ exceptions/ + their handlers, guards                 DELETE (R1)
                           drivers/ duty/ activity/ shared/audit.ts review/               EDIT
apis/edge-api/driver/src/  work/ + 11 handlers                                           DELETE (R1)
apis/edge-api/shop/src/    collection/, courier-handover handler, lib/courier-pickup.ts  DELETE (R1)
                           today/, orders/, fulfillments/                                 EDIT
apis/edge-api/notifications/src/  receipts/*, worker/email-sender.ts                     EDIT (A-40, A-41)
apis/edge-api/customer/src/erasure/*, ops/src/reapply-erasures.core.ts                   EDIT (tables)

apps/customer-web/
├── app/checkout/DeliveryDayStep.tsx (+ DayChooser, CourierAccept, skeleton, tests)      NEW  (A-28)
├── app/checkout/{EffyWindowOptions,CourierDelivery}.tsx + tests, lib/delivery-choice.ts DELETE / REWRITE (A-30)
├── app/checkout/CheckoutFlow.tsx, CheckoutSkeleton.tsx                                   EDIT
├── components/receipt/ArrivalPanel.tsx, lib/order-summary.ts, account/orders/*           EDIT (A-29)
├── product/cart/saved/list stock states                                                  EDIT (A-30)
└── lib/telemetry.ts                                                                      EDIT (A-43)

apps/customer-mobile/shared/src/commonMain/.../features/
├── checkout/presentation/{DeliveryDaySheet,DeliveryDayWords}.kt                          NEW  (A-32)
├── checkout/presentation/{EffyWindowsView,DeliveryWindowWords}.kt, DeliveryWindowText.kt DELETE (A-31)
├── checkout/{data,domain,presentation}/*, orders/*                                       EDIT
├── catalogue/cart/saved stock states                                                     EDIT (A-33)
└── analytics events                                                                      EDIT (A-43)

apps/back-office/src/
├── features/delivery/DeliveryDaysScreen.tsx                                              REWRITE (A-34)
├── features/delivery/pricing/*  → "Delivery fees" (plans, simulator, cost model, pricing point, courier switch)  EDIT (A-35)
├── features/delivery/coverage/*                                                          EDIT (A-36; delete Groups, Courier*)
├── features/{dispatch,exceptions,hub,assign}/, delivery/{HubScreen,…windows}, drivers CoveragePanel, orders/CourierScreen  DELETE (A-37, R1)
├── features/orders/*  Change day action; window/move/courier actions removed              EDIT (A-38)
├── features/settings/SettingsIndexScreen.tsx, routes/{settings,hub,exceptions,orders}.tsx EDIT
├── features/live/routes.ts                                                               EDIT
└── features/tours/tours.ts (+ tests)                                                     EDIT (A-39)

apps/shop-web/src/features/{fulfillment,today}/   courier pickup / collection UI         DELETE / EDIT (R1)

packages/emails/                      order confirmation, receipt, day-changed email       EDIT (A-40, A-41)
packages/legal-content/src/documents/{terms-of-service,delivery-policy}/v2.md            NEW  (A-42, [GAP])
infra/envs/dev/{commerce-alarms,stock-holds,courier-alarms,dispatch,background-functions}.tf   EDIT/DELETE (operator applies)
docs/api/path-assignment.md, gateway-capacity.contract.test.ts                           EDIT
```

**Structure Decision**: Monorepo as built. No new package or service. Back-office keeps its feature-folder layout
(`features/delivery/*`); customer-web keeps the checkout under `app/checkout`; the customer app keeps
Clean Architecture slices under `features/checkout` and `features/orders`.

## Work Streams (for `/speckit-tasks`)

Ordered by dependency. Each cites the PRD tasks and the research decision it implements.

1. **Database** (A-01-A-09, R2, R6, R8, R15): the migration (refuse while orders exist; settings columns and renames;
   closed-date table rename; order columns and checks; `order_item.to_buy_quantity`; `order_delivery_day_change`; plan
   `max_parcel_grams`; list without groups/today; function rewrites; drops; index; grants), Down, seed 047, scripts.
2. **Shared types and words** (A-26, A-27, R12): `delivery-day.ts` + fixtures; DTO edits; deletions; regenerate the
   commerce contract.
3. **Shared backend** (A-10-A-15, R3-R9): `days.ts` (pure + reader + tests + guard); engine/quote/plan/coverage; stock and
   availability; finalize (to-buy, late payment R3) and abandonment; `changeDeliveryDay`; status, review, documents,
   notifications; deletions of window/courier/hub/driver-work modules.
4. **Commerce** (A-16-A-19, R11): quote, intent (order of checks, day lock), store, order DTOs, cart/saved/lists without
   stock states; container tests (A-45).
5. **Admin** (A-23-A-25, R10): settings route rewrite, closed dates, plans + simulator + cost per drop, coverage list;
   deletions.
6. **Orders** (A-20-A-22, R9): change-day route + options, staff order DTO/list without courier/hub/window views, activity
   source; deletions; housekeeping.
7. **Fleet, driver, shop deletions and edits** (R1): remove routes and modules; edit survivors; delete their guards and
   tests; erasure and reapply-erasures table lists.
8. **Notifications and emails** (A-40, A-41, R14): receipts and confirmation with day words; `order_delivery_changed`
   rewrite and its email; drop `order_with_courier`.
9. **customer-web** (A-28-A-30, A-43): delivery step, day chooser, courier accept, refusals, skeleton; orders and receipt;
   stock states; telemetry.
10. **Customer app** (A-31-A-33, A-43): day sheet, words pinned to fixtures, checkout VM/use-cases, order detail; stock
    states; analytics; guards.
11. **Back-office** (A-34-A-39): Delivery days page, Delivery fees page, Coverage, order page Change day, deletions,
    settings index, live routes, tours.
12. **shop-web** (R1): remove courier pickup / collection UI; Today without collection/courier panels.
13. **Legal, infra, docs** (A-42, R16, VII): terms and delivery policy v2 with `[GAP]`; Terraform alarm edits; gateway
    count and `path-assignment.md`; `FEATURE-HISTORY.md` entry; CLAUDE.md delivery sections (the "decided, not built"
    note stays until B and C land - D-05).
14. **Verification** (A-44, A-45, A-47): every guard and container test; quickstart; operator hand-off with exact commands.

## Post-Design Constitution Re-check

Re-checked after data-model and contracts: no new service, gateway, pool, colour or compute; every new fact has one
writer; every customer contract carries no package, warehouse, parcel count, group or distance; the staff gateway shrinks.
**PASS.**

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|------|------------|--------------------------------------|
| The driver app's work screens fail in dev between A and C (its backend routes are deleted in A; the app is not changed until C-18-C-20) | Operator chose to delete every reader of dropped data in A (R1); rebuilding the driver flow belongs to C | Keeping dead tables and code alive until C (rejected by the operator); changing the driver app twice (A then C) |
| `delivery_zone_postcode` keeps its name though groups are gone | Renaming the list's table touches every coverage reader for no behaviour; 047's names were kept on purpose | A rename now, then again in D's baseline collapse |
