# Tasks: 136 - Warehouse Cleanup (warehouse spec D)

**Source**: `docs/prd/2026-12-warehouse-prd.md` §6 "Spec D - Cleanup" (D-01 … D-10), decisions D1–D26.
**No spec or plan, on purpose**: spec D adds no behaviour (operator instruction, 2026-12-19). This list is the whole
artifact. Constitution v4.8.0 applies unchanged; no route, table or screen is added.
**Rules** (operator): no legacy - delete outright, no shims; a committed migration changes only through the D-06 collapse;
no commit or push; nothing run against AWS (read-only `AWS_PROFILE=ef` checks at most); D-08 reports real results.
**Starting point** (checked 2026-12-19): branch `dev`, clean, in step with `origin/dev`; head `6b59f046` (135).
**State**: every task T001-T096 done 2026-12-19 (results: `baseline.md`); D-09 and D-10 are the operator's.

Searches below were run on 2026-12-19 over `apis apps packages scripts infra config db/seeds db/reset Makefile README.md`
(ignoring `node_modules`, builds, `*.tsbuildinfo`, migrations, specs and `FEATURE-HISTORY.md`). Each list is what is
actually left, by file; false positives were read and dropped (below each list, in one line).

---

## Decisions (taken 2026-12-19: the operator said "continue" - each recommendation stands)

- [x] **Q1 - docs beyond the PRD's D-04 list.** The search found more documents that describe only the deleted model.
  Recommend: **delete** `docs/runbooks/courier-handover.md`, `docs/runbooks/courier-override.md`,
  `docs/runbooks/delivery-model-v2-cutover.md`, `docs/research/logistics/` (audit, decisions and research for the
  round/hub engine), `docs/cleanup/phase-1-inventory.md` (the 2026-10-23 tracker, finished), and
  `docs/next-implementation-candidates.md` (points at the v2 backlog D-04 deletes); **rewrite** the store-review texts
  (T034) because they go to Apple and Google; **leave, marked stale** `docs/order-console-guide.md`,
  `docs/driver-app-design-brief.md`, `docs/driver-app-*.md`, `docs/audiences/*`, `ORDER-FLOW-GAPS.md` (they each carry
  some still-true material; rewriting them is not cleanup). Your call on the last group.
- [x] **Q2 - `make reset-dev-data`.** It has refused to run since 133 (`db/reset/reset_dev_data.sql` must name every
  table; 133-135's new tables are not named, and it still names 30 dropped ones). Recommend: **delete it**
  (target, script, SQL) - `make wipe-dev` + the seeds is the reset now. If deleted, `make seed-catalogue` +
  `db/seeds/101_catalogue_dev.sql` go too: the baseline carries the taxonomy, so the seed is a second copy of one fact.
- [x] **Q3 - the two delivery-word guards.** `check-driver-delivery-words.sh` and `check-shop-delivery-words.sh` guard
  "same-day"/"standard" as "the customer's words" - the customer no longer has those words either. Recommend: **replace
  both with one** `scripts/check-delivery-words.sh` that fails the old model's words on every surface (customer-web,
  customer app, shop-web, back-office, driver app, emails, notification words): same-day, standard delivery, delivery
  window, time slot, "any time" (as a delivery), as soon as possible, At hub, collection run, Next collection, With
  carrier. Make targets and `.github/workflows/web.yml` follow.
- [x] **Q4 - status lines.** FEATURE-HISTORY/CLAUDE.md say 135 is "not committed"; git says committed and pushed
  (`6b59f046`). My memory notes say 135 was also migrated, seeded and deployed to dev on 2026-12-19 - I cannot check that
  without AWS. Written: committed and pushed; the dev deploy lines of 133-135 are superseded by D-09's wipe.

---

## Phase 0 - Baseline (before changing anything)

- [x] T001 Record the starting state in `specs/136-warehouse-cleanup/baseline.md`: `pnpm -r typecheck`, `pnpm -r test`,
  every guard, container suites on a local Postgres 18 (memory `container-tests-local-postgres`), both apps' host
  tests. Known before 136: customer app `UnitPriceWordsTest`; `check-no-telemetry-pii.sh` on
  `notifications/src/worker/drain.ts`; container files shared `shopper-handler` (re-run), admin `promotions.container`
  (`DB_HOST`), shop `availability/repository.container`; catalog list/import/taxonomy (`S3_MEDIA_BUCKET`).

## Phase 1 - D-01: dead words in code and tests

Words searched: slot, window, hub, collection run, consignment, override, stock_hold, today_offered, zone group, asap,
any_time, plus the identifiers A-C deleted (`driver_round`, `round_*`, `dispatch_wave`, `clearance`, `courier_service`,
`courier_collection`, `carrier_handoff`, `package_arrival`, `order_package_delivery`, `delivery_promise`, `lookahead`,
`same_day`/`standard` as delivery words). No hits at all for: `asap`, `PackageMethod`, `same_day`, `effyWindows`,
`judgeWindow`, `stockHeldSql`, `resolveAsap`, `delivery_type_change`, routes with old-model paths.
False positives dropped: the browser `window`, Compose `WindowInsets`/`FullScreenWindow`, OTP/feedback/receipt rate
windows (`windowStart`, `windowMinutes`), print windows, insights date windows, Radix `Slot`/`data-slot`, review
`slot` (129 account positions), variant option slot, upload "slot", Kotlin `override`, Amplify `Hub`, the
`delivery_type_changed` refusal (live), shop-web's "Any time" date filter, "same day last week", "Standard" SSM tier.

**Customer- and staff-facing words (fix first)**
- [x] T010 `apps/customer-mobile/.../features/catalog/presentation/ProductDetailScreen.kt:431` "Choose a delivery window at
  checkout." → the day wording from `DeliveryDayWords.kt` (no new sentence: reuse an existing key, else ask).
- [x] T011 `apps/customer-web/components/chrome/AisleRow.tsx:248-249` "Delivered by Effy, in a window you choose" / "Pick a
  window for today…" → day wording from `delivery-day.ts`.
- [x] T012 `apps/customer-web/app/about/page.tsx:67` "Choose a window for today…" → day wording.
- [x] T013 `apps/customer-web/app/legal/page.tsx:23` delivery-policy blurb "Delivery windows, …" → "Delivery days, …".
- [x] T014 `apps/shop-web/src/features/fulfillment/components/OrderNotesAndTags.tsx:149` placeholder "…about the delivery
  window…" → "…about the delivery day…".
- [x] T015 `db/seeds/108_banners_dev.sql:55` banner "Choose a delivery window today or later in the week." → day wording.
- [x] T016 `apps/customer-web/e2e/home.spec.ts:54` expects "Same day" on Home (no longer there) → expect the current
  value-strip claim, or drop the line.

**Broken by A-C (would fail when run)**
- [x] T017 `db/seeds/129_review_demo.sql:26` inserts `zone_id` and `today_offered` (both dropped by 133) → remove both.
- [x] T018 `scripts/seed-list-volumes.sh:68` writes `delivery_promise` (dropped) → `delivery_date` (a paid Effy order
  needs one: `order_paid_effy_day_ck`).
- [x] T019 `db/reset/reset_shops.sql:102` counts `order_package_delivery` (dropped) → remove it from the list.
- [x] T020 `db/reset/reset_dev_data.sql` + `scripts/reset-dev-data.sh` + Makefile `reset-dev-data` → delete (Q2);
  with them `make seed-catalogue`, `db/seeds/101_catalogue_dev.sql`.
- [x] T021 `scripts/purge-orders.sh:67-104`: drop `carrier_handoff`, `courier_consignment_event`, `courier_consignment`,
  `delivery_override`, `order_package_delivery`, `order_delivery_type_change`, `order_courier_collection_change`,
  `delivery_slot_booking` and the comment that kept them "for spec D".

**Dead code and settings**
- [x] T022 `apis/edge-api/orders/src/housekeeping/activity.ts:2,14-16,67` and `service.ts:21`: the `stockHoldMinutes`
  activity words (114's hold time, deleted by 133; a wiped database has no such audit rows) → delete.
- [x] T023 `apis/edge-api/orders/src/lib/metrics.ts:27` `carrierHandoffRecorded` (no caller) → delete.
- [x] T024 `infra/envs/dev/variables.tf:554-562` `delivery_override_daily_alarm` (read only by its own validation) → delete.
  `make plan` then shows no change (operator, D-09).
- [x] T025 Makefile `purge-old-labels` + `apis/edge-api/ops/src/reapply-erasures.ts` `labels` subcommand (courier labels,
  deleted by 133; the wipe empties the bucket) → delete; `reapply-erasures.ts:66` comment goes with it.
- [x] T026 `packages/shared-types/src/delivery-window.ts` + its `index.ts:40` export (no reader; its own header says spec C
  replaces it) → delete; `apps/driver-mobile/.../core/platform/LocalTime.kt:8` comment that names it → reword.
- [x] T027 `apis/edge-api/shared/src/live/change-map.guard.test.ts:111,155,159`: "slot load", "a round, a slot", the
  `delivery-slot` name filter → today's words (orders, routes, days).
- [x] T028 Guards that list deleted words as *absent* stay (they are the proof): `availability.test.ts:44`,
  `delivery-isolation.contract.test.ts`, `config.contract.test.ts`, `coverage.guard`/`fee.guard`/`checkout.guard`
  GONE/LEAKS lists, `CoveragePanel.test`, `PaymentStep.test`, `DeliveryTypeSection.test`, `order-stage.test` ("hub"),
  `DriversListScreen.test` ("no clearances"), `audience.container.test` (clearance refused). Keep; no edit.
- [x] T029 Test fixtures still in the old model:
  - `apps/back-office/src/features/orders/OrderDetailScreen.test.tsx:21` `view("at_hub")` (not a package status) →
    `view("returning")`;
  - `apis/edge-api/fleet/src/drivers/service.test.ts:39` `hub: "Effy Hub"` → remove if the row type no longer has it;
  - message copy "Hub opens at 7…", "the hub opens at 8", "Hub spare", "Friday at the hub" in
    `admin/src/messages/{routes.container,service,automations/service}.test.ts`,
    `notifications/src/messages/first-name.container.test.ts`, `notifications/src/purge/repository.container.test.ts`,
    `shared/src/phones/phones.container.test.ts`, `back-office/src/features/messages/draft.test.ts` → "Warehouse …";
  - `packages/legal-content/src/markdown.fixtures.json:338,363` + its Kotlin twin `LegalMarkdownFixture.kt` "Call the hub
    desk" → "Call dispatch" (regenerate the twin, do not hand-edit);
  - `packages/web-kit/src/console/rail-label.test.ts:24` "Hub station" → a live label; `web-kit/src/scanner/ScanField.tsx:23`
    comment "(the hub)" → "(a warehouse bench)";
  - `apps/customer-web/app/(shop)/promotion-groups.test.ts:14` "in a two-hour window" → day wording.
- [x] T030 Comments that describe a deleted thing as current (one-line rewrites, no history notes added):
  `shared-types/src/order.ts:157` ("window surcharge"), `customer-web/components/delivery/DeliveryFeeLines.tsx:6`,
  `customer-web/app/checkout/CheckoutFlow.tsx:123`, `CheckoutSkeleton.tsx:6`, `commerce/src/checkout/checkout.guard.test.ts:23`,
  `customer-mobile/.../core/platform/MelbourneTime.kt:11`, `packages/emails/templates/order-confirmation/template.tsx:19`
  ("Any time during the day"), `shared/src/promotions/uses.ts:24`, `shared/src/status/sql.ts:2`,
  `infra/envs/dev/variables.tf:17` and `shared-types/src/operating-zone.ts:2` ("windows, cutoffs" → "the cut-off and run
  times"), `infra/observability/README.md:9` ("same-day slots over capacity"), `README.md:83` ("Delivery windows and
  collection runs are stored as clock times" → the cut-off and run times), `scripts/reset-dev-data.sh:113` (goes with T020).
- [x] T031 The two delivery-word guards → one `scripts/check-delivery-words.sh` (Q3); Makefile `shop-words-guard` /
  `driver-words-guard` → one `delivery-words-guard`; `.github/workflows/web.yml:65,69`. Its header names the eight
  package words and the day words as the only ones.
- [x] T032 `docs/store-submission/review/driver-apple.md`, `driver-google.md` ("a collection run at the shop…", "Check the
  parcels in at the hub", "return it to the hub"), `docs/store-submission/review-access.md:44,87,95`,
  `publishing-runbook.md:79,116`, `before-submitting.md:112` (`HUB_DESK_PHONE`, gone in 135) → routes, pickups, return
  stops; `make store-texts` must pass (limits, no addresses, no codes).
- [x] T033 Re-run every search in this phase; record the leftovers and why each stays in `baseline.md`.

Not touched on purpose: superseded legal document versions (`driver-handbook/v1`, `privacy-policy/v1-v2`, … and their
generated copies) - version history the apps never serve as current (`chooseDocuments` takes the highest).

## Phase 2 - D-02: unused shared-types exports, API-client methods, Kotlin DTOs

Found by a script (every `export` in `packages/shared-types/src`, referenced by no non-test file in `apis apps packages
scripts`). It is approximate - each item is grepped again before it goes.
- [x] T040 Delete exports **used nowhere, not even in tests**:
  `activity-log.ts` `ACTIVITY_FILTERS` `ActivityKind` · `back-office.ts` `BackOfficeAdminPingDTO` `AdminPingResult` ·
  `backoffice-products.ts` `isBackOfficeProductTab` `BackOfficeProductQuery` `CreateProductImportRequest` · `catalog.ts`
  `CreatePresignedUploadRequest` `RegisterMediaRequest` · `delivery-admin.ts` `ActiveStatus` `ClosedDateInput` ·
  `disputes.ts` `NEEDS_ANSWER_STATUSES` `isWarning` · `driver-retention.ts` `formerDriverName` · `driver.ts`
  `VEHICLE_CHECK_WORDS` · `email-unsubscribe.ts` `EmailUnsubscribeRequest` · `home-hero.ts` `HomeHeroField` · `list.ts`
  `ListQueryParams` · `messages.ts` **`DriverFunction`** (`"collection" | "delivery"` - a clearance word) and
  `MessagePictureUploadRequest` · `notification-destinations.ts` `customerDestinationForWebPath` ·
  `notification-preferences.ts` `ConsentHistorySurface` `ConsentHistoryVia` `ConsentChannel` · `order-admin.ts`
  **`ORDER_AWAITING`** · `promotions.ts` `OFFER_KINDS` `PROMOTION_KIND_WORDS` · `runs.ts` `WAITING_REASONS` ·
  `shop-availability.ts` `ShopAvailabilityQuery` · `shop-opening.ts` `ShopOpeningRefusal` · `shop-order.ts`
  `FulfillmentQueueState` · `taxonomy.ts` `DEFAULT_SECTION` `CategoryImageUploadRequest` `SetAttributeStatusRequest`
  `SetPlacementsRequest` · `units.ts` `UNIT_FAMILY_KEYS`. Plus `delivery-window.ts` (T026).
- [x] T041 Exports used **only by tests**: keep those that pin wording against a document or fixture
  (`DELETION_HELP_ANSWER`, `DRIVER_RETENTION_SENTENCE`, `MESSAGE_EVENTS`, `DESTINATION_KINDS`, `SIGN_IN_ISSUES`); delete
  the rest unless the test is their only purpose (`addYears`, `isEveryone`, `isVariantCode`, `unitsOf`, `unitBelongs`) -
  decided per item, recorded in `baseline.md`. **Done**: those five deleted with their test cases (plus `VARIANT_CODE_PATTERN`).
- [x] T042 Exports used only inside their own file (~60, e.g. `PackageArrivalDTO`, `AdminOrderDeliveryDTO`) are live
  types of live DTOs: unchanged.
- [x] T043 `packages/api-client` is the generic client only (no endpoint methods): nothing to delete. Every client path
  in back-office, shop-web, customer-web, web-kit and both apps was matched against a deployed route: **none calls a
  deleted route**.
- [x] T044 Generated Kotlin DTOs no app file reads - remove them at their TS contract roots, then regenerate (never edit
  the `.kt`): customer `Dto.kt` `ChangePasswordDTO` `SetPasswordDTO` `CredentialRoute` `ClosureRestoreResultDTO`
  `PointsBalanceDTO` `InboxArchiveDTO` `InboxArchiveRequest` `InboxCutoffRequest`; `CommerceDto.kt` `CancelOrderBody`
  `ConfirmCheckoutRequest` `CreateRefundRequestBody` `RefundRequestDTO` `PromotionGroupsDTO` `HomeHeroTarget`
  `VariantState`; `DriverDto.kt` `DutyResponse` `InboxArchiveDTO` `InboxArchiveRequest` `InboxCutoffRequest`
  `ParcelsUnaccountedProblem`. Each checked first: if the app sends that body by hand, the app switches to the DTO
  instead. Hand-written `@Serializable` classes in both apps and mobile-kit: none unused.
  **Done**: inbox cutoff/archive switched in both apps; roots dropped for `CredentialRoute`, `ClosureRestoreResultDTO`,
  `InboxArchiveDTO` (both). Kept: `SetPasswordDTO`/`ChangePasswordDTO`/`PointsBalanceDTO` (dropping them renames classes the
  app uses) and the commerce/driver ones the apps replace with their own bodies (app refactoring, not cleanup).

## Phase 3 - D-03 / D-04: superseded specs and documents

- [x] T050 Delete the 19 spec folders (all exist): `specs/061-fleet-foundations`, `062-driver-zone-capability`,
  `063-driver-work-assignment`, `069-delivery-slots-dates`, `072-immediate-driver-assignment`,
  `073-order-dispatch-control`, `076-effy-delivery-coverage`, `077-delivery-fee-engine-v2`, `078-effy-delivery-windows`,
  `079-effy-vs-courier-checkout`, `080-courier-fulfilment`, `081-courier-override-compensation`,
  `082-driver-operations-realignment`, `083-delivery-model-cutover`, `085-flexible-standard-delivery`,
  `088-failed-parcel-return`, `093-driver-work-sequence`, `097-same-day-by-postcode`, `114-checkout-stock-holds`.
  Live links into them: **none** from CLAUDE.md, ARCHITECTURE.md, guards, tests, code, `.specify` or other kept specs.
  Links from the documents T052 deletes go with them; `docs/driver-app-backlog.md`,
  `docs/audiences/{driver,customer}-capabilities.md` and the 2026-11 stock-holds migration (collapsed in T060) are the rest.
- [x] T051 Delete their FEATURE-HISTORY entries: 063, 069 (two: the entry and its 2026-10-07 amendment), 072, 073, 076,
  077, 078, 079, 080, 081, 082, 083, 085, 088, 093, 097, 114. 061 and 062 have none. Other entries that mention these
  numbers in passing stay (history).
- [x] T052 Delete the D-04 documents (all exist): `docs/archive/delivery-model-v1.md`, `docs/logistics-engine-architecture.md`,
  `docs/delivery-console-guide.md`, `docs/delivery-review/` (README, 01-04, `maps/`),
  `docs/prd/2026-10-delivery-model-v2-backlog.md`; and the Q1 set. Fix what links to them: CLAUDE.md:45 (gone with the
  rewrite), `docs/order-console-guide.md:9`, `docs/driver-app-design-brief.md:11` (their "not yet rewritten" banners),
  `docs/next-implementation-candidates.md:11`, and the FEATURE-HISTORY entries that stay (083/069 go; 047 and 053's links
  become plain text). `docs/archive/` keeps `core-api.md`.
- [x] T053 `rg` for every deleted path afterwards: no live link left (specs folders of kept features may still name a
  deleted doc in prose - history, unchanged).

## Phase 4 - D-06: one new baseline migration

- [x] T060 Build the baseline from the 47 migrations on a local Postgres 18 (already applied cleanly to a scratch
  database, 2026-12-19): `pg_dump --schema-only --no-owner` for the schema; reference rows with
  `--data-only --column-inserts` for the tables a migration fills (role, shop_role, attribute_definition,
  attribute_allowed_value, category, category_attribute, order_policy, points_settings, promotion_group, promotion_skin,
  housekeeping_settings, notification_settings, notification_badge_sweep, review_access, review_upkeep_state); the
  derived category tables are NOT dumped - the file ends with `SELECT public.rebuild_category_derived();` (one rule
  writes them). Keep the old baseline's head: the `effy_shopper` role block, `SET LOCAL check_function_bodies = false`,
  grants to `effy_shopper`. Strip what goose or Postgres 16 cannot run (pg_dump 18's `\restrict` lines,
  `SET transaction_timeout`). One file: `db/migrations/20261221090000_baseline.sql`; the 47 files are deleted.
- [x] T061 While collapsing, drop the schema's one dead object: the view `public.marketing_email_consent_current` (no
  reader anywhere). Every table, function and column was checked for a reader; the rest are used (inside the database:
  `courier_reaches_postcode`, `courier_delivery_state`, `haversine_km`, `run_times_ok`, `new_variant_code`,
  `shop_ops_mark_dirty`). Nothing else changes in the schema.
- [x] T062 Prove it: a fresh database from the 47 files and a fresh database from the baseline give the same
  `pg_dump` (schema + data, after the one view), diffed to identical; `goose up` applies the baseline; `goose status`
  shows one version.
- [x] T063 Tests that read migration files by name or shape: `shared/src/team/team.container.test.ts` (a 119 transition
  test: applies migrations before/after `20261114090000_backoffice_team.sql` - retire it as Phase 5 did, the writer's own
  tests stay), `packages/shared-types/src/{package-code,category-icons,category-suggest,notification-categories,
  housekeeping,messages}.test.ts`, `shared/src/notifications/notification-types.contract.test.ts`,
  `shared/src/points/vocabulary.test.ts`, `fleet/src/vehicles/no-coordinates.guard.test.ts` → read the baseline (and
  pg_dump's CHECK format `ARRAY['a'::text, …]`); `packages/shared-types/category-suggest.fixtures.json` `_note` names
  `*_catalogue_taxonomy.sql`. `migrationSql()` works unchanged.
- [x] T064 `db/README.md` "Recreate dev from scratch" and `docs/cleanup` references → the new baseline.

**What happens to dev (D-09, operator)**: dev must be wiped - the baseline cannot be applied over the current schema. `make
wipe-dev` drops schemas `public` and `admin`; the goose ledger `public.goose_db_version` lives in `public`, so it goes with
them and `goose up` recreates it holding only version 0 and `20261221090000`. Nobody edits the ledger. If `make db-up` were
run on dev WITHOUT the wipe, goose would ignore the 47 recorded versions that no longer exist on disk and try the
baseline, which fails at `CREATE SCHEMA admin` inside its transaction - nothing changes. There is no other environment.

## Phase 5 - D-07: seeds

What D-07 asks for, and where it already is:

| Needed | Source | State |
|---|---|---|
| warehouses with lat/lng | `db/seeds/shops_dev.json` via `make reset-shops` | has `location` (134) - keep |
| products per warehouse | `db/seeds/129_review_catalogue.csv` (`Shop` column) via `reset-shops`/`seed-products` | keep |
| postcode list, plans, settings, run times, quarters | `db/seeds/047_delivery_dev.sql` (133 + 135) | keep; check against the baseline |
| drivers, vans | `db/seeds/fleet_dev.json` via `make seed-fleet` | keep |
| review demo postcode | `db/seeds/129_review_demo.sql` | broken - T017 |
| banners | `db/seeds/108_banners_dev.sql` | window words - T015 |

- [x] T070 Delete orphans no target or script uses: `db/seeds/102_products_dev.csv`, `db/reset/101_minimal_catalogue_dev.sql`,
  `db/reset/101_purge_catalogue_dev.sql` (only a migration comment names it). `db/seeds/074_points_dev.sql` stays (run by
  hand with a customer email, as its header says).
- [x] T071 Run each seed against a local database built from the baseline (localities from
  `db/reference/au-localities-full.csv` through `load-localities.ts`): `047_delivery_dev.sql`, `108_banners_dev.sql`,
  `129_review_demo.sql` (`-v postcode=3999`), and `reset_shops.sql` / `reset_drivers.sql` in dry-run - each must run clean.
  The Cognito- and AWS-backed steps (`create-shops.ts`, `seed-products.sh`, `seed-fleet`) are checked by type-check only.
- [x] T072 `scripts/wipe-dev.sh` closing "Next:" lines → the full D-09 sequence below (it prints two of eleven steps today).

## Phase 6 - D-05: CLAUDE.md, ARCHITECTURE.md, path-assignment.md

- [x] T080 Rewrite CLAUDE.md's product sections to describe the warehouse model as built, in place of the stacked notes:
  - delete the three "SPEC A/B/C IS BUILT IN THE TREE" banners and "THE WAREHOUSE MODEL IS BUILT" banner;
  - **What Effy is**: one brand; Effy's own warehouses (code name `shop`, people read "Warehouse",
    `check-warehouse-words.sh`); each product in one warehouse; one package per warehouse; customers never see a warehouse;
    a warehouse runs its orders end to end; four audiences;
  - **Delivery model**: who delivers (coverage) then when (delivery days); **Coverage** (one flat list in
    `delivery_zone_postcode`, `coverage_for_postcode` only, courier = switch on + active plan, the one refusal
    sentence, `coverage.guard`, review-only postcode); **Delivery days** (`days.ts` `judgeDay`: cut-off, next day,
    a later day within days ahead at the same fee, daily limit under the per-day lock, closed weekdays/dates, warehouse
    closed/paused; quote/intent shape and refusals; carry rule; `delivery-day.ts` words + Kotlin twin; staff Change
    day, one writer); **The fee** (F2/F3: once per order, pricing point, bands, free-over, small-order, courier per
    parcel as one line, `effyFee`/`courierFee`, `fee.guard`, stored breakdown, 409 `delivery_fee_changed`); **Who
    delivers** (`order.delivery_type`, warehouses told "Effy driver"/"Courier"); **Courier** (by hand: Courier to send,
    courier-sent with an optional link, the customer told once); **Stock** (on sale = active, shortfall →
    `to_buy_quantity`); **The warehouse's day** (batch, buy list, pack sheets, Can't supply, Returned bags, eight package
    words);
  - **Driver operations (runs and routes)**: today's 135 text, kept, minus "(135)" scaffolding; the bag rules (096) kept;
  - delete: "THE OLD ARRANGEMENT IS GONE (083)", Windows (069/078/085), Courier parcels (080), override (081),
    Delivery today per postcode (097), the `STOCK IS HELD AT PAYMENT START (114)` bullet, "Delivered by Effy in a window"
    in Current status, "049 gave it the full hub-and-spoke operation";
  - keep, re-homed where needed: "A paid order always has a type", NO COMPATIBILITY FIELDS, the one-baseline fact (now
    `20261221090000_baseline.sql`), and every non-delivery rule untouched;
  - feature list: remove the 19 D-03 entries, fix 133/134/135 status lines (Q4), add 136.
- [x] T081 ARCHITECTURE.md: searched - no window/slot/hub/round/consignment/override text; it is domain-neutral. One line
  in the data section: `shop` is the code name of an Effy warehouse. Nothing else.
- [x] T082 `docs/api/path-assignment.md`: the service table is current. Fold the per-feature history notes for 133-135 into
  today's counts (one line per gateway), keep the earlier notes (gateway history), and state that 136 adds and removes
  no route. The "decided, not built" note exists nowhere now (searched CLAUDE.md, ARCHITECTURE.md, path-assignment.md,
  constitution, README) - it went with A's banner rewrite; nothing to remove.
- [x] T083 The constitution needs nothing: its body has no old-model text (searched); its Sync Impact follow-up is history.

## Phase 7 - D-08: full run (real results into `baseline.md`)

- [x] T090 `pnpm -r typecheck`; `pnpm -r test` (re-run alone any test that times out under the parallel run).
- [x] T091 Every guard: each `scripts/check-*.sh`, `scripts/*-guard.sh`, `make store-texts`, `make toast-guard`,
  `make app-updates-check`, `make legal-docs-check`, `make email-check`, `pnpm --filter @effy/design-system test`, the
  three contract generators (`contract:gen`, `driver-contract:gen`, `commerce-contract:gen`) compared with the tree,
  `make cm-tokens-check`.
- [x] T092 Container suites on a local Postgres 18 from the ONE baseline, per package (shared, admin, catalog, commerce,
  customer, driver, fleet, inventory, notifications, ops, orders, shop, storefront).
- [x] T093 Customer app (`apps/customer-mobile`): `./gradlew :shared:testAndroidHostTest :androidApp:assembleDebug
  :shared:compileKotlinIosSimulatorArm64`. Driver app likewise plus `:androidApp:compileReleaseKotlin`. No `make cm-apk` /
  `dm-apk` (they raise the build number).
- [x] T094 Web builds: back-office, shop-web, customer-web `pnpm build`.
- [x] T095 Gateway count: `gateway-capacity.contract.test.ts` and the tree's count per gateway. Expected unchanged:
  shared 201, staff 211, catalogue 45 of 300 (136 removes no route).
- [x] T096 FEATURE-HISTORY entry 136 (what went, verification, operator steps); CLAUDE.md feature list line.

---

## D-09 - Operator: wipe and rebuild dev (none run by Claude)

In order. Commit 136 first: `wipe-dev` and `db-up` refuse uncommitted migrations.

```sh
git add -A && git commit                      # 136; push when happy
make wipe-dev ENV=dev                         # type "wipe dev": drops public+admin (and the goose ledger), applies the ONE
                                              # baseline, deletes every user in the four Cognito pools, empties the media bucket
make db-status ENV=dev                        # expect exactly one applied version: 20261221090000
make load-localities ENV=dev CSVREL=db/reference/au-localities-full.csv REPLACE=1   # seed-delivery needs the VIC set
make create-first-admin EMAIL=<your address> NAME="<your name>" ENV=dev
make seed-delivery ENV=dev                    # settings, run times, quarters (= pricing point in dev), postcodes, fee plans, closed dates
make reset-shops ENV=dev                      # the three warehouses with locations + logins + products and pictures
make seed-fleet ENV=dev                       # vans (and any dev drivers)
make seed-banners ENV=dev
make review-seed ENV=dev POSTCODE=<the demo postcode you used before>
make plan ENV=dev                             # expect no changes (T024 removes an unused variable only)
make edge-deploy-all ENV=dev                  # every stack (136 touched orders, ops, shared code used by all)
git push                                      # Amplify rebuilds customer-web, shop-web, back-office
make legal-docs ENV=dev                       # the wipe emptied the media bucket
make app-updates ENV=dev                      # likewise
make review-ready ENV=dev UNTIL=<yyyy-mm-dd> SET=both   # review accounts are gone with Cognito; prints new codes once
make review-check ENV=dev SET=both
make gateway-usage ENV=dev                    # expect shared 201, staff 211, catalogue 45
make cm-apk && make dm-apk                    # + iPhone builds per docs/runbooks/mobile-builds.md
```
Then in back-office: Settings › Routing - the real quarters; Categories - upload the category pictures again
(`~/Projects/category-icon-kit/pilot/out`, 127) since the bucket was emptied; Home hero - add slides if wanted (none are
seeded; the app shows the plain header). `make db-shopper-role` is NOT needed (the wipe keeps roles); the PIN pepper is
in Secrets Manager and untouched.

## D-10 - Operator walk (dev)

Two customers (A, B), two drivers on duty with vans (one chilled+frozen), three warehouses seeded.

- [ ] **Before 11:00** - customer A, listed postcode: checkout says "Arrives today" with the countdown; pay; the order
  page, receipt and email say "Arrives today".
- [ ] **After 11:00** (or set the cut-off to a minute from now) - the open checkout changes to "Arrives tomorrow" without a
  reload; Pay on the stale screen → refused with the new day shown.
- [ ] **A chosen day** - "Choose another day", pick a later day → same fee; order says "Arrives <day>"; back-office Change
  day offers only open days, logs it, customer told "Your delivery day changed".
- [ ] **Full day** - daily limit 1, customer A pays one; customer B's checkout offers the next open day, not today.
  Reset the limit to 1,000.
- [ ] **Courier** - unlisted postcode: courier panel, one "Courier delivery" line, Pay disabled until accepted; the
  warehouse: Courier to send → Mark sent with a link → customer sees "Sent by courier" + Track parcel, told once.
  Switch courier off → the refusal sentence.
- [ ] **Can't supply** - a staff (not manager) user marks a package Can't supply → whole order cancelled and refunded,
  customer told, the other warehouse's package Cancelled and its staff told.
- [ ] **Two-warehouse order waiting** - pack one warehouse's part: it shows "Waiting for the rest of the order";
  back-office names the other warehouse; at the run it is in Dispatch's Waiting with that reason; pack the second →
  it goes on the next run, never split.
- [ ] **Main and late run** - at 13:00 two routes in different directions, the frozen order on the capable van, drivers
  told "Your route is ready"; pickups first (a wrong bag refused), a photo drop; at 15:00 the late run plans the rest;
  a driver's second route starts from their location ("From driver's location") or their last stop.
- [ ] **Failed delivery three times** - fail one drop ("Nobody home", door photo) → return stop; the warehouse scans
  the bags in → order moves to the next day, customer told; repeat to the attempts limit (or set it to 1) → "Could not
  deliver", items refunded within 5 minutes, fee kept, Returned bags says dispose.
- [ ] **Words** - search every customer, warehouse, back-office and driver screen: no window, slot, ASAP, any time,
  Same-day/Standard, surcharge, hub, collection run or courier-service wording.
- [ ] **Review sets** - each set's review driver gets a demo route and works it to the end; nothing appears in real
  Dispatch.
