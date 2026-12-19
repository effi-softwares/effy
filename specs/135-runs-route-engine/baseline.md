# Baseline before 135 (2026-12-19)

## T001 - test state before any change

| Suite | Result |
|-------|--------|
| `pnpm -r typecheck` | pass |
| `@effy/shared-types` | 695 pass |
| `@effy/edge-shared` | 1101 pass, 309 skipped (container) |
| `@effy/edge-fleet` | 82 pass, 41 skipped |
| `@effy/edge-driver` | 28 pass, 18 skipped |
| `@effy/edge-shop` | 367 pass, 151 skipped |
| `@effy/edge-orders` | 23 pass, 62 skipped |
| `@effy/edge-admin` | 250 pass, 71 skipped |
| `@effy/edge-commerce` | 251 pass, 90 skipped |
| `@effy/back-office` | 376 pass |
| driver app `:shared:testAndroidHostTest` | pass |

Pre-existing failures carried from `specs/134-warehouse-console/baseline.md` (not 135's): web-kit
`ActivityLogDrawer.test.tsx` (2 unhandled errors); customer app `UnitPriceWordsTest` (17 vs 22 cases); container suites
shop `availability/repository.container`, admin `promotions.container`, shared `shopper-handler` re-run, catalog
list/import/taxonomy.

## T002 - what names the old operation (tree search 2026-12-19)

Readers of the dropped tables (`driver_round|round_stop|round_package|dispatch_wave|hub_checkin|delivery_collection_run|
driver_zone_capability|assignment_exclusion|package_hold|delivery_attempt_failure|package_arrival|parcel_return|round_opens_at`):

| File | 135 action |
|------|-----------|
| `admin/src/shops/label-scanning.container.test.ts` | fixtures on routes (T018) |
| `commerce/src/orders/repository.ts` | stage from route/attempt facts (T018) |
| `customer/src/erasure/{repository,photos}.ts` + container test | attempt note, proof on stops (T018, T091) |
| `driver/src/devices/catch-up.ts` + container test | `driver_routes_today` (T018/T044) |
| `driver/src/driver/repository.container.test.ts` | fixtures (T018) |
| `fleet/src/{lib/live,reports/repository,shared/audit}.ts`, `reports/handovers.container.test.ts`, `review/review.container.test.ts`, `schema.container.test.ts` | routes (T018, T086) |
| `notifications/src/worker/email-sender.ts` | no round reads (T018) |
| `orders/src/{activity/order,delivery-day/service,delivery-details/service,orders/repository}.ts` + container tests | routes (T018) |
| `shared/src/labels/{parcels.ts,labels.container.test.ts}` | holds deleted (T015) |
| `shared/src/lib/custody.ts` | deleted (T017) |
| `shared/src/live/order-moves.ts` | routes (T018) |
| `shared/src/notifications/{catalogue,customer-notices,messages/audience}.ts` + tests | R14 (T016, T018) |
| `shared/src/phones/{roster.ts,phones.container.test.ts}` | routes (T018) |
| `shared/src/review/demo-work.ts` | demo routes (T019, T084) |
| `apps/back-office/src/lib/telemetry.ts` | dead events out (T019) |
| `db/seeds/062_capability_dev.sql` | deleted (T008) |
| `packages/shared-types/{driver,dispatch,order-admin,run-stage}.ts`, `contract-driver/` | rewritten / deleted / regenerated (T011-T013) |
| `scripts/purge-orders.sh` | table list (T008) |

Old driver notification types and the four timing settings (`run_*`, `returns_due`, `delivery_report_closed`,
`package_hold_settled`, `driver_runs_today`, `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`,
`checkin_overdue_min`): notifications `catalogue.ts` + test, `thread.ts`, notify/inbox/inbox-live/notify-message container
tests, notifications worker `badge` and `purge` container tests, `driver/src/devices/catch-up.ts`, the driver app's
`AnalyticsEventDriftTest`, `InboxMessageTest`, `InboxViewModelTest`, iOS `push-samples/run_*.apns` + `send.sh`,
`db/seeds/047_delivery_dev.sql`, `scripts/purge-orders.sh`.

Guards and scripts naming the old words: `scripts/check-driver-delivery-words.sh`, `scripts/driver-guard.sh`,
`scripts/check-no-refresh-timers.sh` (allowlist), `background-alarms.contract.test.ts` (scheduled functions),
`change-map.guard.test.ts` (route list), `labels.guard.test.ts`, `activity.guard.test.ts`.

## T020 - the tree on the new schema (2026-12-19)

`pnpm -r typecheck` passes. Unit suites pass (but the attempt-insert guard, green once the fail step exists - T056).
Container suites on a local Postgres 18 with every migration applied (testcontainers stubbed to a local database, see
memory `container-tests-local-postgres`): shared 32/33 files, fleet 7/7, driver 4/4, orders 12/12, commerce 6/6,
customer 8/8, notifications 6/6, admin 8/9, shop 15/16. The three failing files are the pre-existing ones listed
above (shared `shopper-handler` re-run - role already exists; admin `promotions.container` - `DB_HOST`; shop
`availability/repository.container` - `product_option_value_position_check`).

Changed on the way: `delivery_settings_run_times_ck` checks only the list's shape (1-8, sorted, distinct); "each after
the cut-off" is the admin service's rule - a cross-column CHECK refused the 23:59 cut-off that every delivery-day test
fixture sets.

## T092 - dead-word sweep (2026-12-19)

`rg -i "driver_round|round_stop|dispatch_wave|hub_checkin|collection run|collection_run|package_hold|round_opens_at|run_assigned|run_opens|returns_due|At hub|Out for delivery|clearance"`
over `apis`, `apps/back-office/src`, `apps/driver-mobile/shared/src` and `packages`, then a wider pass for `hub`, `round`
and `wave`. Removed on the way: the duty panel's `zone` ("All areas") and the unread `unassigned` summary
(`readyToCollect` / `readyToDeliver`) with their SQL; the hand-over report's "Hub staff" (now "Effy staff"); "hub" in
the phones list, Team and access, two tours (spec 107 HR, EP) and four comments; the hub desk phone in the driver app
(`HUB_DESK_PHONE`, Help, Account); the driver app's hub sort in `ScanPanel` and the due/late tab mark.

Deliberately left:
- "Out for delivery" - the customer's stage word, the out-for-delivery email and the orders service's refusal to
  change an address once a bag is with a driver.
- Tests that assert an absence (`DriversListScreen.test` "no clearances", `audience.container.test` refuses a
  `clearance` filter, `order-stage.test` bans "hub" from customer words).
- Superseded documents (`driver-handbook/v1`, `refunds-returns/v1`) - version history, not served as current.
- Migrations before 135 and FEATURE-HISTORY entries - history.

## T093 - full verification (2026-12-19)

- `pnpm -r typecheck`: every package passes.
- `pnpm -r test`: every package passes. Under the parallel run four UI tests timed out (back-office `live/routes`,
  customer-web `useInboxArrivals` ×2, shop-web `availability`); each passes on its own.
- Contracts: the driver and commerce generators reproduce the working tree byte for byte (`driver-contract:check` /
  `commerce-contract:check` compare with git, so they fail only because 135 is not committed).
- Guards: every `scripts/check-*.sh` and `*-guard.sh` passes except `check-no-telemetry-pii.sh`, which flags
  `notifications/src/worker/drain.ts` - unchanged by 135, and the guard unchanged: pre-existing.
- Container suites (local Postgres 18): shared 32/33, fleet 10/10, driver 5/5, orders 12/12, commerce 6/6, customer 8/8,
  notifications 6/6, admin 9/10, shop 16/17. The three failing files are the pre-existing ones (T001).
- Driver app: `:shared:testAndroidHostTest` (all pass, new `RouteMappingTest`, `RouteViewModelTest`, `HomeBlockTest`),
  `:shared:compileKotlinIosSimulatorArm64`, `:androidApp:compileDebugKotlin` and `compileReleaseKotlin`. The iOS
  test compile needs `ui-test-iossimulatorarm64:1.11.1`, not in the offline Gradle cache - not run.
- Customer app: `:shared:testAndroidHostTest` 628/629; `UnitPriceWordsTest` expects 17 fixture amounts and the
  fixture has 22 - neither file touched by 135: pre-existing.
- Back-office: 75 files, 397 tests; `pnpm build` passes.
- `legal-content`: 27 tests, `legal:check` OK (publish still blocked by the four pre-existing `[GAP]`-style identifiers).
- Gateways: shared 201/300, staff 211/300, catalogue 45/300.
