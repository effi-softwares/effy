---
description: "Tasks for 135 - Runs, Routes and Failed Deliveries (warehouse programme, spec C)"
---

# Tasks: Runs, Routes and Failed Deliveries

**Input**: `specs/135-runs-route-engine/` - [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md).

**Tests**: included. The success criteria (SC-001 every order placed once, SC-002 determinism, SC-003 slices, SC-004 van
limits, SC-005 500 drops < 3 s, SC-006 bags once, SC-007 retry, SC-008 one refund under 20 duplicates, SC-009 exceptions,
SC-012 word sweep, SC-013 start points) need unit, property, guard and container tests.

**Backlog**: every task cites its PRD ID (C-xx) and the research decision (Rn). C-09, C-11 (but for two helpers) and C-12
were done by spec A and are not re-tasked (research R0).

**Rules for whoever implements**: no legacy - delete, never hide or keep for compatibility; the driver app and server move
together (no compatibility fields); one writer per fact; the engine stays pure; Effy's clock (`OPERATING_TZ`) for run
times and days; announce after commit; refusals to the driver app are never 401/403; people read "warehouse"; never run
migrations, seeds, Terraform, deploys, `make legal-docs` or app releases - hand the user the commands (T095). Do not commit.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files, no dependency on an unfinished task.
- **[Story]**: US1-US8 from spec.md. Setup, Foundational and Polish tasks carry none.

Path prefixes: `SHARED/` = `apis/edge-api/shared/src/` (`@effy/edge-shared`), `FLEET/` = `apis/edge-api/fleet/src/`,
`DRV/` = `apis/edge-api/driver/src/`, `SHOP/` = `apis/edge-api/shop/src/`, `ORDERS/` = `apis/edge-api/orders/src/`,
`ADMIN/` = `apis/edge-api/admin/src/`, `COMMERCE/` = `apis/edge-api/commerce/src/`, `TYPES/` = `packages/shared-types/src/`,
`BO/` = `apps/back-office/src/`, `CAPP/` = `apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/`,
`DAPP/` = `apps/driver-mobile/shared/src/commonMain/kotlin/com/effyshopping/driver/mobile/`, `DTEST/` =
`apps/driver-mobile/shared/src/commonTest/kotlin/com/effyshopping/driver/mobile/`.

---

## Phase 1: Setup

- [X] T001 Record the baseline: run `pnpm -r typecheck`, `pnpm --filter @effy/shared-types test`, `pnpm --filter @effy/edge-shared test`, `pnpm --filter @effy/edge-fleet test`, `pnpm --filter @effy/edge-driver test`, `pnpm --filter @effy/edge-shop test`, `pnpm --filter @effy/back-office test`, `(cd apps/driver-mobile && ./gradlew :shared:testAndroidHostTest)`; write failures that exist before 135 into `specs/135-runs-route-engine/baseline.md` (start from `specs/134-warehouse-console/baseline.md`'s pre-existing list)
- [X] T002 Read FEATURE-HISTORY.md entries 049, 063, 065, 072, 088, 090, 091, 093, 096, 109, 110, 123, 124, 125, 129, 131, 133 and 134 (search their numbers) and list in `specs/135-runs-route-engine/baseline.md` every guard, fixture, tour, alarm, script, notification type and app test that names rounds, waves, hub check-in, collection runs, clearances, package holds, `delivery_attempt_failure`, `package_arrival`, `parcel_return`, `round_opens_at` or the four timing settings (cross-check research R0's reader list with `rg -l "driver_round|round_stop|round_package|dispatch_wave|hub_checkin|delivery_collection_run|driver_zone_capability|assignment_exclusion|package_hold|delivery_attempt_failure|package_arrival|parcel_return|round_opens_at" apis packages apps`)

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the migration, the new shared types, the route/stop records, and every remaining reader of the old operation
rewritten or deleted, so the tree builds and its tests pass on the new schema before any story is built.

### Database (C-01..C-04, R3, R12)

- [X] T003 Write `db/migrations/20261220090000_runs_routes.sql` Up part 1 (settings): add to `delivery_settings` `run_times time[]` (default `{13:00,15:00}`, CHECK 1-8 sorted distinct, all > `cutoff_time`), `quarters_address`, `quarters_latitude`, `quarters_longitude` (pair + Australia CHECK), `max_stops_per_route`, `average_speed_kmh`, `minutes_per_pickup`, `minutes_per_drop`, `road_factor`, `balance_weight`, `exceptions_alert_threshold`, `location_fresh_minutes` with defaults and ranges from data-model.md; drop `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`, `checkin_overdue_min`
- [X] T004 Migration Up part 2 (new tables): `delivery_run`, `delivery_run_waiting`, `route` (incl. unique live route per driver; `run_id` nullable only for a `review_set` route - CHECK), `delivery_run.reason` incl. `missed`, `route_stop` (checks, one live drop per order, one open return stop per route and shop), `delivery_attempt` (append-only grant), `driver_location`; `order.could_not_deliver_at`; function `public.postcode_point(text)` and `coverage_computed_distance_km` rewritten to call it (data-model.md)
- [X] T005 Migration Up part 3 (re-point and widen): delete `package_handover` / `label_read` rows with steps `collect`, `checkin`, `load`; rename their `round_id` → `route_id` with FKs to `route`; new step CHECKs (`pack, pickup, courier_handover, deliver, return` / `+ lookup`); drop and re-create `delivery_proof` on `route_stop` (methods `photo, signature, code, contactless`); refund reason `could_not_deliver` and actor kind `system`; `order_delivery_day_change.actor_kind` + `retry`; `fulfillment_event.event_type` + `bag_missing`, `picked_up`; notification type CHECK − the eleven driver types in research R14, incl. `driver_runs_today` (delete their rows and settings rows) + `route_assigned`, `route_changed`, `route_withdrawn`, `driver_routes_today`, `order_not_delivered`, `shop_bag_missing`
- [X] T006 Migration Up part 4 (drops): `driver_round`, `round_stop`, `round_package`, `round_sequence_waiver`, `dispatch_wave`, `hub_checkin`, `delivery_collection_run`, `driver_zone_capability`, `assignment_exclusion`, `package_hold`, `delivery_attempt_failure`, `package_arrival`, `parcel_return`, function `round_opens_at`, in FK order
- [X] T007 Migration Down: reverse T003-T006 (old tables re-created empty in their baseline shape, columns and checks restored) so `make db-down` works in dev
- [X] T008 [P] Seeds and scripts: edit `db/seeds/047_delivery_dev.sql` (remove the four dropped timing columns; add run times, routing defaults and dev quarters = the dev pricing point); delete `db/seeds/062_capability_dev.sql` and its line in the seed runner/Makefile; update the table lists in `scripts/purge-orders.sh` and `scripts/reset-drivers.sh` (new tables in, dropped tables out)

### Shared types (R13, R14, contracts/)

- [X] T009 [P] Create `TYPES/route.ts` with the driver DTOs of contracts/driver-api.md (`DriverRouteTodayDTO`, `DriverRouteDTO`, `DriverStopDTO`, `PickupRequest`, `DeliverRequest`, `FailRequest`, `DriverLocationDTO`, history DTOs); export from `TYPES/index.ts`
- [X] T010 [P] Create `TYPES/runs.ts` (`RunsDayDTO`, `RouteSummaryDTO`, `RouteDetailDTO`, `WaitingReason`, `ExceptionRowDTO`, `MoveDropRequest`, `EndRouteRequest`, `RUN_WORDS`, `WAITING_WORDS`, `START_WORDS`) and `TYPES/routing-settings.ts` (`RoutingSettingsDTO`, ranges) per contracts/staff-api.md and contracts/words.md, with tests; export both
- [X] T011 Rewrite `TYPES/driver.ts`: delete every round, collection, hub, drop-run and manifest DTO (contracts/driver-api.md "Removed"), keep me, duty, vehicle, avatar, phone, `ProofMethod`, `DeliveryFailureReason`, `ParcelHandover`, `LabelReadDTO`; delete `TYPES/dispatch.ts`, `TYPES/run-stage.ts` and their tests; fix every import across `apis`, `apps`, `packages`
- [X] T012 Rewrite `TYPES/driver-contract.ts` on the new route DTOs and run `pnpm --filter @effy/shared-types driver-contract:gen` to regenerate `packages/shared-types/contract-driver/`
- [X] T013 [P] Edit `TYPES/order-admin.ts`: order detail `delivery: {route, attempts, attemptsLimit, couldNotDeliverAt}`; package `driverName` (contracts/staff-api.md "orders")
- [X] T014 [P] Edit the delivery settings DTO in `TYPES/` (the file holding A's `DeliverySettingsDTO`): add `runTimes: string[]`; update its test

### Labels, notifications and remaining round readers (R0, R12, R14)

- [X] T015 Edit `SHARED/labels/handovers.ts`, `SHARED/labels/reads.ts` and `SHARED/labels/parcels.ts`: `roundId` → `routeId`, steps per T005; in `parcels.ts` delete `parcelHeldSql`, `writeParcelHolds` and the hold reasons (a missing bag now takes its order off the route, research R7) and keep `expectedParcels`, `accountFor`, `parcelsUnaccountedProblem` for the pickup step; update `SHARED/labels/labels.container.test.ts` and `labels.guard.test.ts`
- [X] T016 Edit `SHARED/notifications/catalogue.ts`, `catalogue.test.ts`, `thread.ts`: delete the eleven driver types of research R14 (incl. `driver_runs_today`) and their words; add `route_assigned`, `route_changed`, `route_withdrawn`, `driver_routes_today` (destination `route`), `order_not_delivered` (important, email), `shop_bag_missing`; reword `order_out_for_delivery`, `order_delivery_failed`, `order_running_late` per contracts/words.md; replace the driver destination `run` with `route` in the destination list in `TYPES/`
- [X] T017 [P] Delete `SHARED/lib/custody.ts`, `SHARED/lib/round-ordering.ts` and `round-ordering.test.ts`; remove their exports from `SHARED/index.ts`
- [X] T018 Rewrite the remaining readers of dropped tables on routes (or remove the read): `COMMERCE/orders/repository.ts`, `DRV/devices/catch-up.ts` (+ container test), `SHARED/phones/roster.ts`, `SHARED/live/order-moves.ts`, `SHARED/notifications/customer-notices.ts`, `SHARED/notifications/messages/audience.ts` (+ container test), `ORDERS/activity/order.ts`, `ORDERS/delivery-details/service.ts`, `ORDERS/delivery-day/service.ts`, `ORDERS/orders/repository.ts` (+ container tests), `FLEET/shared/audit.ts`, `FLEET/lib/live.ts`, `FLEET/reports/repository.ts` (+ `handovers.container.test.ts`), `apis/edge-api/notifications/src/worker/email-sender.ts`, `apis/edge-api/customer/src/erasure/{repository,photos}.ts`, `ADMIN/shops/label-scanning.container.test.ts`, `FLEET/schema.container.test.ts`
- [X] T019 Edit `SHARED/review/demo-work.ts` so it reads nothing dropped (demo routes come in US8); edit `BO/lib/telemetry.ts` to remove events of pages A deleted
- [X] T020 Run `pnpm -r typecheck` and the container suites of shared, fleet, driver, orders, commerce, customer, notifications on a local Postgres with the migration applied; fix until green (failures listed in `specs/135-runs-route-engine/baseline.md` excepted)

### Route records: the one writer's skeleton (R5)

- [X] T021 Create `SHARED/routing/store.ts` with the row-level writers used by every story (insert run rows, insert/delete routes and stops, set stop/route status, re-sequence) and `SHARED/routing/index.ts`; add `"./routing"` to `apis/edge-api/shared/package.json` exports
- [X] T022 Create `SHARED/routing/routes-writer.guard.test.ts`: fails any `INSERT INTO|UPDATE|DELETE FROM public.(route|route_stop|delivery_run|delivery_run_waiting|delivery_attempt|driver_location)` outside `SHARED/routing/` (and `driver_location` outside `routing/` and `lib/driver-duty.ts`)

**Checkpoint**: the tree builds on the new schema; nothing plans yet.

---

## Phase 3: User Story 1 - A run plans the day's complete orders onto routes (P1) 🎯 MVP

**Goal**: at each run time every complete Effy order for today is on exactly one route, in non-overlapping slices, within
van limits, deterministically; the rest wait with a reason.

**Independent Test**: container test of a run with complete and incomplete orders, two warehouses, drivers and vans;
every order placed once or waiting with one reason, slices do not overlap, van limits hold, a re-run is identical.

### Tests (write first)

- [X] T023 [P] [US1] `SHARED/routing/engine.test.ts`: one warehouse; two warehouses and a mixed order (one route, both pickups, one drop); van full; chilled/frozen; one driver; no driver; a block bigger than a van; second-route start (location / last stop / quarters); leftovers with each reason (C-06; SC-001, SC-004, SC-013)
- [X] T024 [P] [US1] `SHARED/routing/engine.property.test.ts`: 200 generated cities - every order on one route or one leftover; slices never interleave except chunks of one split postcode; same input (and shuffled input order) → identical output (SC-001, SC-002, SC-003)
- [X] T025 [P] [US1] `SHARED/routing/engine.timing.test.ts`: 500 drops, 2 warehouses, 20 drivers in < 3 s (SC-005)
- [X] T026 [P] [US1] `SHARED/routing/routing.guard.test.ts`: `routing/{engine,geo,sweep,route,improve}.ts` import no db, logger or network module and contain no `Date.now`, `new Date(`, `Math.random` (R1, FR-018)

### Engine (C-05, R1, R2)

- [X] T027 [P] [US1] Create `SHARED/routing/geo.ts`: haversine km, road distance, equirectangular bearing θ from a centre, centroid
- [X] T028 [US1] Create `SHARED/routing/types.ts` (`PlanInput`, `PlanOutput`, `PlannedRoute`, `Leftover`, reasons) and `SHARED/routing/sweep.ts`: blocks by postcode (split to fit), route count `m`, sweep cut at the widest gap into `m` contiguous arcs, arc → van assignment with cold-storage and nearest-start ties (R2 steps 1-5)
- [X] T029 [US1] Create `SHARED/routing/route.ts`: pickups nearest-next from the start point, drops nearest-next from the last warehouse, 2-opt (first improvement, ≤ 50 passes), length and time (R2 step 6)
- [X] T030 [US1] Create `SHARED/routing/improve.ts`: boundary move/swap between neighbouring arcs while the score falls and routes stay feasible, ≤ 50 passes; then the feasibility pass that turns over-limit blocks into leftovers (R2 steps 7-8)
- [X] T031 [US1] Create `SHARED/routing/engine.ts` `planRoutes(input): PlanOutput` composing T027-T030 with total-order tie breaks; make T023-T026 pass

### Inputs, planning and the schedule (C-07, R4, R5, R6)

- [X] T032 [US1] Create `SHARED/routing/inputs.ts`: load the run's orders (complete per R5, `waiting_for_rest` for the rest with the warehouses still packing), postcode points (`postcode_point`), order grams and cold needs, warehouse points, available drivers (R6 rules), start points (quarters / fresh `driver_location` / last finished stop), routing settings; orders locked `FOR UPDATE SKIP LOCKED`
- [X] T033 [US1] Add `planRun(tx, runId, now, actor)` to `SHARED/routing/store.ts`: refuse `quarters_not_set`, call `planRoutes`, write routes (numbered), stops, `delivery_run_waiting`, run `planned`/`late`; notify each driver `route_assigned` through `notify()`; return what to announce
- [X] T034 [US1] Create `SHARED/routing/release.ts` (R7): `releaseOrder(tx, orderId, cause)` (drop stop `removed`, unneeded pickup removed, driver told `route_changed`/`route_withdrawn`, no-op after any pickup) and `releaseRoute(tx, routeId, cause)` (every drop of a not-started route released, route deleted, driver told `route_withdrawn`); and `SHARED/routing/release.guard.test.ts` listing the reopen in `SHOP/fulfillments/`, `cancelOrder` in `SHARED/payments/` and `SHARED/delivery/day-change.ts` (the fleet move is added to the list in T068)
- [X] T035 [US1] Call `releaseOrder` from the warehouse reopen (`ready_for_pickup → picking`) in `SHOP/fulfillments/service.ts`, from the one cancellation in `SHARED/payments/refunds/` and from `SHARED/delivery/day-change.ts` (a plain writer: never refuses); the **staff** route `ORDERS/delivery-day/service.ts` refuses 409 `order_with_driver` while any package of the order is currently `with_driver` (the `retry` actor is never refused); container cases in each existing test file
- [X] T036 [US1] Create `FLEET/runs/planner.ts` + `FLEET/functions/runs-planner-scheduled.ts`: make today's run rows on a delivery day (`judgeDay`), delete unplanned rows for removed times, claim due runs **dated today only** `FOR UPDATE SKIP LOCKED` (an earlier day's `scheduled` row → `could_not_plan`/`missed`), the midnight pass releasing every still-`planned` route (`releaseRoute`, FR-030a), `planRun`, `could_not_plan` with reason on failure, metrics `RunPlanned{late}`, `RunPlanFailed`, `RunDrops`, `RunLeftovers{reason}`, `PlanMillis`; announce ops `dispatch` + driver `work` after commit (R4)
- [X] T037 [US1] Register `runsPlanner` (`rate(1 minute)`, timeout 60) in `apis/edge-api/fleet/serverless.yml`; add its failed-invocation alarm to `infra/envs/dev/background-functions.tf` (keeps `background-alarms.contract.test.ts` green)
- [X] T038 [US1] `FLEET/runs/planner.container.test.ts`: test clock 12:59 / 13:00 / 13:07 (late); rows made once; two concurrent planners claim a run once; complete vs `waiting_for_rest`; no driver; review drivers and orders excluded; a cancel/reopen/day change before pickup releases the order; a `scheduled` run past midnight → `missed`; unstarted routes released at midnight; start points from quarters, a fresh location, a stale location and none (→ last finished stop) (SC-001, SC-013, FR-002-FR-005, FR-030a)

**Checkpoint**: runs plan themselves into routes (visible in the database); MVP of the engine.

---

## Phase 4: User Story 2 - A driver works a route: pick up, then deliver (P1)

**Goal**: drivers see their route, scan every bag at each pickup, deliver with proof; customers are told; history and
location work; duty can't end with bags on board.

**Independent Test**: plan a route for a test driver; arrive and scan every bag at each pickup, deliver every drop with
proof; bags recorded once, packages "With driver" then "Delivered", customer told, route finished.

### Backend (C-13, C-17, R6, R9)

- [X] T039 [US2] Create `SHARED/routing/steps.ts`: `arrive`, `pickup` (judge reads via `recordReads` step `pickup`; `parcels_unaccounted`; hand-overs via `recordHandovers` with `routeId`; packages → `with_driver` + event `picked_up`; `order_out_for_delivery` when every package of the order is with the driver; missing bags per R7), `deliver` (`pickups_first`; hand-overs `deliver`; packages `delivered`; `delivery_proof`; `order_delivered`), route `started`/`finished`; all `changeId`-idempotent
- [X] T040 [US2] Create `DRV/route/{repository,service}.ts`: today's route view (`DriverRouteTodayDTO`, address only while live, next run time from settings), stop actions calling `SHARED/routing/steps.ts`, the optional `location` on each step, proof presign under `proof/<stopId>/`; after each commit announce `announceOrder` (customer), `announceMoves` (warehouse `orders`, ops `orders` + `dispatch`) and the driver's `work`; add the new routes to `SHARED/live/change-map.guard.test.ts`
- [X] T041 [P] [US2] Create handlers `DRV/functions/driver-route-v1-get.ts`, `driver-stop-arrive-v1-post.ts`, `driver-stop-pickup-v1-post.ts`, `driver-stop-proof-presign-v1-post.ts`, `driver-stop-deliver-v1-post.ts`, `driver-location-v1-post.ts`, `driver-history-v1-get.ts`, `driver-history-route-v1-get.ts`; register them in `apis/edge-api/driver/serverless.yml` (S3 media bucket env + put permission for the proof prefix); update `DRV/config.contract.test.ts`
- [X] T042 [US2] Location writer in `SHARED/routing/location.ts` (upsert latest only while on duty, else nothing) and clear it in the duty writer `SHARED/lib/driver-duty.ts`; refuse ending duty / phone session end with 409 `route_unfinished` while bags are on board or a return stop is open, and release a not-started route with `releaseRoute` when the driver goes off duty (`DRV/driver/service.ts`, `DRV/phone/service.ts`) (FR-030, FR-030a, FR-064-FR-066)
- [X] T043 [US2] Driver history in `DRV/route/history.ts` (routes by day, a route's stops with suburb only, proof 180 days) (FR-032)
- [X] T044 [US2] Rewrite `DRV/devices/catch-up.ts` on routes (`driver_routes_today`) and `DRV/driver/service.ts` `me` (`route: {status} | null`)
- [X] T045 [US2] `DRV/route/steps.container.test.ts`: pickup all bags / one unaccounted (409) / wrong warehouse bag refused / one missing (order off, earlier bags returning, return stop, `shop_bag_missing`); deliver before pickups 409; deliver → `delivered`, proof, hand-overs once (SC-006); repeat `changeId` no-op; end duty refused with bags; end duty with a planned route releases it; location stored on duty only and cleared at duty end

### Driver app (C-18, C-19, C-20, R13)

- [X] T046 [US2] Delete `DAPP/features/collection/`, `DAPP/features/manifest/`, `DAPP/core/map/RunMap*.kt` and their tests; move `ProofFlow.kt` and `SignaturePad.kt` from `DAPP/features/delivery/presentation/` to `DAPP/features/route/presentation/`; delete the rest of `DAPP/features/delivery/`
- [X] T047 [US2] Create `DAPP/features/route/data/HttpRouteRepository.kt` and `DAPP/features/route/domain/Route.kt` (mapping the regenerated contract DTOs; use cases arrive, pickup, deliver, fail, presign)
- [X] T048 [US2] Create `DAPP/features/route/presentation/RouteViewModel.kt` and `RouteScreen.kt` (pickups then drops then returns, stop numbers, states; re-read on live `work`) using `DriverRows`
- [X] T049 [US2] Create `DAPP/features/route/presentation/PickupScreen.kt` on the existing `core/scan` panel ("{x} of {y} bags", wrong-bag reasons, "Bag not here" sheet with Not found / Damaged, `parcels_unaccounted` words)
- [X] T050 [US2] Create `DAPP/features/route/presentation/DropScreen.kt` (address, instructions, bags and storage, "Open in Maps" via `MapLauncher`, proof via `ProofFlow`, `pickups_first` words)
- [X] T051 [US2] Rewrite `DAPP/features/today/` (data, domain, presentation): "Next run {time}" / "No route yet" / "No more runs today", the current route's summary, finished routes; keep duty, vehicle check and `HomeArt`
- [X] T052 [US2] Rewrite `DAPP/features/history/` (data, domain, presentation) on `GET /driver/v1/history` and `/history/{routeId}`
- [X] T053 [US2] Create `DAPP/core/location/LocationProvider.kt` (`expect`) with Android (`LocationManager` current location) and iOS (`CLLocationManager` when-in-use) actuals under `apps/driver-mobile/shared/src/{androidMain,iosMain}/…/core/location/`; the rationale `DriverSheet` at every duty start while permission is missing, a non-blocking "Location is off" prompt if sharing is switched off on duty, and the off-duty confirm sheet for an unstarted route (contracts/words.md); report on foreground, every 2 minutes while foreground and on duty, and with each step; add `ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION` to `apps/driver-mobile/androidApp/src/main/AndroidManifest.xml` and `NSLocationWhenInUseUsageDescription` to `apps/driver-mobile/iosApp/iosApp/Info.plist`
- [X] T054 [US2] Edit `DAPP/core/offline/{PendingAction,OfflineQueue,OfflineWrites,ProofOutbox,SyncCoordinator}.kt` for the kinds `arrive | pickup | deliver | fail | location` keyed by stop id; `DAPP/core/opening/` destination `route`; `DAPP/app/{AppContainer,DriverShell,App}.kt` wiring (any new per-driver store added to `clearDriver`)
- [X] T055 [US2] Host tests in `DTEST/`: route mapping, the offline queue replay order, opening destination `route`, `DriverStoresGuardTest` still green; update `scripts/driver-guard.sh` and `scripts/check-driver-delivery-words.sh` (fail "round", "collection", "hub", "At hub", "Out for delivery" in the app)

**Checkpoint**: a driver can work a planned route end to end.

---

## Phase 5: User Story 3 - A failed drop goes back and is retried (P1)

**Goal**: a failed drop counts an attempt, sends bags back on a return stop, and the order moves to its next delivery day
when every bag is back.

**Independent Test**: fail a two-warehouse order's drop; attempt counted, packages "Returning", return stops added,
customer told; scan bags in at each warehouse; the order moves to the next day only when both are back.

- [X] T056 [US3] Add `fail` to `SHARED/routing/steps.ts`: lock the order, insert `delivery_attempt` (reason, note rule, photo rule), stop `failed`, packages `with_driver → returning`, return stops per warehouse with bags on board (one open per warehouse, after the last drop, nearest-next), customer `order_delivery_failed` unless at the limit (US4) (R10)
- [X] T057 [US3] Create `DRV/functions/driver-stop-fail-v1-post.ts` and register it in `apis/edge-api/driver/serverless.yml`; wire `DRV/route/service.ts` with the same after-commit announcements as T040
- [X] T058 [US3] Create `SHARED/routing/returns.ts` `afterReturnScan(tx, packageIds, now)`: all packages of a non-could-not-deliver order `returned` → `changeDeliveryDay` with actor `retry` to `nextDeliveryDay(now, inputs, {ignoreLimit: true})`; return stops at this warehouse complete when their bags are all back; routes with every stop settled → `finished`
- [X] T059 [US3] Edit `SHARED/delivery/day-change.ts` (actor `retry`, no reason) and call `afterReturnScan` from `SHOP/returns/repository.ts` inside its transaction; announce driver `work` + ops `dispatch` after commit in `SHOP/returns/service.ts`
- [X] T060 [US3] Edit `SHOP/returns/repository.ts` (and `SHOP/returns/service.ts`): the Returned bags attempt number reads the order's `delivery_attempt` count (not moves into `returning`), and the next step ("Will be retried" / "dispose") reads `order.could_not_deliver_at` (research R10)
- [X] T061 [US3] Create `DAPP/features/route/presentation/FailSheet.kt` (five reasons, note for Other, photo via `ProofFlow`) and `ReturnStopScreen.kt` ("Return to {warehouse}", "Hand the bags to the warehouse to scan", bags expected/in)
- [X] T062 [P] [US3] Customer words: `TYPES/order-stage.ts` + `order-stage.fixtures.json` + test (`attempt_failed` note), `CAPP/features/checkout/domain/OrderStageWords.kt`, `apps/customer-web/components/receipt/ProgressTrack.tsx` and `apps/customer-web/lib/order-summary.ts` (+ tests); `packages/emails/templates/order-delivery-failed/` reworded
- [X] T063 [US3] Container tests: fail in `DRV/route/steps.container.test.ts` (attempt, returning, return stops, customer told, repeat no-op); create `SHOP/returns/returns.container.test.ts` (two-warehouse order moves only when both back, actor `retry`, before-cut-off scan → same day, customer told; return stop done → route finished) (SC-007)

**Checkpoint**: failures recover by themselves.

---

## Phase 6: User Story 4 - The attempts limit: "Could not deliver" (P1)

**Goal**: at the limit the order is "Could not deliver", items refunded once, fee kept, customer told, goods disposed.

**Independent Test**: fail an order as many times as the limit; refunded items exactly once (not the fee), customer told,
returned bags read "dispose".

- [X] T064 [US4] Add `couldNotDeliver(orderId)` to `SHARED/payments/refunds/service.ts` (+ `state.ts` reason, repository `system` actor): kind `item`, every unrefunded line, `onDispute: 'hold'`, `skipStockReturn: true`, key `cnd:<orderId>`, notification `order_not_delivered` instead of `tellRefunded` (R10)
- [X] T065 [US4] In `SHARED/routing/steps.ts` `fail`: at attempts ≥ `attempts_limit` set `order.could_not_deliver_at` (no money moves here); in `SHARED/routing/returns.ts` a `returned` package of a could-not-deliver order → `could_not_deliver`; add a step to commerce's existing reconciler (`COMMERCE/functions/refund-reconcile-scheduled.ts` and its service) that calls `couldNotDeliver` for every order with `could_not_deliver_at` and no `could_not_deliver` refund - the driver and fleet stacks get no payment secret (research R10)
- [X] T066 [P] [US4] Create `packages/emails/templates/order-not-delivered/` (attempts, items refunded, amount, "The delivery fee is not refunded") registered in the notifications worker; add `could_not_deliver` to `TYPES/order-stage.ts` (+ fixtures, test), `CAPP/.../OrderStageWords.kt`, customer-web `ProgressTrack.tsx` / `order-summary.ts`, and the stage derivation in `COMMERCE/orders/`
- [X] T067 [US4] Container tests: `SHARED/payments/refunds/refunds.container.test.ts` (item lines only, fee kept, held under dispute, once); `DRV/route/steps.container.test.ts` (**20 duplicate fails → one attempt**, a lowered limit applies at the next failure) plus a commerce reconciler container test (**one refund** for a marked order over repeated passes, SC-008); `SHOP/returns/returns.container.test.ts` (from T063; could-not-deliver → `could_not_deliver`, list says dispose)

**Checkpoint**: all P1 stories done - the delivery loop is closed.

---

## Phase 7: User Story 5 - Back-office Dispatch (P2)

**Goal**: dispatchers see runs and routes, move a drop, re-plan, end a route.

**Independent Test**: plan a run; move a drop between not-started routes; re-plan; end a started route; refusals on
started routes; drivers told and actions recorded.

- [X] T068 [US5] Add `moveDrop`, `replanRun` and `endRoute` to `SHARED/routing/store.ts` (R8): limits → `move_breaks_van`, started routes refused, re-sequencing with `SHARED/routing/route.ts`, the source route loses any pickup it no longer needs, `endRoute` releases unpicked drops and sends picked bags back without an attempt; add the fleet move to `SHARED/routing/release.guard.test.ts`'s list
- [X] T069 [US5] Create `FLEET/runs/{repository,service}.ts` (`RunsDayDTO`: runs, routes, waiting with reasons and still-packing warehouses, drivers without a route and why) and `FLEET/routes/{repository,service}.ts` (`RouteDetailDTO` without activity, signed proof link audited `driver.proof.viewed`); a route activity source in `FLEET/activity/sources.ts` answered by `activityResponse`
- [X] T070 [P] [US5] Create handlers `FLEET/functions/runs-v1-get.ts`, `runs-replan-v1-post.ts`, `routes-v1-id-get.ts`, `routes-activity-v1-get.ts` (add it to `SHARED/lib/activity.guard.test.ts`'s list), `routes-end-v1-post.ts`, `stops-move-v1-post.ts`, `stops-proof-v1-get.ts`; register in `apis/edge-api/fleet/serverless.yml` (roles: read admin/manager/csa, write admin/manager); audit via `FLEET/shared/audit.ts`; announce ops `dispatch` + driver `work`
- [X] T071 [US5] `FLEET/runs/actions.container.test.ts`: move refused on a started route, over payload, across runs; re-plan keeps started routes and tells changed drivers; Plan now on `could_not_plan`; end route with picked and unpicked drops
- [X] T072 [US5] Back-office: `BO/features/dispatch/{api.ts,queries.ts,DispatchScreen.tsx,RouteDetailScreen.tsx,MoveDropDialog.tsx,EndRouteDialog.tsx,skeletons.tsx}` (day picker, runs with states, routes as rows with a stop list, waiting list, drivers without a route and their `locationShared`, "Location not shared"; the route page's activity via `ActivityLogDrawer` from its head); routes in `BO/routes/` (`/dispatch`, `/dispatch/routes/$routeId`); nav item in `BO/components/shell/nav.ts`; `dispatch` → query keys in `BO/features/live/routes.ts`
- [X] T073 [US5] Back-office order page: route, driver, attempts n of limit, could-not-deliver time in `BO/features/orders/` from `ORDERS/orders/` (order detail per contracts/staff-api.md "orders"); remove "clearances" from `BO/features/drivers/DriverDetailScreen.tsx` (FR-060)
- [X] T074 [US5] Tours `dispatch` and `route` (v1) in `BO/features/tours/tours.ts` with `data-tour` keys on the pages; `drivers` raised; add them to the tables in `specs/107-backoffice-guided-tours/spec.md`; tests in `BO/features/dispatch/*.test.tsx`
- [X] T075 [P] [US5] PostHog events `dispatch_drop_moved`, `run_replanned`, `route_ended` in `BO/lib/telemetry.ts`

---

## Phase 8: User Story 6 - Back-office Exceptions (P2)

**Goal**: after the last run, what is left is an exception; the customer is told once; staff move or cancel; the operator is
alerted past the threshold.

**Independent Test**: leave orders incomplete or unplannable after the last run; each appears once with its reason, the
customer is told once; move one; cancel one.

- [X] T076 [US6] Create `FLEET/exceptions/{repository,service}.ts` (the derived lists of research R11 with `parseListQuery`: "Retrying" includes orders with returning/returned packages and no attempt, with `why`; "Not delivered today" once the last run TIME has passed, planned or not) and `FLEET/functions/exceptions-v1-get.ts`; register in `apis/edge-api/fleet/serverless.yml`
- [X] T077 [US6] In `FLEET/runs/planner.ts`: once the day's last run time has passed, whatever that run's state (and for an order completing after it), `tellRunningLate` once per order (dedupe `late:<orderId>:<date>`), metrics `ExceptionsOpen` and `ExceptionsOverThreshold`; alarms `RunPlanFailed > 0` and `ExceptionsOverThreshold > 0` as resources in `apis/edge-api/fleet/serverless.yml`
- [X] T078 [US6] `FLEET/exceptions/exceptions.container.test.ts`: each leftover after the last run listed once with its reason (SC-009); running-late notice once; move day (A's route) and cancel remove it; retrying shows attempts, a no-attempt return (route ended, bag missing) with its why, and "Bags not back" after 24 h; the last run `could_not_plan` still raises exceptions; could-not-deliver shows the refund
- [X] T079 [US6] Back-office `BO/features/exceptions/{api.ts,ExceptionsScreen.tsx,skeletons.tsx}` (three lists, `DataTable`, actions "Move to next delivery day" via the order page's Change day sheet pre-set to the next open day, "Cancel and refund" with `AlertDialog`); route `/exceptions`; nav; live keys; tour `exceptions` (v1) + spec 107 table; `exception_resolved` event

---

## Phase 9: User Story 7 - Run times and routing settings (P2)

**Goal**: run times and every routing value editable in back-office, used by the next run.

**Independent Test**: change each value; saved, validated, recorded and used by the next plan; quarters unset → run
refuses.

- [X] T080 [US7] Create `ADMIN/delivery/routing.{repository,service}.ts` + handlers `ADMIN/functions/delivery-routing-v1-get.ts`, `delivery-routing-v1-put.ts` (ranges from data-model.md, audit, announce ops `dispatch`); register in `apis/edge-api/admin/serverless.yml`
- [X] T081 [US7] Edit `ADMIN/delivery/service.ts` and repository: `runTimes` in the delivery settings resource (422 `run_times_invalid`, 409 `run_time_before_cutoff`, also when the cut-off moves); `ADMIN/delivery/coverage.service.ts`: 422 `postcode_location_unknown` via `postcode_point` (FR-053)
- [X] T082 [US7] `ADMIN/delivery/settings.container.test.ts` and a new `routing.container.test.ts`: every range, run time rules both ways, quarters pair, coverage refusal
- [X] T083 [US7] Back-office `BO/features/delivery/RoutingScreen.tsx` (+ skeleton, test) at `settings/delivery/routing` in `BO/routes/settings.tsx` and the Settings index; run times editor on `BO/features/delivery/DeliveryDaysScreen.tsx` (+ `days-input.ts`); tour `routing` (v1), `delivery-days` raised; spec 107 tables

---

## Phase 10: User Story 8 - Review sets keep working on routes (P3)

**Goal**: each review driver always has a demo route at their set's demo warehouse; nothing reaches real work.

**Independent Test**: turn a set on; each driver has a demo route, works it to the end, gets a fresh one; real runs exclude
review drivers and orders; the other set sees nothing.

- [X] T084 [US8] Create `SHARED/review/demo-routes.ts`: per review driver of a set that is on, with no live demo route, demo packages with bags at the set's demo warehouse and a route (`review_set`) with one pickup and three drops in the demo postcode, written through `SHARED/routing/store.ts`; idle demo routes replaced after `REVIEW_DEMO_IDLE_HOURS`
- [X] T085 [US8] In `SHARED/routing/steps.ts`: a `review_set` route's deliver/fail tells no customer, refunds nothing, counts no attempt and needs no return scan (the return stop completes on arrival); add `realRouteSql` beside `realOrderSql` in `SHARED/review/sql.ts` and use it in fleet runs and exceptions reads
- [X] T086 [US8] Add a `demo-routes` step to `FLEET/review/upkeep.ts`; update `scripts/review-tools.sh` (`review-ready`, `review-check` asserts a demo route per driver, `seed-fleet` vans with payloads); `FLEET/review/review.container.test.ts` (per-set separation, real runs exclude review data)

---

## Phase 11: Polish & Cross-Cutting

- [X] T087 [P] Documents: `packages/legal-content/src/documents/driver-handbook/v2.md` (routes, quarters, pickups, drops, fails and return stops, attempts, location) and `driver-privacy/v3.md` (location on duty only, latest only, cleared at shift end, for planning a later route, foreground only); run `pnpm --filter @effy/legal-content legal:gen`; check `delivery-policy` and terms still state the attempts rule (R15)
- [X] T088 [P] Driver app PostHog events `route_opened`, `pickup_completed`, `drop_delivered`, `drop_failed`, `location_permission` in the driver telemetry taxonomy (`TYPES/` analytics events + `DAPP/core/observability/`) (R16)
- [X] T089 [P] Driver metrics in `SHARED/routing/steps.ts` / `DRV/route/service.ts`: `PickupCompleted`, `DropDelivered`, `DropFailed{reason}`, `CouldNotDeliver`, `LocationReported{fresh}` (R16)
- [X] T090 Gateways: run `pnpm --filter @effy/edge-shared exec vitest run src/lib/gateway-capacity.contract.test.ts` (expect shared 201, staff 211); update `docs/api/path-assignment.md` (C-27)
- [X] T091 [P] Erasure and retention: `apis/edge-api/customer/src/erasure/erasure.container.test.ts` covers `delivery_attempt.note`, proof on stops; `FLEET/retention/` deletes `driver_location` at departure (C-28)
- [X] T092 Dead-word sweep for C's scope (SC-012): `rg -i "driver_round|round_stop|dispatch_wave|hub_checkin|collection run|collection_run|package_hold|round_opens_at|run_assigned|run_opens|returns_due|At hub|Out for delivery|clearance" apis apps/back-office/src apps/driver-mobile/shared/src packages` - delete what remains (customer "Out for delivery" stage note excepted); record deliberate leftovers in `specs/135-runs-route-engine/baseline.md`
- [X] T093 Full verification per quickstart §1: every package's tests, `pnpm -r typecheck`, all word/refresh/mobile/driver guards, `driver-contract:check`, `commerce-contract:check`, container suites on a local Postgres, driver app host tests and Android + iOS compile, customer app host tests, back-office build; fix or record in baseline.md
- [X] T094 Write the `FEATURE-HISTORY.md` entry for 135 (what changed, decisions, defects found, verified, operator steps) and update `CLAUDE.md`: the feature list; the warehouse-model note (spec C built); "Driver operations" rewritten for runs, routes, return stops and the attempts rule; remove hub/round text C made false
- [X] T095 Hand the operator quickstart §2 in order (purge optional → `make db-up-one ENV=dev` → `make seed-delivery ENV=dev` → `make plan/apply ENV=dev` → `make edge-deploy-all ENV=dev` → push web apps → `make legal-docs ENV=dev` → driver app build → `make gateway-usage ENV=dev` → `make review-ready`/`review-check`) and the walk in quickstart §3; set the real quarters first (C-29)

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2** (the migration and the rewrite of every round reader) block everything.
- **US1** (engine + planner) blocks US2-US6 and US8 (they work on planned routes). **US7** needs only Phase 2 (settings
  have migration defaults) and can run beside US1.
- **US2** (driver steps) blocks **US3** (fail needs the step writer and app route screens) → **US4** (the limit is a
  branch of fail).
- **US5** and **US6** need US1 (and US3/US4 for their retrying/could-not-deliver views) - their backend can start after US1.
- **US8** needs US1 and US2 (demo routes use the same writers and screens).
- **Polish** after the stories it touches; T092-T095 last.

```
Setup → Foundational → US1 ──→ US2 → US3 → US4
                  │        ├──→ US5
                  │        ├──→ US6 (lists complete after US3/US4)
                  │        └──→ US8 (after US2)
                  └──→ US7
                                            → Polish
```

## Parallel Examples

- Phase 2: T009, T010, T013, T014 (types) together; T017 beside T015/T016.
- US1: T023-T026 (tests) together; T027 (geo) beside the tests; then T028 → T029 → T030 → T031.
- US2: T041 (handlers) beside T046-T047 (app deletion and data layer) once T039/T040 exist; T053 (location) beside T049-T052.
- US3/US4: T062 and T066 (customer words, email) beside the backend tasks.
- US5/US6/US7: backend tasks (T068-T071, T076-T078, T080-T082) in parallel; back-office pages after their routes.
- Polish: T087, T088, T089, T091 together.

## Implementation Strategy

1. **MVP = Phase 2 + US1**: runs plan correct, deterministic routes (checked by container and property tests).
2. **+ US2**: drivers deliver - the first end-to-end delivery in dev.
3. **+ US3 + US4**: the failure loop closed; the warehouse model's delivery side is complete.
4. **+ US5, US6, US7**: people can see and steer it.
5. **+ US8**: the store review sets work again; then Polish and the operator hand-off.
