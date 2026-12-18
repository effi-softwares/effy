# Baseline before 133 (2026-12-17)

## T001 - test state before any change

| Suite | Result |
|-------|--------|
| `pnpm -r typecheck` | pass |
| `@effy/shared-types` test | **1 failing before 133**: `package-status.guard.test.ts` › "uses STATUS_WORD (via PackageStatusPill) and nothing else" (099's, noted in memory) |
| `@effy/edge-shared` test | **1 failing before 133**: `live/change-map.guard.test.ts` › "driver/driver-avatar-v1-put announces" (125's) |
| `@effy/edge-commerce`, `edge-admin`, `edge-orders`, `edge-fleet`, `edge-driver`, `edge-shop` | pass (container tests skipped without `CONTAINER_TESTS=1`) |
| `@effy/customer-web` (771), `@effy/back-office` (517), `@effy/shop-web` (542) | pass |

Neither pre-existing failure is 133's to fix; both are left as found unless 133 touches the same file.

## T002 - what earlier features added that 133 removes

| From | Item | 133 action |
|------|------|-----------|
| 069/078/085 | `delivery_slot*`, `windows.ts`, `slots.ts`, `schedule.ts`, `windows.guard`, fleet `slots/`, back-office Delivery windows, `EffyWindowsNoneDefined` + `SlotBookings{over_capacity}` alarms | delete |
| 076/097 | groups (`delivery_zone`), `today_offered`, coverage groups routes/panel | delete; list kept |
| 077 | `today_premium_amount`, `delivery_slot_premium`, `window_surcharge` | delete |
| 079 | `order_delivery_type_change`, `delivery_type_reason`, `delivery-type.guard` | delete table/column; guard rewritten |
| 080 | courier services, consignments, `carrier_handoff`, `courier_collection`, `consignment.guard`, `courier-alarms.tf`, `courier-late-sweep`, orders Courier tab | delete |
| 081 | `delivery_override`, `override.ts`, `override.guard`, move dialogs, `courier_override_compensation` reason | delete |
| 083 | `delivery_promise`, `asap_estimate`, the cutover runbook wording | delete columns; runbook left for D-04 |
| 063/072/082/093 | planner, dispatch rounds, capabilities, readiness, sequence, `dispatch.tf`, `wave-planner` | delete (R1) |
| 049/088/096 | driver `work/`, hub check-in, hub station, `hub-sort.ts`, `parcel-return.ts` | delete (R1); proof kept |
| 099 | shop next-collection rule | delete (B-10 brought forward) |
| 114 | `stock_hold`, `holds.ts`, `stockHeldSql`, hold time on Clean-ups, `stock-holds.tf`, `StockBlocked` alarm | delete |
| 129 | `review_only` coverage rule, demo work writing `order_package_delivery` | rule kept; demo work edited |
| scripts | `check-shop-delivery-words.sh`, `check-driver-delivery-words.sh`, `mobile-guard.sh`, `purge-orders.sh`, `seed-list-volumes.sh`, `reset-dev-data.sh` | kept; table lists edited |

## Results during 133 (2026-12-18)

### T116 / T119 - quickstart §1

| Check | Result |
|-------|--------|
| `pnpm -r typecheck` | pass |
| `@effy/shared-types` (690, incl. the Kotlin fixture/word pins), `contract:check` / `driver-contract:check` / `commerce-contract:check` (regenerated) | pass |
| `@effy/edge-shared` and every edge service's unit tests | pass |
| `@effy/back-office` (370), `@effy/shop-web` (535), `@effy/customer-web` (686), `@effy/web-kit` (268), emails (20), legal (27), design-system (56) | pass |
| `check-shop-delivery-words.sh`, `check-driver-delivery-words.sh`, `mobile-guard.sh`, `check-no-refresh-timers.sh`, both consoles' tours / skeletons / list-screens guards | pass |
| Customer app `:shared:testAndroidHostTest` | 627 / 628 - the one failure is `UnitPriceWordsTest`, failing before 133 |
| Customer app iOS (`compileKotlinIosSimulatorArm64`) and Android compile; driver app `:shared:compileAndroidMain` | pass |
| Container suites on local Postgres (no Docker): customer 65 (incl. erasure), commerce 91 (checkout, days incl. the concurrency case, fee grid), orders 74 (incl. delivery-day), fleet 40, storefront 19, notifications 50, driver 18, inventory 3, ops 4 | pass |

The two failures listed under T001 are gone (both files were rewritten by 133).

**Failing before 133, not touched by it** (container suites, seen on the local Postgres run):

- admin `promotions/promotions.container.test.ts` › "groups: created by key…"
- shop `availability/repository.container.test.ts` › "103: pages through…"
- shared `lib/shopper-handler.container.test.ts` › "070 - a role's connection limit…" (CREATE ROLE is cluster-wide; fails on a re-run)
- catalog `imports/list.container`, `products/list.container` › "103…", `taxonomy/taxonomy-writer.container`
- `packages/brand` runs on `node --test`, not vitest (not part of the sweep)

### T117 - dead-word sweep (SC-008)

`rg -i "same-day|same_day|standard delivery|any_time|asap|slot|window_surcharge|today_premium|courier_service|consignment|stock_hold|today_offered|zone group|hub_lat"`
over `apis`, `apps/customer-web`, `apps/back-office`, `apps/shop-web`, the customer app and `packages`.

Removed in the sweep: the orders service's unused hand-over refusals (`lib/errors.ts`), the day-change refusal
`same_day` (now `already_that_day`), stale comments and stack descriptions (checkout quote, delivery settings, fleet
header), the order page test's old package fixture, the problem-code example (`slot_required`), and the regenerated
commerce contract (still described windows).

Left on purpose:

| Hit | Why it stays |
|-----|--------------|
| `slot` in design-system / customer-web UI (`data-slot`, Radix `Slot`, Material type slots, code-field slots, home-composition slots) and variant option `slot` 0/1 | not delivery |
| `slot` in review access (`review_account.slot`, `/review-access/accounts/{slot}`) | 129's account positions, not delivery |
| `PackageMethod = "same_day" \| "standard"` in `shared-types/src/driver.ts` and the driver contract | driver-app code; spec C removes it with the rounds |
| `fee.guard.test.ts` GONE list, `availability.test.ts`, `delivery-type.test.ts`, `delivery-isolation.contract.test.ts`, shop `repository.container.test.ts`, `CoveragePanel.test`, `PaymentStep.test`, `config.contract.test.ts` | each asserts the word is absent |
| `change-map.guard.test.ts` name filter (`delivery-slot`) | a guard pattern; harmless with nothing to match |
| `ops/reapply-erasures.ts`, `shared/status/status.ts`, `promotions/uses.ts` comments | one-line "133 removed …" history notes |
| `PackageMilestoneDTO` `at_hub` / `with_carrier`, `delivery-window.ts` + fixture in shared-types | driver-app reads; spec C |

