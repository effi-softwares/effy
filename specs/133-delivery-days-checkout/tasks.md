---
description: "Tasks for 133 - Delivery Days and Checkout (warehouse programme, spec A)"
---

# Tasks: Delivery Days and Checkout

**Input**: `specs/133-delivery-days-checkout/` - [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md).

**Tests**: included. The spec's success criteria (SC-001 day table, SC-002 concurrency, SC-003 fee grid) and PRD A-44/A-45
require unit, guard and container tests.

**Backlog**: every task cites its PRD ID (A-xx; B-xx/C-xx where research R1 brings a deletion forward) and the research
decision (Rn) it implements.

**Rules for whoever implements**: no legacy - delete, never hide or keep for compatibility; one writer per fact; Effy's
clock (`OPERATING_TZ`) for every date; announce after commit; never run `purge-orders`, migrations, seeds, Terraform or
deploys - hand the user the commands (Phase 15). Do not commit.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files, no dependency on an unfinished task.
- **[Story]**: US1-US11 from spec.md. Setup, Foundational and Polish tasks carry none.

Paths: backend `apis/edge-api/<service>/src/…`, shared backend `apis/edge-api/shared/src/…` (`@effy/edge-shared`), types
`packages/shared-types/src/…`, web `apps/{customer-web,back-office,shop-web}/…`, app
`apps/customer-mobile/shared/src/{commonMain,commonTest}/kotlin/com/effyshopping/customer/mobile/…` (written `APP/…`
below).

---

## Phase 1: Setup

- [X] T001 Record the baseline: run `pnpm -r typecheck`, `pnpm --filter @effy/edge-shared test`, `pnpm --filter @effy/edge-commerce test`, `pnpm --filter @effy/back-office test`, `pnpm --filter @effy/customer-web test` and the customer app's `./gradlew :shared:allTests`; write any failures that exist before 133 into `specs/133-delivery-days-checkout/baseline.md` so later phases are not blamed for them
- [X] T002 Read the FEATURE-HISTORY.md entries for 069, 076-083, 085, 096, 097, 099, 114 and 129 (search their numbers) and list in `specs/133-delivery-days-checkout/baseline.md` every guard, alarm, seed and script they added that touches what A removes (cross-check against research R16 and R1)

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the one migration, the new words and wire shapes, and the removal of everything that reads dropped data, so
the tree builds and its tests pass on the new schema. Ends with checkout compiling on the new quote/intent shape.

### Database (A-01-A-09, R2, R6, R8, R15)

- [X] T003 Write `db/migrations/20261218090000_delivery_days.sql` Up, part 1: a guard `DO $$ … RAISE EXCEPTION … $$` when `public."order"` has any row (message: run `make purge-orders ENV=dev` first); `delivery_settings` - add `cutoff_time`, `daily_order_limit`, `days_ahead`, `attempts_limit`, `courier_estimate`, `pricing_latitude`, `pricing_longitude` (initialised from `hub_latitude/longitude`), `cost_driver_per_hour`, `cost_van_per_hour`, `cost_drops_per_hour` with the checks of data-model.md §1; rename `standard_no_delivery_weekdays` → `closed_weekdays` (and its check); drop `hub_latitude`, `hub_longitude`, `sameday_prep_buffer_min`, `slot_hold_min`, `sameday_hub_turnaround_min`, `effy_lookahead_days`, `courier_when_no_windows`, `courier_collection_default`, `legacy_orders_alert_days`, `asap_estimate` and their checks; keep `courier_offered`; rename table `delivery_non_delivery_date` → `delivery_closed_date` and its `label` → `note` with the 1-200 check
- [X] T004 Migration part 2 (`order`, `order_item`, history): add `order.delivery_date date`, `order.delivery_choice text` with `order_delivery_choice_ck`, `order_paid_effy_day_ck`, `order_courier_no_day_ck`; drop `delivery_promise`, `asap_estimate`, `courier_service_id`, `courier_collection`, `delivery_type_reason` and the six checks named in data-model.md §6; create `order_delivery_day_load_idx`; add `order_item.to_buy_quantity` with `order_item_to_buy_ck`; create `order_delivery_day_change` (data-model.md §8) with its index and `REVOKE UPDATE, DELETE` from the service roles; drop `order_delivery_type_change`
- [X] T005 Migration part 3 (plans, list, drops): `delivery_fee_plan` drop `today_premium_amount` + its checks, add `max_parcel_grams` with `delivery_fee_plan_parcel_ck`, rewrite `delivery_fee_plan_courier_shape_ck`; set `driver_zone_capability.zone_id` NULL; drop `delivery_zone_postcode.zone_id` and `today_offered`; drop tables `delivery_slot_booking`, `delivery_slot_premium`, `delivery_slot`, `order_package_delivery`, `courier_consignment_event`, `courier_consignment`, `carrier_handoff`, `order_courier_collection_change`, `delivery_override`, `courier_excluded_postcode`, `courier_service`, `delivery_zone` (CASCADE only drops the clearance FK), `stock_hold`; drop `housekeeping_settings.stock_hold_min`; remove `courier_override_compensation` from `points_entry_reason_check` (one line, as `points/vocabulary.test.ts` reads it)
- [X] T006 Migration part 4 (functions): drop `courier_parcel_collection`; rewrite `courier_delivery_state()` (no courier service: `courier_off` | `courier_not_ready` | `courier_offered`), `courier_reaches_postcode(p)` (locality check, no exclusions), `coverage_computed_distance_km(p)` (from the pricing point), and `coverage_for_postcode(p, p_review)` returning `(kind, reason, distance_km)` with the `review_only` rule kept (research R6, data-model.md §9); grants per data-model.md §11
- [X] T007 Migration Down: restore the previous shape (tables, columns, checks, functions as in the baseline and `20261209090000_store_review_access.sql`) without data, in reverse order, so `make db-down` works in dev
- [X] T008 Rewrite `db/seeds/047_delivery_dev.sql` to the launch values (FR-041, data-model.md §12): settings row, the active Effy plan with distance and weight bands, the active courier plan (base 11.50, bands ≤0.5/3/5/10/22 kg, step 0.50, floor 11.50, cap 150.00, `max_parcel_grams` 22000), `courier_offered = true`, pricing point, the dev postcode list with computed distances; no windows, runs, groups or courier services; update the `seed-delivery` help text in `Makefile` and `docs/runbooks/melbourne-delivery-setup.md` (A-46)
- [X] T009 [P] Remove the dropped tables and columns from `scripts/purge-orders.sh`, `scripts/seed-list-volumes.sh` and `scripts/reset-dev-data.sh` (purge must still delete every order-derived row, including `order_delivery_day_change`)

### Shared types and words (A-26, A-27, R12, contracts/words.md)

- [X] T010 Create `packages/shared-types/src/delivery-day.ts` (`DELIVERY_DAY_WORDS`, `arrivesLine`, `shortDay`, `countdownLine`, `courierSentence`, the operating-date helper and `formatDeliveryDay` moved from `delivery-window.ts`) and export it from `packages/shared-types/src/index.ts`
- [X] T011 [P] Create `packages/shared-types/src/delivery-day.fixtures.json` with every case listed in contracts/words.md (today, tomorrow, later, 31 Dec → 1 Jan, both DST Sundays, countdown 1 h 20 m / 59 m / 1 m / 0 / after cut-off, courier sentence) and `packages/shared-types/src/delivery-day.test.ts` reading it
- [X] T012 Edit `packages/shared-types/src/delivery.ts` to contracts/commerce-checkout.md: `DeliveryQuoteDTO` with `coverage` required, `effy: EffyDaysDTO`, `courier: CourierQuoteDTO` (estimate + fee), `refusal`; intent request with `deliveryDate`, `deliveryChoice`, `courierAccepted`; refusal codes `item_unavailable`, `delivery_day_changed`, `day_full`, `delivery_type_changed`, `delivery_fee_changed`, `courier_not_accepted`, `no_delivery_day`; delete `EffyWindowsDTO`, `EffyDayDTO`, `EffyWindowDTO`, `EffyAsapDTO`, `EffyDayClosedReason`, `CourierQuoteReason`, `DELIVERY_WINDOW_WORDS`, `DeliveryMethod`, `DeliveryChoiceRefusalCode`'s window codes
- [X] T013 [P] Edit `packages/shared-types/src/delivery-fee.ts`: line kinds `delivery | small_order | free_delivery | courier` ("Courier delivery"); remove `window_surcharge`
- [X] T014 [P] Edit `packages/shared-types/src/delivery-type.ts` and `delivery-type.fixtures.json` / `delivery-type.test.ts` per contracts/words.md (keep `DELIVERY_TYPE_WORDS`, `DELIVERED_BY_WORDS`; rewrite `courierLines`, `deliverySummary`; delete `DeliveryPromise`, `DeliveryTypeReason`, `OrderDeliveryMoveDTO`, `CustomerCompensationDTO`, `compensationLine`, `movedLines`, `asapSentence`, `deliveryMethodWord`, `courierEstimateSentence`); customer order DTO `OrderDeliveryDTO {type, date, courierEstimate}`
- [X] T015 [P] Edit `packages/shared-types/src/delivery-admin.ts` to contracts/admin-delivery.md (settings DTO with closed dates, courier switch, estimate, pricing point, cost model, `costPerDrop`; plan input with `maxParcelGrams`; simulator request/response; coverage DTOs without groups/today/exclusions; `DistanceRecomputeDTO`); delete every type listed as removed there
- [X] T016 [P] Delete `packages/shared-types/src/effy-windows.ts`, `effy-windows.fixtures.json`, `effy-windows.test.ts`, `delivery-window.ts`, `delivery-window.fixtures.json`, `delivery-window.test.ts` and their exports; fix every import (they move to `delivery-day.ts`)
- [X] T017 [P] Remove the stock hold time from `packages/shared-types/src/housekeeping.ts`; in `packages/shared-types/src/saved-item.ts` redefine `temporarily_unavailable` as "marked unavailable, or its warehouse is paused or closed today" (never stock)
- [X] T018 Regenerate the customer app contract: `pnpm --filter @effy/shared-types commerce-contract:gen` → `packages/shared-types/contract/CommerceDto.kt` and `commerce-schema.json`; `commerce-contract:check` passes; leave `contract-driver/` untouched (R1)

### Shared backend: deletions and the new core (A-10-A-13, R1, R4-R8)

- [X] T019 Delete from `apis/edge-api/shared/src/delivery/`: `slots.ts`, `windows.ts`, `schedule.ts`, `override.ts`, `consignment.ts`, `courier-pickup.ts`, `zone.ts`, `hub-checkin.ts`, `hub-sort.ts`, `round-stage.ts`, `shop-collection.ts`, `driver-work.ts`, `held.ts`, `parcel-return.ts`, `delivery-type.ts` and every test, container test and guard of them (`windows.*`, `slots.test.ts`, `schedule.test.ts`, `override.*`, `consignment.*`, `courier-pickup.test.ts`, `hub-sort.test.ts`, `shop-collection.test.ts`, `parcel-return.container.test.ts`, `delivery-type.*`); remove their exports from `delivery/index.ts`
- [X] T020 [P] Delete `apis/edge-api/shared/src/lib/collection-deadline.ts`, `collection-deadline.contract.test.ts`, `collection-run-for.test.ts`, `driver-coverage.ts`, `driver-eligibility.ts`, `driver-eligibility.test.ts`; move `instantAtLocalTime` (used by `delivery/test-clock.ts` and the new day rule) into `apis/edge-api/shared/src/lib/operating-time.ts` and fix its importers
- [X] T021 [P] Delete `apis/edge-api/shared/src/stock/holds.ts`, `holds.container.test.ts` and the holds guard; strip hold release/announce from `stock/announce.ts` and `stock/index.ts` (A-08)
- [X] T022 Rewrite `apis/edge-api/shared/src/lib/availability.ts` (A-13, R7): sellable = variant `state = 'active'` + product active + `shopSellingSql`; delete `stockHeldSql` and the `except` customer parameter; update `availability.test.ts` and rewrite `availability.guard.test.ts` to fail any stock comparison in shopper code
- [X] T023 Create `apis/edge-api/shared/src/delivery/days.ts` (R4): pure `nextDeliveryDay(input)`, `choosableDays(input)`, `dayIsFull(count, limit)`, the 60-day horizon, warehouse closed-day and pause skipping; and `loadDayInputs(q, shopIds, from, to)` reading `delivery_settings`, `delivery_closed_date`, `shop_closed_day`, `shop.paused_*` and the per-day load (data-model.md §6 predicate); export from `delivery/index.ts`
- [X] T024 Rewrite `apis/edge-api/shared/src/delivery/engine.ts` (A-11, R5): remove the premium input, `window_surcharge` and every "today" input from `effyFee`; keep the rounding/clamp/free/small-order order of F2
- [X] T025 Edit `apis/edge-api/shared/src/delivery/plan.ts` and `fee-wire.ts`: drop `windowPremiumCents`, today premium and slot premiums; read `max_parcel_grams`; activation gaps add `courier_top_band_below_parcel`
- [X] T026 Edit `apis/edge-api/shared/src/delivery/coverage.ts`: `coverageForPostcode` returns `{kind, reason, distanceKm}` from the rewritten function; delete `courierReachesPostcode`/`loadCourierSettings` uses that need courier services; keep the one sentence rule
- [X] T027 Rewrite `apis/edge-api/shared/src/delivery/quote.ts` to the new `QuoteResult`: `none` (with `address_not_covered` | `no_delivery_day`), `effy {nextDay, choosableDays, cutoffAt, fee, freeDeliveryRemainingCents, shopIds}`, `courier {estimate, fee}`; no windows, ASAP, zone or slot reads; uses `days.ts` and the engine only
- [X] T028 Edit `apis/edge-api/shared/src/status/*` so package status no longer reads `courier_consignment` or `carrier_handoff` (the "With carrier" path cannot arise until B-09); update its tests
- [X] T029 [P] Edit `apis/edge-api/shared/src/review/demo-work.ts` and `review/sql.ts`: write no `order_package_delivery`; demo/review orders get a `delivery_date` from `days.ts` (R2: never counted)
- [X] T030 [P] Edit `apis/edge-api/shared/src/notifications/catalogue.ts` and `customer-notices.ts`: delete `order_with_courier`; leave `order_delivery_changed` for US10 to reword; fix `notification-types.contract.test.ts` and `catalogue.test.ts`
- [X] T031 [P] Edit `apis/edge-api/shared/src/documents/*` (delivery note, tax invoice) and their container tests: the delivery line is the day or the courier sentence; no window, promise or ASAP
- [X] T032 Edit `apis/edge-api/shared/src/payments/finalize.ts`, `abandon.ts` and `payments/refunds/*`: remove slot booking confirm/release, stock hold consume/release, `slotConfirmed`/`slotOverCapacity` and their metrics and announcements (A-14 and A-15's behaviour come in US1/US3/US6); `finalize.ts` still decrements stock with `GREATEST(0, …)` for now
- [X] T033 Delete the shared guards whose code is gone and update `apis/edge-api/shared/src/lib/housekeeping.ts` / `housekeeping.container.test.ts` / `housekeeping.guard.test.ts` without the stock hold time

### Services: remove every reader of dropped data (R1; A-20, A-23, B-10, C-09, C-11, C-12 brought forward)

- [X] T034 [P] fleet: delete `apis/edge-api/fleet/src/{slots,deliverydays,hub,planner,dispatch,assignments,capabilities,coverage,readiness,sequence,exceptions}/`, `driver-method.guard.test.ts`, `drivers/no-single-zone.guard.test.ts`, the 28 handlers listed in contracts/removed-routes.md and `functions/plan-waves-scheduled.*`, `held-package-resolve-v1-post.ts`; remove their entries from `apis/edge-api/fleet/serverless.yml`
- [X] T035 [P] fleet survivors: edit `apis/edge-api/fleet/src/drivers/{repository,sql}.ts`, `duty/repository.ts`, `activity/sources.ts`, `shared/audit.ts` (no `delivery_slot.*` actions), `review/*` and `schema.container.test.ts` to read nothing A dropped (no `delivery_zone`, `zone_id` joins, `order_package_delivery`)
- [X] T036 [P] driver: delete `apis/edge-api/driver/src/work/` and the 11 handlers in contracts/removed-routes.md with their `apis/edge-api/driver/serverless.yml` entries; keep `proof/`, `driver/`, `vehicle/`, `phone/`, `devices/`; fix `driver/src/driver/repository.container.test.ts` and `config.contract.test.ts`
- [X] T037 [P] shop: delete `apis/edge-api/shop/src/collection/`, `lib/courier-pickup.ts`, `fulfillments/no-delivery-window.guard.test.ts` and the `courier-handover` handler + `serverless.yml` entry; edit `today/{board,service,types,handler-support}.ts` (no collection or courier blocks), `orders/repository.ts`, `fulfillments/service.ts` (no `courier_handover` step) and their tests
- [X] T038 [P] orders: delete `apis/edge-api/orders/src/{handoff,consignments,delivery-move,arrival}/`, `orders/assignments.ts`, the courier-late sweep and the 9 handlers in contracts/removed-routes.md with their `serverless.yml` entries, `courier-alarms.contract.test.ts`; edit `orders/{repository,service}.ts` (no window, promise, ASAP, courier service, collection, consignment, hand-off, arrival, hub-late or courier-problem views/counts), `activity/order.ts`, `delivery-details/service.ts`, `orders/status.container.test.ts`; housekeeping without the stock hold time
- [X] T039 [P] admin: delete `apis/edge-api/admin/src/delivery/courier-services.*` and the 12 handlers in contracts/removed-routes.md with their `apis/edge-api/admin/serverless.yml` entries; strip groups, today switch, exclusions, courier reach and collection runs from `coverage.{service,repository,list}.ts` and `pricing.{service,repository}.ts` so they compile (the new behaviour comes in US7-US9)
- [X] T040 [P] customer erasure and ops: edit `apis/edge-api/customer/src/erasure/repository.ts`, `erasure.container.test.ts` and `apis/edge-api/ops/src/reapply-erasures.core.ts` - drop the removed courier/override tables, add `order_delivery_day_change`
- [X] T041 [P] notifications worker: edit `apis/edge-api/notifications/src/worker/email-sender.ts` and `receipts/{repository,sender}.ts` (+ `sender.test.ts`) to read no dropped column (no promise, ASAP, courier service, consignment); the day words come in US11

### Commerce on the new shape (A-16-A-18 skeleton, R11)

- [X] T042 Rewrite `apis/edge-api/commerce/src/checkout/quote.ts`: `toQuoteDTO` for the three shapes of contracts/commerce-checkout.md (Effy: `nextDay`, `choosableDays`, `cutoffAt` only while `nextDay` is today, one `fee`; courier: estimate + fee; none: `refusal`); delete `toEffyWindowsDTO` and window keys
- [X] T043 Replace `apis/edge-api/commerce/src/checkout/delivery-choice.ts` (+ test) with `resolveDeliveryDay(quote, input)`: validates `deliveryType`, `deliveryDate`, `deliveryChoice` (kept = the next day; chosen = in `choosableDays`) and `courierAccepted`, throwing `DeliveryChoiceError` with the codes of the contract; no packages or slot holds
- [X] T044 Edit `apis/edge-api/commerce/src/checkout/service.ts`, `store.ts`, `respond.ts`: the intent's order of checks per research R11; write `delivery_type`, `delivery_date`, `delivery_choice`, `courier_estimate` on the pending order; remove `captureDelivery`, slot holds, stock holds, `releaseHeldStock`, `slotHeldUntil`, `meterChoiceRefusal` window outcomes; rename `StockChangedError` → `item_unavailable`; respond 409 with a fresh quote for every refusal code
- [X] T045 Edit `apis/edge-api/commerce/src/orders/*` customer DTOs to `OrderDeliveryDTO {type, date, courierEstimate}`; delete arrivals, promise, ASAP, moves, compensation, collection, consignment tracking
- [X] T046 Update `apis/edge-api/commerce/src/checkout/checkout.container.test.ts`, `checkout.guard.test.ts`, `storage.container.test.ts` and `wire.contract.test.ts` for the new shapes (remove window/slot/stock-hold cases; behaviour cases are added per story)

### Clients: remove screens whose routes are gone (R1, A-30, A-31, A-37)

- [X] T047 [P] back-office: delete `apps/back-office/src/features/{dispatch,exceptions,hub,assign}/`, `features/delivery/{HubScreen.tsx,components/SlotsPanel.tsx,components/SlotsPanel.test.tsx}`, `features/delivery/coverage/{CourierPage,CourierPanel,CourierServicesPanel,GroupsPanel}.tsx`, `features/drivers/{capabilityRepo.ts,capabilityQueries.ts,components/CapabilityEditor.tsx,components/CoveragePanel.tsx,components/CoveragePanel.test.tsx}`, `features/orders/CourierScreen.tsx` (+ test), `features/orders/components/{ChangeDeliveryWindowDialog,EffyWindowDialog,DeliverByEffyDialog,SendByCourierDialog,ConsignmentBlock,CourierCollection,AssignmentLine}.tsx` (+ tests); remove their routes from `routes/{orders,hub,exceptions,settings}.tsx`, the sidebar, ⌘K and `features/live/routes.ts`
- [X] T048 [P] back-office: remove from `features/delivery/{DeliveryPages.tsx,repo.ts,queries.ts}` the windows and courier screens and every client method of a removed route; remove `DeliveryWindowsScreen`, `DeliveryCourierScreen`; drop the "Hub and runs" entry and the Delivery windows / Courier delivery entries from `features/settings/SettingsIndexScreen.tsx` (the new entries come in US7/US8)
- [X] T049 [P] back-office tours: in `apps/back-office/src/features/tours/tours.ts` delete the tours of the deleted pages (dispatch, round, exceptions, hub station, courier queue, delivery windows, courier delivery, hub and runs) and fix `tours.guard.test.ts` / `tours.test.ts` (A-39)
- [X] T050 [P] shop-web: delete `apps/shop-web/src/features/fulfillment/components/CourierPickup.tsx` (+ test) and `features/today/RunLine.tsx`; edit `features/today/{Panels,OrdersToday}.tsx`, `features/fulfillment/{OrderDetailScreen,components/LeftShop,components/OrderQueue,components/OrderTable,components/StateControl,components/PackBags,components/FulfilDialog}.tsx` and their tests to show no collection run, next-collection or courier hand-over; remove their tours
- [X] T051 [P] customer-web: delete `apps/customer-web/app/checkout/{EffyWindowOptions.tsx,EffyWindowOptions.test.tsx,CheckoutFlow.slots.test.tsx}` and `lib/delivery-choice.ts`; keep `CheckoutFlow.tsx` compiling with a placeholder delivery step that renders the quote's next day as text (replaced in US1)
- [X] T052 [P] customer app: delete `APP/features/checkout/presentation/{EffyWindowsView,DeliveryWindowWords}.kt`, `APP/features/checkout/domain/DeliveryWindowText.kt` and `commonTest/…/checkout/{EffyWindowsFixture,EffyWindowsViewTest,DeliveryChoiceTest}.kt`; map the regenerated DTOs in `APP/features/checkout/data/CheckoutMappers.kt` and `domain/Checkout.kt` so the app compiles with a placeholder day line (replaced in US1) (A-31)

**Checkpoint**: `pnpm -r typecheck` and every package's tests pass on the new schema (container tests on local Postgres with the migration applied); the customer app and the driver app both build.

---

## Phase 3: User Story 1 - Pay before the cut-off, get it today (P1) 🎯 MVP

**Goal**: a listed-postcode customer is told "Arrives today" with a countdown before the cut-off, the next delivery day
after it, and every later view repeats the stored day.

**Independent test**: with a test clock, check out before and after the cut-off; the quote, the order and every customer
surface show the day F1 gives.

### Tests

- [X] T053 [P] [US1] Write `apis/edge-api/shared/src/delivery/days.test.ts`: the SC-001 table with `test-clock.ts` - 10:59 / 11:00 / 11:01, closed weekday, closed date, warehouse closed day, warehouse pause starting tomorrow, both DST Sundays, days-ahead 0 and 30, nothing open for 60 days (A-10)
- [X] T054 [P] [US1] Write `apis/edge-api/shared/src/delivery/days.guard.test.ts` (R4, A-44): fails any file other than `days.ts` and the intent's locked count that compares with `cutoff_time`, reads `delivery_closed_date` / `closed_weekdays`, or counts orders by `delivery_date`
- [X] T055 [P] [US1] Add to `apis/edge-api/commerce/src/checkout/checkout.container.test.ts`: kept day before/after the cut-off, the stored `delivery_date`/`delivery_choice`, and `delivery_day_changed` when the cut-off passes between quote and intent (nothing written)

### Implementation

- [X] T056 [US1] In `apis/edge-api/shared/src/payments/finalize.ts` implement R3: a paid Effy order keeps its day; if paid after its `delivery_date` has passed, move it to the next delivery day through `changeDeliveryDay` with actor `checkout` (create `apis/edge-api/shared/src/delivery/day-change.ts` with the one writer here if US10 has not yet) and notify
- [X] T057 [US1] Emit `DeliveryQuotes{outcome}`, `DeliveryDayRefused{code}` and `NoDeliveryDay` from `apis/edge-api/commerce/src/checkout/service.ts` (Principle VII)
- [X] T058 [P] [US1] Create `apps/customer-web/app/checkout/DeliveryDayStep.tsx` (+ `DeliveryDayStep.test.tsx`): `arrivesLine(nextDay)`, the countdown from `cutoffAt` updated each minute by a client timer that re-quotes at zero (not a refresh timer: `check-no-refresh-timers.sh` must pass), the refusal sentence / no-day sentence for `none`; wire it into `CheckoutFlow.tsx`; send `deliveryType`, `deliveryDate`, `deliveryChoice: "next"`
- [X] T059 [P] [US1] Rewrite the delivery part of `apps/customer-web/app/checkout/CheckoutSkeleton.tsx` in the step's own shape (labels written, bones for the day and fee) (loading rule)
- [X] T060 [US1] customer-web refusals: on `delivery_day_changed` / `no_delivery_day` re-render from the body's quote and toast `DELIVERY_DAY_WORDS.dayChanged` in `apps/customer-web/app/checkout/CheckoutFlow.tsx` (+ test)
- [X] T061 [P] [US1] customer-web order views (A-29): `apps/customer-web/lib/order-summary.ts`, `components/receipt/ArrivalPanel.tsx` (rename to `DeliveryDayPanel.tsx`), `app/checkout/complete/page.tsx`, `app/(account)/orders/[id]/page.tsx` and the orders list show `deliverySummary` (day or courier sentence)
- [X] T062 [P] [US1] Create `APP/features/checkout/presentation/DeliveryDayWords.kt` and `commonTest/…/checkout/DeliveryDayWordsTest.kt` pinned to `packages/shared-types/src/delivery-day.fixtures.json` (as the old windows fixture was read)
- [X] T063 [US1] Customer app checkout: in `APP/features/checkout/{domain/Checkout.kt,presentation/CheckoutViewModel.kt,presentation/CheckoutScreen.kt}` show the next day and countdown (a ticking state in the ViewModel, re-quote at zero), send the new intent fields, handle `delivery_day_changed` / `no_delivery_day`; skeleton with `EffySkeletonText`; update `CheckoutViewModelTest.kt` and `CheckoutRowWordsTest.kt`
- [X] T064 [P] [US1] Customer app orders: `APP/features/checkout/presentation/{ReceiptScreen,OrdersScreen}.kt`, `domain/OrderStageWords.kt` and `presentation/DeliveryTypeWords.kt` show the day words; delete ASAP/window/arrival code
- [X] T065 [P] [US1] Analytics (A-43, R13): add `checkout_delivery_day_chosen {choice, daysAhead}` and delete the window/slot/date events in `apps/customer-web/lib/telemetry.ts` and the app's event taxonomy file; send it at Pay

**Checkpoint**: US1 works end to end with the seeded settings.

---

## Phase 4: User Story 2 - Choose a later day (P1)

**Goal**: "Choose another day" offers the choosable days; the chosen day is stored at the same fee.

**Independent test**: choose a later day, pay, see it on the order with the next day's fee.

- [X] T066 [P] [US2] Add to `checkout.container.test.ts`: a chosen day stored with `delivery_choice = 'chosen'`; same fee as the next day; a chosen day closed meanwhile → `delivery_day_changed`; a day outside `choosableDays` → `delivery_day_changed`; changing day on a second intent keeps one order and one counted place
- [X] T067 [P] [US2] Create `apps/customer-web/app/checkout/DayChooser.tsx` (+ test): "Choose another day" opens a calendar inside the step listing only `choosableDays` (shadcn Popover/Drawer per the overlay rules; guest-route lazy loading kept); choosing sends `deliveryChoice: "chosen"` (picking the next day sends `"next"`)
- [X] T068 [P] [US2] Create `APP/features/checkout/presentation/DeliveryDaySheet.kt`: an `EffySheet` listing the choosable days in day words; wire it into `CheckoutScreen.kt`/`CheckoutViewModel.kt`; `mobile-guard.sh` passes (A-32)
- [X] T069 [US2] Confirm the intent's refusal handling re-opens the chooser with the fresh quote's days on web (`CheckoutFlow.tsx`) and app (`CheckoutViewModel.kt`)

---

## Phase 5: User Story 3 - A full day moves to the next open day (P1)

**Goal**: the daily limit holds under concurrency; abandoned and cancelled orders give their place back.

**Independent test**: limit 10, 50 concurrent intents → exactly 10 on the day.

- [X] T070 [P] [US3] Write `apis/edge-api/commerce/src/checkout/days.container.test.ts`: 50 concurrent intents for 10 places, 20 runs, exactly 10 held (SC-002); review orders and courier orders not counted; an abandoned order (113's `abandonOrder`) and a cancelled order stop counting; raising the limit re-opens the day
- [X] T071 [US3] Implement the day lock in `apis/edge-api/commerce/src/checkout/store.ts` + `service.ts` (R2): `pg_advisory_xact_lock(hashtext('delivery_day:' || day))`, count with the `order_delivery_day_load_idx` predicate excluding the order itself, refuse `day_full` (with a fresh quote) before the provider is called, write `delivery_date` in the same transaction; review customers skip the lock
- [X] T072 [US3] Make `loadDayInputs` in `apis/edge-api/shared/src/delivery/days.ts` read per-day loads for the range in one query and treat full days as skipped/not choosable; emit `DayFull` when a quote skips a full day
- [X] T073 [P] [US3] customer-web and app: on `day_full` toast `DELIVERY_DAY_WORDS.dayFull` and show the fresh days (`CheckoutFlow.tsx`, `CheckoutViewModel.kt`) (+ tests)

---

## Phase 6: User Story 4 - The fee is one honest sum (P1)

**Goal**: F2 exactly; no surcharge; shown = charged.

**Independent test**: the ≥ 200-case grid matches the formula through quote, intent and simulator.

- [X] T074 [P] [US4] Rewrite `apis/edge-api/shared/src/delivery/engine.test.ts` for F2 (rounding up, clamp, free-over, small-order after rounding, heaviest band beyond the top) and `fee.guard.test.ts` (one sum; no surcharge or "today" word in the engine or quote) (A-11)
- [X] T075 [P] [US4] Write the fee grid in `apis/edge-api/shared/src/delivery/fee.container.test.ts`: ≥ 200 combinations of distance, weight and basket through `quote`, the intent's charge and the admin simulator, equal to the cent (SC-003)
- [X] T076 [US4] Ensure the basket for thresholds is items after promotions and never reduced by points, and delivery promotions still apply to the fee, in `apis/edge-api/commerce/src/checkout/service.ts` (+ a container case); `delivery_fee_changed` refuses with the fresh quote
- [X] T077 [P] [US4] Fee lines on web and app: `apps/customer-web` fee rows and `APP/features/checkout/presentation/DeliveryFeeWords.kt` without the window surcharge; free-delivery progress unchanged (`FreeDeliveryProgress.kt`)

---

## Phase 7: User Story 7 - Back-office sets the day rules (P1)

**Goal**: Settings › Delivery days edits cut-off, limit, days ahead, attempts, closed weekdays and closed dates.

**Independent test**: change each value; the next quote follows it.

- [X] T078 [US7] Rewrite the settings route in `apis/edge-api/admin/src/delivery/pricing.{service,repository}.ts` (or a new `settings.{service,repository}.ts` beside them) to contracts/admin-delivery.md: GET with closed dates and their paid-order counts; PUT validating every field at once (`Fields` pattern), audited, announced after commit (A-24, R10)
- [X] T079 [US7] Create `apis/edge-api/admin/src/functions/delivery-closed-date-add-v1-post.ts` and `delivery-closed-date-remove-v1-delete.ts` (+ `serverless.yml` entries; admin + manager): add returns `paidOrders`; 409 `closed_date_exists`; 422 for a past day
- [X] T080 [P] [US7] Container tests in `apis/edge-api/admin/src/delivery/settings.container.test.ts`: ranges refused, all seven weekdays refused, closed date with paid orders reports the count, audit rows written
- [X] T081 [US7] Rewrite `apps/back-office/src/features/delivery/DeliveryDaysScreen.tsx` (+ test) on the `@effy/web-kit` settings layout: cut-off, daily limit, days ahead, attempts limit, closed weekdays, closed dates list (add with note, remove, paid-order count shown on add); read-only for non-managers; activity drawer; skeleton in its own shape; client methods in `features/delivery/{repo,queries}.ts` (A-34)
- [X] T082 [US7] Settings index: "Delivery days" entry with the new hint in `apps/back-office/src/features/settings/SettingsIndexScreen.tsx`; group description without windows; rewrite the `settings.delivery` and delivery-days tours in `features/tours/tours.ts`, raising their versions (A-39)

---

## Phase 8: User Story 8 - Back-office prices delivery with plans and a simulator (P1)

**Goal**: Delivery fees: plans (Effy, courier per parcel), simulator with cost per drop, cost model, pricing point,
courier switch and estimate.

**Independent test**: create, simulate and activate plans of both kinds; quotes follow; the simulator matches the formula.

- [X] T083 [US8] Edit `apis/edge-api/admin/src/delivery/pricing.service.ts` `normalise`/save/activate: no today premium or slot premiums; `maxParcelGrams` required for courier; gap `courier_top_band_below_parcel`; small-order fields Effy-only
- [X] T084 [US8] Rewrite the simulator in `pricing.service.ts` to contracts/admin-delivery.md: Effy by postcode or km, courier by warehouse weights, steps per parcel, `parcels`, `costPerDrop` (F5) and `margin`; calls the engine only
- [X] T085 [US8] Pricing point move in the settings PUT recomputes computed distances in the same transaction and returns `distances`; courier switch and estimate saved there (R6)
- [X] T086 [P] [US8] Update `apis/edge-api/admin/src/delivery/pricing.container.test.ts` and `pricing.service.test.ts`: activation gaps, simulator equals the engine, cost per drop $10.80 at the launch cost model, pricing-point recompute leaves manual rows
- [X] T087 [US8] Rename the back-office page to "Delivery fees" and rebuild `apps/back-office/src/features/delivery/pricing/{PricingPanel,PlanEditor,FeeSimulator,ActivateDialog,planDraft,GapList,gapText}.tsx/ts` (+ tests): Effy and courier plans (courier: per-parcel base, weight bands, max parcel weight, optional free-over), simulator showing fee lines beside cost per drop and margin, a Cost model section, a Pricing point section, a Courier delivery section (switch + estimate); route `settings/delivery/pricing` kept, label and index entry "Delivery fees" (A-35)
- [X] T088 [US8] Rewrite the pricing tour in `apps/back-office/src/features/tours/tours.ts` (version raised) and the page's `data-tour` keys

---

## Phase 9: User Story 5 - Outside the list: courier, if the customer accepts (P2)

**Goal**: per-parcel courier fee, one line, an explicit accept step.

**Independent test**: unlisted postcode with courier on → panel + accept + pay; courier off → refusal sentence.

- [X] T089 [P] [US5] Add F3 to `apis/edge-api/shared/src/delivery/engine.ts` `courierFee(warehouseGrams[], basketCents, plan)` (parcels per warehouse, grams split evenly with the remainder spread, base + band per parcel, round, clamp, optional free-over) with `engine.test.ts` cases (exactly 22 kg vs 22.001 kg, two warehouses, free-over) (A-11, R5)
- [X] T090 [US5] Courier in `quote.ts`/`checkout/service.ts`: per-warehouse grams from the cart lines; `courier_not_accepted` without `courierAccepted: true`; `delivery_type_changed` both ways; container cases in `checkout.container.test.ts`
- [X] T091 [P] [US5] Rewrite `apps/customer-web/app/checkout/CourierDelivery.tsx` (+ `CheckoutFlow.courier.test.tsx`): `courierSentence(estimate)`, one "Courier delivery" line, an "Accept courier delivery" control enabling Pay
- [X] T092 [P] [US5] Customer app courier panel in `APP/features/checkout/presentation/CheckoutScreen.kt` + `CheckoutViewModel.kt` with the accept control; `mobile-guard.sh` (no package count)
- [X] T093 [P] [US5] Rewrite `apis/edge-api/shared/src/delivery/coverage.guard.test.ts` (one sentence, one reader of the list, no group/distance/reason on a customer contract) and `coverage.container.test.ts` (listed, unknown postcode, courier off, courier not ready, review-only)

---

## Phase 10: User Story 6 - Stock never blocks a sale (P2)

**Goal**: buy beyond the shelf; shelf stops at zero; to-buy recorded; only manual unavailable hides.

**Independent test**: buy 6 with 2 on the shelf; shelf 0, to-buy 4.

- [X] T094 [US6] In `apis/edge-api/shared/src/payments/finalize.ts` (A-14, R7): stop writing `fulfillment_item.unavailable_quantity` at payment; set `order_item.to_buy_quantity` per tracked line (shortfall per variant in line order), NULL for untracked; shelf `GREATEST(0, stock - qty)`; `StockDeducted{outcome: full|to_buy}`; container test in `apis/edge-api/shared/src/payments/finalize.container.test.ts`
- [X] T095 [P] [US6] `apis/edge-api/commerce/src/cart/{service,repository,respond}.ts`, `saved/*` and lists: remove quantity capping and stock-driven states; saved verdict `temporarily_unavailable` only for manual unavailable or warehouse paused/closed today (A-19); update their tests
- [X] T096 [P] [US6] `apis/edge-api/storefront/src` product/listing reads: no stock-driven availability or "only N left"; tests updated
- [X] T097 [P] [US6] customer-web: remove stock-based "out of stock" / "only N left" / capped-quantity UI on product, cart, saved and list components (A-30)
- [X] T098 [P] [US6] Customer app: remove stock states in `APP/features/catalog/domain/VariantSelection.kt`, `APP/core/presentation/VariantChips.kt`, `APP/features/saved/{domain/Saved.kt,presentation/SavedScreen.kt,data/HttpSavedRepository.kt}` and the cart (A-33)
- [X] T099 [US6] `item_unavailable` refusal on web and app re-renders the cart from the fresh quote (`CheckoutFlow.tsx`, `CheckoutViewModel.kt`) with a container case for a size marked unavailable between quote and intent

---

## Phase 11: User Story 9 - One flat postcode list (P2)

**Goal**: Coverage is one list with distances; no groups, today switch or exclusions.

**Independent test**: add, import, remove, check postcodes; checkout follows.

- [X] T100 [US9] Finish `apis/edge-api/admin/src/delivery/coverage.{service,repository,list}.ts` to contracts/admin-delivery.md (list, add/import with duplicates and malformed reported, manual distance, remove, check = checkout's answer) (A-25); update `coverage.container.test.ts`
- [X] T101 [US9] Rebuild `apps/back-office/src/features/delivery/coverage/{CoveragePanel,AddPlacesDialog,DistanceDialog,PostcodeChecker,list}.tsx/ts` (+ `CoveragePanel.test.tsx`) as one `DataTable` list with distance from the pricing point; no group column, today switch or courier panels (A-36); rewrite the coverage tour (version raised)

---

## Phase 12: User Story 10 - Staff change an order's day (P2)

**Goal**: one route, one writer, logged, announced, customer told.

**Independent test**: change a paid Effy order's day; order, log, customer views and notification follow.

- [X] T102 [US10] Create `apis/edge-api/shared/src/delivery/day-change.ts` `changeDeliveryDay(tx, {orderId, toDate, actor, reason})` (R9) - the one writer of `order.delivery_date` after the intent and of `order_delivery_day_change`; export from `delivery/index.ts` (if T056 created it, complete it here)
- [X] T103 [US10] Create `apis/edge-api/orders/src/delivery-day/{service,repository}.ts` and handlers `apis/edge-api/orders/src/functions/order-delivery-day-v1-post.ts` and `order-delivery-day-options-v1-get.ts` with `serverless.yml` entries (admin, manager, csa) per contracts/orders-delivery-day.md; after commit `announceOrder` and `notify(order_delivery_changed)` (A-21)
- [X] T104 [P] [US10] Container tests `apis/edge-api/orders/src/delivery-day/delivery-day.container.test.ts`: each refusal code, limit ignored, count moves to the new day, activity row, notification row, courier order refused
- [X] T105 [US10] Staff order DTO and activity (A-22): `apis/edge-api/orders/src/orders/{repository,service}.ts` return `StaffOrderDeliveryDTO`; `activity/order.ts` reads `order_delivery_day_change`
- [X] T106 [US10] Reword `order_delivery_changed` in `apis/edge-api/shared/src/notifications/catalogue.ts` ("Your delivery day changed" / "Tap to see the new day.", service category) and rewrite `packages/emails/templates/order-delivery-changed/{template.tsx,messages.en.json}` to state the new day with `arrivesLine` (A-41)
- [X] T107 [US10] Back-office order page (A-38): rewrite `apps/back-office/src/features/orders/components/DeliveryTypeSection.tsx` (+ test) to show delivery day, delivered by and fee lines (`FeeBreakdown.tsx`), add `ChangeDayDialog.tsx` (+ test; day picker from the options route, reason, stale guard) and wire it in `OrderDetailScreen.tsx`; remove window/move/courier actions; update `PackageRows.tsx`/`PackageJourney.tsx`; order-page tour version raised
- [X] T108 [P] [US10] Add the delivery-day route to `apis/edge-api/shared/src/live/change-map.guard.test.ts`'s expectations and confirm back-office `features/live/routes.ts` maps the announced kinds

---

## Phase 13: User Story 11 - What the customer reads afterwards (P2)

**Goal**: emails, receipts and terms say the day the same way.

**Independent test**: place an Effy and a courier order; read every surface and email.

- [X] T109 [P] [US11] Rewrite the delivery block of `packages/emails/templates/order-confirmation/{template.tsx,messages.en.json}` to the day line or courier sentence; delete `packages/emails/templates/order-with-courier/` (B-17 brings its successor); edit `order-running-late` and `order-out-for-delivery` to drop window wording; regenerate `templates/_generated/index.ts`; `packages/emails/test/catalog.test.ts` passes (A-40)
- [X] T110 [P] [US11] `apis/edge-api/notifications/src/receipts/{repository,sender}.ts` (+ `sender.test.ts`): receipts print `deliverySummary` words
- [X] T111 [P] [US11] Write `packages/legal-content/src/documents/terms-of-service/v2.md` and `delivery-policy/v2.md` (date 2026-12-18, version raised): delivery-day promise and cut-off, choosing a later day, courier as an estimate outside the list, the attempts rule (items refunded, fee kept), can't supply → full refund; each new paragraph marked `[GAP]`; update `packages/legal-content/src/manifest.json` and run `pnpm --filter @effy/legal-content legal:check` and `legal:gen` (A-42)

---

## Phase 14: Polish & Cross-Cutting

- [X] T112 [P] Rewrite `apis/edge-api/shared/src/delivery/delivery-type.guard.test.ts` (R8): who delivers read only from `order.delivery_type`; one writer (checkout's order insert)
- [X] T113 [P] Update `apis/edge-api/shared/src/lib/gateway-capacity.contract.test.ts`, `gateway-placement.contract.test.ts` and `docs/api/path-assignment.md` with the new route counts (contracts/removed-routes.md)
- [X] T114 [P] Terraform (operator applies): remove `EffyWindowsNoneDefined`, `StockBlocked`, `SlotBookings{over_capacity}` from `infra/envs/dev/commerce-alarms.tf`, add `NoDeliveryDay ≥ 1 in 15 min`; delete `infra/envs/dev/stock-holds.tf`, `courier-alarms.tf`, `dispatch.tf`; remove `wave-planner` and `courier-late-sweep` from `infra/envs/dev/background-functions.tf`; `terraform fmt` and `validate` only
- [X] T115 [P] Update `apis/edge-api/commerce/src/alarms.contract.test.ts` and any service's `config.contract.test.ts` for removed functions and metrics
- [X] T116 Run `bash scripts/check-shop-delivery-words.sh`, `check-driver-delivery-words.sh`, `mobile-guard.sh`, `check-no-refresh-timers.sh`, `pnpm --filter @effy/design-system test`, both consoles' `tours.guard`/`skeletons.guard`/`list-screens.guard`, `erasure.container.test.ts`, `pnpm -r typecheck`, every package test, the customer app `allTests` and a driver app compile; fix what fails (A-44, A-45)
- [X] T117 Dead-word sweep for 133's scope (SC-008): `rg -i "same-day|same_day|standard delivery|any_time|asap|slot|window_surcharge|today_premium|courier_service|consignment|stock_hold|today_offered|zone group|hub_lat"` over `apis`, `apps/customer-web`, `apps/back-office`, `apps/shop-web`, `APP`, `packages`; delete what remains, except driver-app code and the rounds tables C removes (record any deliberate leftover in `specs/133-delivery-days-checkout/baseline.md`)
- [X] T118 Add the 133 entry at the top of `FEATURE-HISTORY.md` (what changed, decisions R1-R17, defects found, what was verified, operator steps) and add 133 to CLAUDE.md's feature list; leave CLAUDE.md's "decided, not built" note and delivery sections for D-05, but correct any sentence 133 makes false (fee surcharge, windows, courier services, stock holds) with a one-line pointer to this spec
- [X] T119 Run quickstart.md §1 in full and record results in `specs/133-delivery-days-checkout/baseline.md`
- [X] T120 Hand the operator the exact commands of quickstart.md §2 (purge, migration, seed, the stack deploys in order, web apps, app build, Terraform apply for T114) and the §3 walk; Claude runs none of them (A-47)

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2** (blocks everything). Within Phase 2: T003-T007 → T008-T009; T010-T018 (types) before T019-T046
  (backend) before T047-T052 (clients). T034-T041 are parallel (different services) after T019-T033.
- **P1 stories**, in order: US1 (Phase 3) → US2 (4) and US3 (5) (both build on US1's step and intent) → US4 (6, can run
  beside US2/US3) → US7 (7) → US8 (8; needs US7's settings route for the pricing point and courier switch).
- **P2 stories**: US5 (9) needs US8's courier plan fields; US6 (10), US9 (11), US10 (12) are independent of each other
  after Phase 2; US11 (13) after US10 (the changed-day email) and US1 (day words).
- **Polish** last.

```text
Setup → Foundational ─┬─ US1 ─┬─ US2
                      │       └─ US3
                      ├─ US4
                      ├─ US7 ── US8 ── US5
                      ├─ US6
                      ├─ US9
                      └─ US10 ── US11 (also after US1)
                                         └── Polish
```

## Parallel Examples

- Phase 2 services: T034 (fleet), T035, T036 (driver), T037 (shop), T038 (orders), T039 (admin), T040, T041 together.
- Phase 2 clients: T047-T052 together.
- US1: T053, T054, T055 (tests) together; then T058, T059, T061, T062, T064, T065 together.
- US5: T089, T091, T092, T093 together.
- US6: T095-T098 together.

## Implementation Strategy

1. **MVP** = Phase 1 + Phase 2 + US1: customers check out to "Arrives today / tomorrow" at the seeded fee. Validate with
   T053/T055 and the walk's step 1.
2. Then US2-US4 (the rest of the customer promise), US7-US8 (the business can set it), then the P2 stories.
3. Each phase ends with its package tests green; nothing is deployed by Claude. The operator deploys once after Phase 14
   (the migration cannot be split: it drops what the old code reads).
