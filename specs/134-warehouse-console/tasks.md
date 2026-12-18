---
description: "Tasks for 134 - Warehouse Console (warehouse programme, spec B)"
---

# Tasks: Warehouse Console

**Input**: `specs/134-warehouse-console/` - [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md).

**Tests**: included. The success criteria (SC-001 buy-list sums, SC-002 1,000-package print, SC-003 one refund under 20
concurrent can't-supply requests, SC-005 one word per package, SC-006 word sweep, SC-008 return scans) need unit, guard and
container tests.

**Backlog**: every task cites its PRD ID (B-xx) and the research decision (Rn) it implements.

**Rules for whoever implements**: no legacy - delete, never hide or keep for compatibility; code names stay `shop`, people
read "warehouse"; one writer per fact; Effy's clock (`OPERATING_TZ`) for every day and cut-off; announce after commit;
never run migrations, seeds, deploys, `make legal-docs` or app releases - hand the user the commands (T104). Do not commit.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files, no dependency on an unfinished task.
- **[Story]**: US1-US10 from spec.md. Setup, Foundational and Polish tasks carry none.

Path prefixes used below: `SHOP/` = `apis/edge-api/shop/src/`, `SHARED/` = `apis/edge-api/shared/src/` (`@effy/edge-shared`),
`TYPES/` = `packages/shared-types/src/`, `SW/` = `apps/shop-web/src/`, `BO/` = `apps/back-office/src/`, `CAPP/` =
`apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/`, `DAPP/` =
`apps/driver-mobile/shared/src/commonMain/kotlin/com/effyshopping/driver/mobile/`.

---

## Phase 1: Setup

- [ ] T001 Record the baseline: run `pnpm -r typecheck`, `pnpm --filter @effy/shared-types test`, `pnpm --filter @effy/edge-shared test`, `pnpm --filter @effy/edge-shop test`, `pnpm --filter @effy/edge-orders test`, `pnpm --filter @effy/shop-web test`, `pnpm --filter @effy/back-office test`; write failures that exist before 134 into `specs/134-warehouse-console/baseline.md` (start from `specs/133-delivery-days-checkout/baseline.md`'s "Failing before 133" list)
- [ ] T002 Read FEATURE-HISTORY.md entries 055, 089, 090, 096, 099, 106, 107, 110, 120 and 133 (search their numbers) and list in `specs/134-warehouse-console/baseline.md` every guard, fixture, tour, alarm and script that names `unfulfillable`, `collected`, `unavailable_quantity`, refund proposals, `shop_run_figures`, `MAX_PICK_LISTS`, the shop refund route or the 60-minute ready promise (cross-check research R0, R8)

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the migration, the eight status words, the stored-state status map, and the removal of everything spec B
deletes, so the tree builds and its tests pass on the new schema before any new page is built.

### Database (B-02, B-03, B-04, R1, R8, R10)

- [ ] T003 Write `db/migrations/20261219090000_warehouse_console.sql` Up part 1 (warehouse location): add `shop.latitude`, `shop.longitude numeric(9,6)`; fill missing ones from the shop's `postcode` (most-addressed `public.locality` row with a point, ties by name - as `coverage_computed_distance_km` picks); then add `shop_location_pair_ck`, `shop_location_au_ck` (lat −44…−10, lng 112…154) and `shop_active_location_ck` (data-model.md "Changed: public.shop")
- [ ] T004 Migration Up part 2 (package states): map rows `collected` → `with_driver`, `unfulfillable` → `cant_supply`; rename `unfulfillable_reason` → `cant_supply_reason` (old free text moved to the new `cant_supply_note`, reason set to `other`); add `cant_supply_note`, `cant_supply_by_staff_id`, `courier_sent_at`, `courier_sent_by_staff_id`, `courier_tracking_url`; replace `shop_fulfillment_status_check` with the 12-state list and the old reason check with `shop_fulfillment_cant_supply_ck`, note/URL checks and `shop_fulfillment_sent_ck` (data-model.md "Changed: public.shop_fulfillment")
- [ ] T005 Migration Up part 3 (events, refunds, drops): widen `fulfillment_event.event_type` with `cant_supply`, `courier_sent`, `tracking_changed`, `bag_returned`; add refund reason `cant_supply`; drop `fulfillment_item.unavailable_quantity`, `public.shop_run_figures`, `shop_sales_hour.cant_supply_units`, `shop_picker_day.cant_units`, `public.refund_proposal_dismissal`; narrow `shop_attention_state_kind_check` (delete `refund_proposed` rows); remove `shop_pickup` from `package_handover_step_check`; delete notification rows of types `order_items_unavailable` and `shop_refund_proposed` and narrow any type CHECK that lists them
- [ ] T006 Migration Down: reverse T003-T005 per data-model.md "Down" (state mapping back, columns re-added with defaults, empty `shop_run_figures`), so `make db-down` works in dev
- [ ] T007 [P] Seeds: give every dev warehouse in `db/seeds/` a location from its postcode and say "warehouse" in any seeded name a person reads; remove `shop_run_figures` from `scripts/purge-orders.sh` and `scripts/reset-dev-data.sh`

### Shared types and words (B-16, R11, contracts/words.md)

- [ ] T008 Rewrite `TYPES/package-status.ts`: `PackageStatus` = `preparing, ready, with_driver, delivered, returning, could_not_deliver, sent_by_courier, cancelled`; `PACKAGE_STATUSES` order, `STATUS_WORD`, `STATUS_TONE` per contracts/words.md; `leastAdvanced` (cancelled only when all are; no `problem`); update `TYPES/package-status.test.ts` and `TYPES/package-status.guard.test.ts`
- [ ] T009 [P] Create `TYPES/warehouse-words.ts` (`WAREHOUSE_WORDS`, `CANT_SUPPLY_REASONS` with labels, `cantSupplyConfirm`) and `TYPES/warehouse-words.test.ts`; export from `TYPES/index.ts`
- [ ] T010 [P] Create `TYPES/shop-batch.ts` with `ShopBatchDTO`, `ShopBatchPackageDTO`, `ShopBuyListDTO`, `ShopCourierDTO`, `ReturnScanResultDTO`, `ShopReturnsDTO`, `CantSupplyRequest`, `CourierSentRequest` exactly as contracts/shop-api.md; export from `TYPES/index.ts`
- [ ] T011 [P] Edit `TYPES/order-stage.ts`, `TYPES/order-stage.fixtures.json`, `TYPES/order-stage.test.ts`: add `sent_by_courier` ("Sent by courier" / "On its way with the courier"), drawn at the `on_the_way` step
- [ ] T012 Edit `TYPES/shop-order.ts` and `TYPES/shop-order-console.ts`: remove `promise.readyBy`, `atRisk`, `unavailableCount`, `unavailableQuantity`, refund-proposal and refund types; add `deliveryDay`, `waitingForRest`, `cantSupply`, `courier` per contracts/shop-api.md "Changed"
- [ ] T013 [P] Edit `TYPES/notification-categories.ts` and its fixtures/test: shop `orders` and `stock` descriptions per contracts/staff-api.md

### Package state and status map (B-03, B-16, R1)

- [ ] T014 Rewrite `SHOP/fulfillments/types.ts`: `FulfillmentStatus` = the 12 states; `REQUESTABLE_TRANSITIONS` = `picking`, `ready_for_pickup`; `LEGAL_TRANSITIONS` per data-model.md (incl. `returned → ready_for_pickup`, `ready_for_pickup → sent_by_courier` courier-only, C's edges); export `DEPARTED_STATUSES` and `STILL_COMING` (exclude `cant_supply`, `withdrawn`); `DeliveryPromise` → `{ deliveredBy, day }`
- [ ] T015 Rewrite `SHARED/status/status.ts`, `SHARED/status/sql.ts`, `SHARED/status/facts.ts`: `packageStatus` maps the stored state (+ the order's cancel cause for `withdrawn`) to the 8 words and detail lines of contracts/words.md; `PACKAGE_STATUS_FACTS` reads only `shop_fulfillment` and the order's cancellation cause (refund actor/reason) - no `driver_round`, `round_*`, `hub_checkin`, `package_hold`, `delivery_attempt_failure`, `package_arrival`; update their tests
- [ ] T016 Rewrite `SHARED/status/customer-stage.ts` (+ test): `pending` → confirmed; `received`/`picking` → packing; `ready_for_pickup`/`returned` → scheduled; `with_driver` → on_the_way; `delivered` → delivered; `sent_by_courier` → sent_by_courier; `returning`/`could_not_deliver` → attempt_failed; not coming = `cant_supply`, `withdrawn` (edit `SHARED/lib/order-completion.ts` `NOT_COMING` to match)
- [ ] T017 Update every caller of the status facts to the new shape: `SHOP/orders/repository.ts`, `SHOP/today/board.ts` (status only; board rewrite is US10), `apis/edge-api/orders/src/orders/{repository,service}.ts`, `SHARED/review/demo-work.ts`, `SHARED/lib/custody.ts`, `SHARED/phones/roster.ts` and any other `grep -rn "PACKAGE_STATUS_FACTS\|factsOf\|collected\|unfulfillable" apis/edge-api` hit outside tests
- [ ] T018 [P] Update `packages/web-kit/src/console/PackageStatusPill.tsx` and `packages/web-kit/src/patterns/StatusWord.tsx` (+ tests) to the 8 words and tones

### Deletions (B-10 remainder, R8, Clarification 2)

- [ ] T019 Delete "packed short": remove `unavailableQuantity` from `SHOP/orders/repository.ts` picks upsert, `POST /shop/v1/orders/{id}/picks` validation, DTO mapping and tests; delete `emptyShelfFromPick` and the `tellItemsUnavailable` call in `SHOP/fulfillments/repository.ts`; delete `tellItemsUnavailable` in `SHARED/notifications/customer-notices.ts`, type `order_items_unavailable` in `SHARED/notifications/catalogue.ts`, the template `packages/emails/templates/order-items-unavailable/` and its registration (`packages/emails/src/catalog.ts`, `templates/_generated/*` regenerated, `apis/edge-api/notifications/src/worker/email-sender.ts`)
- [ ] T020 Delete refund proposals: `SHARED/lib/refund-proposals.ts` and its export in `SHARED/index.ts`; attention kind `refund_proposed` in `SHOP/attention/evaluator.ts`, `SHOP/today/{types,service}.ts`; `shop_refund_proposed` in `SHARED/notifications/catalogue.ts`; `apis/edge-api/orders/src/functions/refund-proposal-dismiss-v1-post.ts`, its `orders/serverless.yml` entry and the proposals panel/queries in `BO/features/orders/` (RefundPanel and order DTO `proposals`); update `apis/edge-api/orders/src/config.contract.test.ts`
- [ ] T021 Delete the warehouse line refund: `SHOP/functions/order-refund-v1-post.ts`, its `apis/edge-api/shop/serverless.yml` entry (`orderRefundV1`), `SW/features/fulfillment/components/RefundSheet.tsx` and its use in `SW/features/fulfillment/OrderDetailScreen.tsx`; in `SHARED/payments/refunds/service.ts` remove the shop line-refund issue path (keep `actorKind "shop"` - can't supply's cancellation uses it, R5)
- [ ] T022 Delete the placement promise: `SHOP/fulfillments/promise.ts` (+ test), `readyBy`/`atRisk` in `SHOP/fulfillments/{repository,handler-support}.ts`, `SHOP/orders/{types,repository,handler-support}.ts`, `SHOP/insights/service.ts`; order the queue by `delivery day` (Effy: `order.delivery_date`; courier: the batch day of R2) then order number; remove at-risk styling in `SW/features/fulfillment/components/{OrderQueue,OrderTable,OrderWait}.tsx`
- [ ] T023 Remove `unfulfillable` from `SHOP/fulfillments/service.ts` (`transition` no longer takes a reason) and `SHOP/functions/fulfillment-status-v1-post.ts`; delete the old "Can't supply…" record-a-shortfall UI in `SW/features/fulfillment/components/{PickLine,AdjustLineDialog,FulfilDialog,StateControl}.tsx` (the new whole-order Can't supply is US4)
- [ ] T024 [P] Delete `announceCollectionShops` from `SHARED/live/dispatch.ts` and `SHARED/live/index.ts`, and its calls in `apis/edge-api/driver/src/functions/driver-duty-v1-post.ts` and `apis/edge-api/fleet/src/lib/live.ts`; in `SHARED/live/order-moves.ts` add ops `dispatch` to a move into `ready_for_pickup`, `returned` or a cancellation (R8, R14)
- [ ] T025 Remove the "collection" and "arrival" activity sources from `SHOP/orders/service.ts` `toEntry` and its SQL in `SHOP/orders/repository.ts`, and from `apis/edge-api/orders/src/activity/order.ts`
- [ ] T026 [P] Export `cutoffInstant(day, settings)` from `SHARED/delivery/days.ts` (the instant of a day's cut-off on Effy's clock, DST-safe) with unit cases in `SHARED/delivery/days.test.ts`; `days.guard` must allow it as the only cut-off computation

**Checkpoint**: `pnpm -r typecheck` and every package's unit tests pass; the shop console still opens on the new states.

---

## Phase 3: User Story 1 - The day's batch (P1) 🎯 MVP

**Goal**: a warehouse sees today's (and any choosable day's) packages, as a live preview before the cut-off and fixed at it.
**Independent test**: with a test clock, pay orders before and after the cut-off; the batch grows, then reads "Fixed at
11:00" with exactly the warehouse's packages; late and moved orders show as changes.

- [ ] T027 [US1] Create `SHOP/batch/repository.ts`: `readBatch(shopId, date, cutoffs)` - Effy packages by `order.delivery_date`, courier packages paid in `(cutoff(D−1), cutoff(D)]`, the cancelled ones, `waitingForRest`, live bag count, change flags from `paid_at` and `order_delivery_day_change` (incl. moved-away rows) - per research R2; status through the shared map (`forShop`)
- [ ] T028 [US1] Create `SHOP/batch/service.ts`: date default today (Effy's clock), range past … today + `daysAhead` (422 `date_out_of_range`), `state`/`fixedAt` via `cutoffInstant`, `closed` from the warehouse's closed days/pause, counts by word/by deliverer
- [ ] T029 [US1] Create `SHOP/functions/batch-v1-get.ts` (record gate, both roles) and its `serverless.yml` entry `GET /shop/v1/batch`
- [ ] T030 [P] [US1] Write `SHOP/batch/batch.container.test.ts` (part 1): before/after cut-off, courier assignment by first cut-off, late confirmation flagged, staff day change into and out of a fixed batch, cancelled shown, another warehouse's packages never listed
- [ ] T031 [US1] Create `SW/features/batch/{repo,queries}.ts` and `SW/features/batch/BatchScreen.tsx` (+ `BatchScreenSkeleton` in the page's own shape): day switcher, "Not final"/"Fixed at", count row (not cards), `StaticTable` of packages with `PackageStatusPill`, "Courier - send by hand", "Waiting for the rest of the order", change badges; route `SW/routes/batch.tsx` (`/batch?date=`), nav item "Today's batch" in `SW/components/layout/nav.ts`; live: `SW/features/live/routes.ts` maps shop `orders` to the batch keys
- [ ] T032 [P] [US1] Tests `SW/features/batch/__tests__/batch.test.tsx` (preview vs fixed, change badges, closed day)
- [ ] T033 [US1] Tour `batch` (BT, contracts/words.md) in `SW/features/tours/tours.ts` with `data-tour` keys on BatchScreen; copy its table into `specs/106-guided-tours/spec.md`

**Checkpoint**: US1 alone is demonstrable.

---

## Phase 4: User Story 2 - Buy list (P1)

**Goal**: one summed list of what the batch needs and what to buy. **Independent test**: totals equal the sums of the
batch's live lines and their "to buy" quantities; unknown shelf → "Check the shelf".

- [ ] T034 [US2] Add `readBuyList(shopId, date, …)` to `SHOP/batch/repository.ts` per research R3 (still-coming lines only; group by variant; `quantity`, `toBuy`, `unknownLines`; storage order frozen, chilled, ambient, then name; `toBuyOnly` filter)
- [ ] T035 [US2] Create `SHOP/functions/batch-buy-list-v1-get.ts` and its `serverless.yml` entry `GET /shop/v1/batch/buy-list`
- [ ] T036 [P] [US2] Extend `SHOP/batch/batch.container.test.ts` (part 2): sums equal line sums (SC-001), cancelled lines excluded, NULL to-buy counted as unknown
- [ ] T037 [US2] Create `SW/features/batch/BuyListScreen.tsx` (+ skeleton) with grouped `StaticTable`, "To buy only", "Check the shelf", and a print sheet `SW/features/batch/printBuyList.ts` headed with warehouse, day, "Fixed at …"/"Not final", printed time; route `SW/routes/batch.buy-list.tsx`; nav item "Buy list"; PostHog `buy_list_printed`
- [ ] T038 [P] [US2] Tests `SW/features/batch/__tests__/buy-list.test.tsx`; tour `buy-list` (BL) in `SW/features/tours/tours.ts` + `specs/106-guided-tours/spec.md`

---

## Phase 5: User Story 3 - Pack sheets, bags and Ready (P1)

**Goal**: print every package's sheet in one go; Ready keeps the bag gate and completes the order. **Independent test**: a
1,000-package batch prints every sheet; a two-warehouse order completes only after the second Ready.

- [ ] T039 [US3] Rewrite `SHOP/pick-lists/repository.ts` as pack sheets (R4): `date` (batch, R2 rules) or `fulfillmentId`; states `pending, received, picking, ready_for_pickup, returned`; cursor `after` + `limit` ≤ 250; each line `toBuy`; delete `MAX_PICK_LISTS`, `COUNT_AWAITING` and the `more` reply; update `SHOP/functions/pick-lists-v1-get.ts`
- [ ] T040 [US3] In `SHOP/fulfillments/repository.ts` keep the ready gate; when the move into `ready_for_pickup` leaves no live package of the order preparing, the order is complete - `notifyPackedWhenLast` uses the new state sets (`PACKED` = `ready_for_pickup`, `returned`, departed states); announce via `announceMoves` (ops `orders` + `dispatch`, T024)
- [ ] T041 [P] [US3] Container tests in `SHOP/fulfillments/packed.container.test.ts`: two-warehouse completion, reopen Ready → not complete, courier Ready never announced to drivers; and in `SHOP/batch/batch.container.test.ts` (part 3): pack sheets for a 1,000-package batch page to the end with each package once (SC-002)
- [ ] T042 [US3] Create `SW/features/batch/PackSheetsScreen.tsx` (+ skeleton) and rewrite `SW/features/today/printPickLists.ts` → `SW/features/batch/printPackSheets.ts`: fetch every page, print one sheet per package, "Not on shelf - buy from supplier" marks; single-package print from the order page (`SW/features/fulfillment/OrderDetailScreen.tsx`); route `SW/routes/batch.pack-sheets.tsx`; nav item "Pack sheets"; PostHog `pack_sheets_printed`; EMF `PackSheetsPrinted` in the handler
- [ ] T043 [US3] Show "Waiting for the rest of the order" on `SW/features/fulfillment/OrderDetailScreen.tsx` and the queue rows; remove "picked short" counts everywhere in `SW/features/fulfillment/`
- [ ] T044 [P] [US3] Back-office order page: `BO/features/orders/components/PackageRows.tsx` shows each package's warehouse name, word and "Ready"/"Preparing", naming the warehouse still preparing (contracts/staff-api.md); orders service DTO in `apis/edge-api/orders/src/orders/{repository,service}.ts`; update `PackageRows.test.tsx`
- [ ] T045 [P] [US3] Tests `SW/features/batch/__tests__/pack-sheets.test.tsx`; tour `pack-sheets` (PS2) + rewritten `order` tour steps OD 2/4/10 in `SW/features/tours/tours.ts` and `specs/106-guided-tours/spec.md`

---

## Phase 6: User Story 4 - Can't supply (P1)

**Goal**: a manager or staff member cancels and fully refunds the whole order in one step. **Independent test**: staff
marks a two-warehouse order's package "Can't supply"; one refund (card + points), both packages Cancelled, customer and
other warehouse told.

- [ ] T046 [US4] Extend `SHARED/payments/refunds/repository.ts` `cancelOrder` and `CancelInput` with `cantSupply?: { fulfillmentId, shopId, staffId, reason, note }` (R5): package must be the caller's; departed = `DEPARTED_STATUSES`; this package → `cant_supply` (+ reason, note, staff) and the others → `withdrawn` in the existing statement order; event rows; on an open dispute with `cantSupply`, cancel anyway and record the cancellation refund `held`; refund `reason = 'cant_supply'`
- [ ] T047 [US4] Extend `SHARED/payments/refunds/service.ts` `cancel`: pass `cantSupply`, map `AlreadyCancelledError` to a distinct result for the shop (409 `already_cancelled`) while staff/customer keep 200; call `tellOrderNotSupplied` instead of `tellOrderCancelled` for this cause; EMF `CantSupply{reason}`
- [ ] T048 [US4] Notifications: in `SHARED/notifications/catalogue.ts` add `order_not_supplied` (customer, `important`) and `shop_order_cancelled` (shop, `orders`); in `SHARED/notifications/customer-notices.ts` add `tellOrderNotSupplied(db, orderId)` and `tellWarehousesCancelled(db, orderId, exceptShopId)` (staff of every other shop on the order); email template `packages/emails/templates/order-not-supplied/{template.tsx,messages.en.json}`, regenerate `templates/_generated`, register in `packages/emails/src/catalog.ts` and `apis/edge-api/notifications/src/worker/email-sender.ts`
- [ ] T049 [US4] Create `SHOP/functions/fulfillment-cant-supply-v1-post.ts` (both roles; body validation `reason` ∈ `CANT_SUPPLY_REASONS`, `note` ≤ 300 and required for `other`; 409 `already_cancelled` / `already_left`; 422 `reason_invalid` / `note_required`) calling `refundService.cancel({ actorKind: "shop", … , cantSupply })`; `serverless.yml` entry `POST /shop/v1/fulfillments/{id}/cant-supply`; announce as cancel does
- [ ] T050 [US4] Write `SHOP/fulfillments/cant-supply.container.test.ts`: staff and manager allowed; whole order cancelled; card + points refunded once; promotion use released; **20 concurrent requests from two warehouses → one refund** (SC-003); departed package → 409; disputed payment → cancelled and refund `held`; notification rows for the customer and only the other warehouse; another warehouse's package → not found
- [ ] T051 [US4] Create `SW/features/fulfillment/components/CantSupplyDialog.tsx` (`AlertDialog`, reason radio from `CANT_SUPPLY_REASONS`, note for Other, `cantSupplyConfirm` words, "Cancel and refund"), offered on `OrderDetailScreen.tsx` and on batch rows (FR-039) while not departed; refusal toasts from `SW/features/fulfillment/errorText.ts`; PostHog `cant_supply_confirmed {reason}`
- [ ] T052 [P] [US4] Tests `SW/features/fulfillment/__tests__/cant-supply.test.tsx` (confirm step, Other needs a note, hidden once departed, already-cancelled message)
- [ ] T053 [US4] Back-office: order DTO `cancelCause`, `cantSupplyWarehouse`, package `cantSupply` in `apis/edge-api/orders/src/orders/{repository,service}.ts`; activity entry "Couldn't supply - {warehouse} - {reason}" in `apis/edge-api/orders/src/activity/order.ts`; show it on `BO/features/orders/OrderDetailScreen.tsx` / `components/PackageRows.tsx` (+ tests)
- [ ] T054 [P] [US4] Customer surfaces: the cancelled order says "Cancelled" (existing) and the refund as today; verify `apps/customer-web/app/(account)/orders/[id]/page.tsx` and `CAPP/features/checkout/presentation/OrdersScreen.kt` need no change beyond T011, else edit

---

## Phase 7: User Story 7 - Every screen says "Warehouse" (P1)

**Goal**: no user-facing "shop" anywhere staff or drivers read. **Independent test**: `check-warehouse-words.sh` passes and
the walk finds none.

- [ ] T055 [US7] Write `scripts/check-warehouse-words.sh` + `scripts/warehouse-words.allow` per research R9 (string literals and JSX text with a space and `shop`/`shops`, or exactly `Shop`/`Shops`; `shopping`/`shopper` never match; tests and comments skipped; allow-list lines `path:pattern # reason`); add it to the root `package.json` guard script and CI where the other word guards run
- [ ] T056 [P] [US7] Rename user-facing words in `apps/shop-web/src/**` (pages, nav group "Warehouse", toasts, empty states, error texts, print sheets, notification settings), keeping identifiers; `apps/shop-web/index.html` `<title>Effy Warehouse</title>`, `apps/shop-web/vite.config.ts` manifest `name`/`short_name` "Effy Warehouse"
- [ ] T057 [P] [US7] Rename user-facing words in `apps/back-office/src/**` (every page, column, filter, toast, refusal text, audit/activity words)
- [ ] T058 [P] [US7] Rename user-facing words in `packages/web-kit/src/**` and `packages/design-system` stories/strings a person reads
- [ ] T059 [P] [US7] Rename words in server-side refusal and activity messages of `apis/edge-api/shop/src/**`, `apis/edge-api/admin/src/**`, `apis/edge-api/orders/src/**`, and `SHARED/notifications/**` titles/bodies (incl. `shop_out_of_stock`/`shop_low_stock` → "None on shelf"/"Low on shelf"); update tests that assert the words
- [ ] T060 [P] [US7] Rename words in `packages/emails/templates/**` (incl. `shop-welcome` and staff emails) and regenerate `templates/_generated`
- [ ] T061 [P] [US7] Rename user-facing words in `apps/driver-mobile/shared/src/commonMain/**` ("1 shop" → "1 warehouse", "After the last shop", …); `DAPP/features/delivery/domain/Delivery.kt` milestone values follow T008; `./gradlew :shared:compileAndroidMain` and the driver host tests pass
- [ ] T062 [P] [US7] Documents: `packages/legal-content/src/documents/refunds-returns/v3.md` ("until we start preparing it", "before it leaves us" - never "warehouse"), `driver-privacy/v2.md` and `driver-terms/v2.md` ("warehouses"); new versions and dates; `pnpm --filter @effy/legal-content test` and `legal:gen` for the apps' built-in copies
- [ ] T063 [P] [US7] Stock words (FR-040): "Out of stock" → "None on shelf", "Below reorder point"/"running low" → "Low on shelf" on `SW/features/catalog/{AvailabilityScreen,StockControls,StockDialogs}.tsx`, `TYPES/shop-availability.ts` filter labels, `BO/features/shops/ShopStockPanel.tsx`; "Unavailable" used only for the manual switch
- [ ] T064 [US7] Rewrite every shop-web tour whose words say "shop" (welcome, today, orders-queue, orders-table, order, catalog, product-new, product, availability, insights*, team, notifications, settings-notifications, settings-printing) per contracts/words.md, raising each `version`; update the tables in `specs/106-guided-tours/spec.md` word for word; `SW/features/tours/tours.test.ts` and `tours.guard.test.ts` pass
- [ ] T065 [US7] Run `bash scripts/check-warehouse-words.sh` to zero hits (allow-list only for named non-place uses) and record the count before/after in `specs/134-warehouse-console/baseline.md`

---

## Phase 8: User Story 8 - Back-office manages warehouses (P1)

**Goal**: Warehouses list and page with a required location. **Independent test**: activation without a location is
refused; with one it succeeds; out-of-range and swapped pairs are refused.

- [ ] T066 [US8] `apis/edge-api/admin/src/shops/{types,repository,service}.ts`: `latitude`/`longitude` on read, create and update (both or neither, ≤ 6 places, AU bounds → 422 `location_out_of_range`); clearing on an active warehouse → 422 `location_required_while_active`; status → active without a location → 409 `location_required`; audit entries; words say "warehouse"
- [ ] T067 [P] [US8] Tests: `apis/edge-api/admin/src/shops/service.test.ts` cases and a container case in `apis/edge-api/admin/src/shops/list.container.test.ts` (activation refused, accepted, range)
- [ ] T068 [US8] Review sets (129): where `SHARED/review/*` creates or reactivates a demo shop, write a location from its postcode (same rule as T003); update `SHARED/review/review.container.test.ts`
- [ ] T069 [US8] Back-office: rename `BO/routes/shops.tsx` → `BO/routes/warehouses.tsx` (paths `warehouses`, `warehouses/$shopId`; nav "Warehouses"; every link to the old path); `BO/features/shops/ShopDetailScreen.tsx` edit form gains Location (Latitude, Longitude, paste "lat, lng" helper) and shows the refusals of T066; list column for location set/not set
- [ ] T070 [P] [US8] Tests in `BO/features/shops/` for the location field and refusals; tours `warehouses` and `warehouse` (new keys, with the Location step) in `BO/features/tours/tours.ts`, every other back-office tour whose words say "shop" raised; tables in `specs/107-backoffice-guided-tours/spec.md`; `BO/features/tours/tours.test.ts` passes

---

## Phase 9: User Story 9 - One list of package statuses (P1)

**Goal**: every staff surface shows one of the eight words. **Independent test**: drive a package through each state
(fixtures for spec C's) - shop-web, back-office and the driver app show the same word.

- [ ] T071 [US9] `SHARED/status/status.test.ts`: a table test of every stored state × cancel cause → word and detail (SC-005)
- [ ] T072 [P] [US9] shop-web: replace any local status mapping with `PackageStatusPill` in `SW/features/fulfillment/components/{OrderTable,LeftShop,OrderQueue,OrderPill}.tsx`; "Left the shop" lane → "Left the warehouse" listing `with_driver`, `sent_by_courier`, `delivered`; `SW/features/fulfillment/StateControl.test.tsx` updated
- [ ] T073 [P] [US9] back-office: orders list status facet and `BO/features/orders/{OrdersListScreen,OrderDetailScreen}.tsx`, `components/PackageJourney.tsx` on the 8 words; delete hub/collection steps from `PackageJourney.tsx`
- [ ] T074 [P] [US9] Edit `scripts/check-shop-delivery-words.sh` to also fail "At hub", "Out for delivery", "With carrier", "collection run", "Next collection" on warehouse screens; run it and `scripts/check-driver-delivery-words.sh`
- [ ] T075 [US9] Customer stage: `apis/edge-api/commerce/src/orders/repository.ts` passes `sent_by_courier` through; `CAPP/features/checkout/domain/OrderStageWords.kt` gains the stage and its host test pins it to `order-stage.fixtures.json`; customer-web order pages draw the new stage from the shared words

---

## Phase 10: User Story 5 - Courier: send by hand (P2)

**Goal**: courier packages are listed, marked Sent with an optional link, and the customer is told once. **Independent
test**: a two-warehouse courier order says "Sent by courier" with both links only after the second Sent; a link edit sends
nothing.

- [ ] T076 [US5] Create `SHOP/courier/repository.ts` and `SHOP/courier/service.ts` (R6): list to send (courier orders' packages in `ready_for_pickup`, oldest paid first, recipient, address, bag count) and sent in 14 days; `markSent(fulfillmentId, staff, trackingUrl?, changeId)` - from `ready_for_pickup` on a courier order → `sent_by_courier` + columns + `recordHandovers(step 'courier_handover', method manual, actor shop_staff)` per live bag + event `courier_sent`; on `sent_by_courier` replace the link (event `tracking_changed`); refusals `not_courier`, `not_ready`, `already_cancelled`, `tracking_url_invalid`
- [ ] T077 [US5] Customer notice: `tellSentByCourier(db, orderId)` in `SHARED/notifications/customer-notices.ts` under a per-order advisory lock, sent once when no courier package of the order is unsent; type `order_sent_by_courier` in `SHARED/notifications/catalogue.ts`; email template `packages/emails/templates/order-sent-by-courier/` with the links (regenerate, register as T048)
- [ ] T078 [US5] Create `SHOP/functions/courier-v1-get.ts` and `SHOP/functions/fulfillment-courier-sent-v1-post.ts` with `serverless.yml` entries `GET /shop/v1/courier`, `POST /shop/v1/fulfillments/{id}/courier-sent`; announce shop/ops/customer `orders` after commit; EMF `CourierSent{link}`
- [ ] T079 [US5] Customer order DTO: `courierTracking: string[]` in `apis/edge-api/commerce/src/orders/repository.ts` (filled only when every courier part is sent); `TYPES/` customer order type; `pnpm --filter @effy/shared-types commerce-contract:gen` and `:check`
- [ ] T080 [P] [US5] Write `SHOP/courier/courier.container.test.ts`: Ready-only, courier-only, link rules, hand-over rows once per bag, link edit without a second notification, customer notified once after the second of two parts, tracking links only then
- [ ] T081 [US5] Create `SW/features/courier/{repo,queries}.ts`, `SW/features/courier/CourierScreen.tsx` (+ skeleton): "To send" `StaticTable` with address and Mark sent (dialog with optional link, `trackingInvalid` words), "Sent recently" with edit link; route `SW/routes/courier.tsx`; nav item "Courier to send" with a count badge; PostHog `courier_sent {with_link}`
- [ ] T082 [P] [US5] Tests `SW/features/courier/__tests__/courier.test.tsx`; tour `courier` (CS) in `SW/features/tours/tours.ts` + `specs/106-guided-tours/spec.md`
- [ ] T083 [US5] Customer surfaces: "Sent by courier" with "Track parcel" links / "Tracking will follow by email" on `apps/customer-web/app/(account)/orders/[id]/page.tsx` and `CAPP/features/checkout/presentation/{OrdersScreen,ReceiptScreen}.kt` (+ mapper in `CAPP/features/checkout/data/CheckoutMappers.kt`); tests on both
- [ ] T084 [P] [US5] Back-office order page shows the sent time and link per courier package (`BO/features/orders/components/PackageRows.tsx`); activity "Sent by courier" in `apis/edge-api/orders/src/activity/order.ts`

---

## Phase 11: User Story 6 - Returned bags (P2)

**Goal**: warehouse staff scan returned bags in; a package is back when every bag is. **Independent test**: fixture
packages in `returning` - right-warehouse scans accepted once, wrong-warehouse refused (SC-008).

- [ ] T085 [US6] Create `SHOP/returns/repository.ts` and `SHOP/returns/service.ts` (R7): `scan(staff, changeId, reads)` - `recordReads(surface 'shop_web', step 'return', judge)` with the judge (live bag, this shop's package in `returning`) and `recordHandovers(step 'return', actor shop_staff)` for accepted bags; when every live bag has a return hand-over newer than the last move to `returning`, move the package to `returned` (event `bag_returned` per bag, `state_changed` for the package) in the same transaction; `list(shopId)` - coming and recent (14 days) with attempt number and `next`
- [ ] T086 [US6] Create `SHOP/functions/returns-scan-v1-post.ts` and `SHOP/functions/returns-v1-get.ts` with `serverless.yml` entries `POST /shop/v1/returns/scan`, `GET /shop/v1/returns`; announce shop `orders` and ops `orders` + `dispatch` when a package completes; EMF `BagsReturned{outcome}`
- [ ] T087 [P] [US6] Write `SHOP/returns/returns.container.test.ts` with fixture packages in `returning` (written directly - spec C writes them later): right/wrong warehouse, not returning, unknown code, repeat scan, partial then complete, `could_not_deliver` listed as dispose
- [ ] T088 [US6] Create `SW/features/returns/{repo,queries}.ts` and `SW/features/returns/ReturnsScreen.tsx` (+ skeleton): scan box using the existing scanner hook (handheld + camera as on the order page), per-read result lines, "Coming back" and "Returned" lists with "Will be retried"/"Could not deliver - dispose of the goods"; route `SW/routes/returns.tsx`; nav item "Returned bags"; PostHog `return_scanned {outcome}`
- [ ] T089 [P] [US6] Tests `SW/features/returns/__tests__/returns.test.tsx`; tour `returns` (RB) in `SW/features/tours/tours.ts` + `specs/106-guided-tours/spec.md`
- [ ] T090 [P] [US6] `SHARED/labels/labels.guard.test.ts`: the return scan and Sent are listed callers of the one read/hand-over writers

---

## Phase 12: User Story 10 - Today and Insights without collection runs (P2)

**Goal**: Today is the batch summary; Insights and activity have no run figures. **Independent test**: Today and Insights
show no collection runs, "ready before the driver" or short figures.

- [ ] T091 [US10] Rewrite `SHOP/today/{board,repository,service,types}.ts`: today's batch summary (state, `cutoffAt`, counts by word, waiting for the rest), courier to send, bags coming back, surviving sections (new orders, team, stock alerts); delete collection-run and courier-pickup blocks; update `SHOP/today/*.test.ts` and `repository.container.test.ts`
- [ ] T092 [US10] Rewrite `SW/features/today/{TodayScreen,StatusBrief,NeedsYou,Panels,OrdersToday,QuickActionsSheet}.tsx` and `model.ts` on the new Today shape (cut-off countdown with `countdownLine`-style words, links to batch, buy list, pack sheets, courier, returns; "Print pack sheets"); `SW/features/today/today-refusals.guard.test.ts`, `__tests__/today.test.tsx`, `quick-actions.test.tsx` updated; skeleton matches
- [ ] T093 [US10] Insights: remove the run-figures step from `SHOP/insights/rollup.ts` and reads from `SHOP/insights/repository.ts`/`service.ts`; count `shop_sales_hour.cant_supply` from `cant_supply` packages; drop units-short figures; `SW/features/insights/{charts,pages,InsightsScreen}.tsx` lose "ready before the driver", "which driver you miss" and short figures; `TYPES/shop-insights.ts`; tests incl. `rollup-only.guard.test.ts`
- [ ] T094 [US10] Order activity in the warehouse console: entries "Marked ready", "Sent by courier", "Couldn't supply", "Bag returned" in `SHOP/orders/service.ts` `toEntry` (+ test)

---

## Phase 13: Polish & cross-cutting

- [ ] T095 [P] `SHARED/live/change-map.guard.test.ts`: the new write routes (`cant-supply`, `courier-sent`, `returns/scan`) announce; the route list matches `apis/edge-api/shop/serverless.yml`
- [ ] T096 [P] Gateway: update `SHARED/lib/gateway-capacity.contract.test.ts` expectations (shared 192, staff 201) and `docs/api/path-assignment.md` (new shop routes, removed shop refund and proposal dismiss)
- [ ] T097 [P] `SHOP/notifications.contract.test.ts`, `SHOP/delivery-isolation.contract.test.ts`: new routes carry no fee, delivery money or other warehouse's name; `SHOP/fulfillments/no-billing.guard.test.ts` covers the new slices
- [ ] T098 [P] Status guard: extend `TYPES/package-status.guard.test.ts` so no app maps stored states to words outside `PackageStatusPill`/`STATUS_WORD` (fixes the pre-133 failure noted in baseline if still present)
- [ ] T099 [P] Customer isolation: a test in `apis/edge-api/commerce/src/wire.contract.test.ts` that the customer order DTO carries no warehouse name, count or per-part status - only `courierTracking` links
- [ ] T100 [P] Erasure: `apis/edge-api/customer/src/erasure/erasure.container.test.ts` still passes with the new columns (no customer text in them); add `courier_tracking_url` to the scan's allowed non-personal list if needed
- [ ] T101 Dead-word sweep over `apis`, `apps/shop-web`, `apps/back-office`, `packages`, `apps/driver-mobile`: `rg -i "unfulfillable|unavailable_quantity|refund_proposal|refundProposal|MAX_PICK_LISTS|readyBy|atRisk|shop_run_figures|collected\b|At hub|Out for delivery|With carrier|announceCollectionShops|order_items_unavailable"`; delete what is left or record a reason in `specs/134-warehouse-console/baseline.md`
- [ ] T102 Run quickstart §1 in full (`specs/134-warehouse-console/quickstart.md`): typecheck, every package's tests, every guard, both app builds and host tests, container suites on a local Postgres; record results in `specs/134-warehouse-console/baseline.md`
- [ ] T103 Write the `FEATURE-HISTORY.md` entry for 134 (what changed, defects found, verified, operator steps); add 134 to the CLAUDE.md feature list (the "decided, not built" warehouse note stays until spec C); update `CLAUDE.md` sections that name `unfulfillable`, "At hub"/"Out for delivery"/"With carrier", the shop refund or the nine status words (Driver operations "One package status" bullet → eight words)
- [ ] T104 Operator hand-off (never run by Claude): print the exact commands in deploy order from quickstart §2 - `make db-up-one ENV=dev` → `SERVICE=shop` → `commerce` → `orders` → `admin` → `notifications` edge deploys → push customer-web, shop-web, back-office → `make legal-docs ENV=dev` → `make gateway-usage ENV=dev` → customer and driver app builds - and the walk in quickstart §3 (B-19)

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2** (blocking). Within Phase 2: T003-T006 (migration) first; T008-T013 types in parallel; T014 → T015 → T016 → T017; T018-T026 after T014-T017.
- **User stories** after Phase 2:
  - US1 (batch) first - US2 and US3 reuse its repository and screen (`SHOP/batch/`, `SW/features/batch/`).
  - US2, US3 after US1. US4 needs only Phase 2 (payments + fulfillments) and can run beside US1-US3.
  - US7 (words) can run any time after Phase 2, but its tour rewrite (T064) should follow the pages that change (US1-US6, US10) to avoid editing tours twice; T055 (guard) can start at once.
  - US8 independent after Phase 2. US9 after Phase 2 (T071-T075 polish the surfaces).
  - US5 needs US1's batch rules for the courier batch day (R2) only for display; its routes are independent.
  - US6 independent after Phase 2. US10 after US1 (Today shows the batch summary).
- **Polish** last; T102 after every story; T104 last.

## Parallel examples

- Phase 2 types: T009, T010, T011, T013 together; then T018, T024, T026 together.
- US1: T030 (container test) beside T031 (screen) once T027-T029 exist.
- US4: T050 (container test) and T052 (UI test) beside T053 (back-office) once T046-T049 exist.
- US7: T056, T057, T058, T059, T060, T061, T062, T063 all in parallel (different trees), then T064, T065.
- US5: T080 beside T081/T082; T083 and T084 in parallel.

## Implementation strategy

1. **MVP** = Phase 1 + Phase 2 + US1 (the batch) + US4 (can't supply): a warehouse sees its day and can refuse an order
   with an automatic full refund - the two behaviours the operator ruled on.
2. Then US2 + US3 (buy list, pack sheets) - the day's printed work.
3. Then US7 + US8 + US9 (words, warehouses, statuses) - the rename and the location spec C needs.
4. Then US5, US6, US10 (courier, returns, Today/Insights).
5. Polish, quickstart, history, hand-off.

## Backlog map

| PRD | Tasks |
|-----|-------|
| B-01 | T055-T062, T064, T065 |
| B-02 | T003, T007, T066-T069 |
| B-03 | T004, T014, T015 |
| B-04, B-18 | T005, T093 |
| B-05 | T027-T033 |
| B-06 | T034-T038 |
| B-07 | T039, T041, T042 |
| B-08 | T046-T054 |
| B-09 | T076-T084 |
| B-10 | T019-T025 (remainder after A) |
| B-11 | T040, T041, T043, T044 |
| B-12 | T085-T090 |
| B-13 | T031, T037, T042, T051, T081, T088, T091, T092 |
| B-14 | T033, T038, T045, T056, T064, T082, T089 |
| B-15 | T066-T070 |
| B-16 | T008, T015, T018, T071-T075 |
| B-17 | T048, T077, T083 |
| B-19 | T104 |
