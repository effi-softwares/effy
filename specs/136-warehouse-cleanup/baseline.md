# 136 - Warehouse Cleanup: baseline and verification

## T001 - starting point

The tree started at `6b59f046` (135), clean and in step with `origin/dev`. 135's T093 had verified that exact commit the
same day (`specs/135-runs-route-engine/baseline.md`), so its results are 136's baseline. Known failures before 136:

- customer app host tests: `UnitPriceWordsTest` (expects 17 fixture amounts, the fixture has 22).
- `scripts/check-no-telemetry-pii.sh` flags `apis/edge-api/notifications/src/worker/drain.ts`.
- container: admin `promotions/promotions.container` (reaches for `DB_HOST`), shop `availability/repository.container`,
  catalog `imports/list`, `products/list`, `taxonomy/taxonomy-writer` (fixtures / `S3_MEDIA_BUCKET`), shared
  `shopper-handler` (needs TCP and a fresh role).
- `make cm-tokens-check` (found while verifying 136; same on a clean checkout of `6b59f046`): `check-mobile-assets.mjs`
  lists driver-app drawables not declared in `packages/design-system/mobile-assets/` (avatars, icons), and
  `check-compose-theme.mjs` rewrites `packages/design-system/stripe/storefront-appearance.ts` with 2-space indents. Not 136's;
  the rewritten file was restored.

## T033 - what the dead-word search leaves, and why

Searched: slot, window, hub, collection run, consignment, override, stock_hold, today_offered, zone group, asap, any_time
and the identifiers A-C deleted, over `apis apps packages scripts infra config db/seeds db/reset Makefile README.md
docs/store-submission`. What is left:

| Hit | Why it stays |
|---|---|
| `coverage.container.test` (`todayOffered`), `availability.test` (`stock_hold`), `delivery-isolation.contract.test` (`consignment`), `render.test` (a label never names a window), the fee/checkout/coverage guards' GONE and LEAKS lists, `CoveragePanel.test`, `PaymentStep.test`, `DeliveryTypeSection.test`, `order-stage.test` ("hub"), `DriversListScreen.test`, `audience.container.test` (clearance refused) | each asserts the word is ABSENT |
| `scripts/check-delivery-words.sh`, its Makefile line | the guard that fails the words |
| Kotlin `override`, the browser `window`, `WindowInsets`, rate-limit / OTP / print / insights windows, Radix `Slot`, review account `slot`, variant option slot, Amplify `Hub`, "same day last week", SSM `Standard` tier | not delivery |
| the `delivery_type_changed` refusal | live (who delivers changed since the quote) |
| superseded legal document versions (`driver-handbook/v1`, `privacy-policy/v1-v2`, …) and their generated copies | version history; the apps never serve them as current |
| `apps/back-office/src/features/tours/tours.ts` "3: the stock hold time went with the holds (133)" | explains the tour's version number |
| `notification_type_check` still allows `order_out_for_delivery` | a live notification type (not the old model); its sender question is the notifications backlog's |

## Phase 2 - D-02 results

- **Deleted** (no reader anywhere): 36 shared-types exports (T040, list in `tasks.md`) and `delivery-window.ts`; five
  more used only by their own tests (`addYears`, `isEveryone`, `isVariantCode` with `VARIANT_CODE_PATTERN`, `unitsOf`,
  `unitBelongs`) with those test cases. Kept, used only by tests because they pin wording to a document or fixture:
  `DELETION_HELP_ANSWER`, `DRIVER_RETENTION_SENTENCE`, `MESSAGE_EVENTS`, `DESTINATION_KINDS`, `SIGN_IN_ISSUES`.
- **Kotlin DTOs**: both apps' inboxes now send `InboxCutoffRequest` / `InboxArchiveRequest` (they built the same JSON by
  hand). Contract roots dropped: customer `CredentialRoute`, `ClosureRestoreResultDTO`, `InboxArchiveDTO`; driver
  `InboxArchiveDTO`. **Left on purpose**:
  - `SetPasswordDTO`, `ChangePasswordDTO`, `PointsBalanceDTO`: removing their roots makes the generator RENAME two classes
    the app uses (`PasswordWriteDTOMode` → `Mode`, `CustomerPointsNextExpiry` → `NextExpiry`).
  - commerce `CancelOrderBody`, `ConfirmCheckoutRequest`, `CreateRefundRequestBody`, `RefundRequestDTO`,
    `PromotionGroupsDTO`, `HomeHeroTarget`, `VariantState`; driver `DutyResponse`, `ParcelsUnaccountedProblem`: live routes
    the apps call with bodies of their own. Moving the app onto them is app refactoring, not warehouse cleanup.
- `packages/api-client` has no endpoint methods. Every `/…/v1/…` path in back-office, shop-web, customer-web, web-kit and
  both apps matches a route in a `serverless*.yml`: no client calls a deleted route.

## Phase 4 - D-06, the baseline

- Built from the 47 migrations applied by goose to a local Postgres 18 (`pg_dump --schema-only --no-owner -n public -n
  admin`, reference rows `--column-inserts`, all in UTC). Edited as the 2026-10-23 baseline was: no `--` comments or `SET`
  lines, no `\restrict`, no `CREATE SCHEMA public`, the `effy_shopper` role block and both `CREATE EXTENSION`s written in,
  `ALTER DEFAULT PRIVILEGES` without `FOR ROLE postgres`, Postgres 18's named NOT NULL constraints written plainly,
  categories inserted parent first, the three derived category tables rebuilt by `rebuild_category_derived()`.
- One object dropped while collapsing: the view `public.marketing_email_consent_current` (no reader). Every other table,
  function and column has a reader (a check of every one, 2026-12-19).
- **Proof**: a fresh database from the 47 files and one from the baseline (goose `up`, `status` = one version):
  all **162 tables identical** row for row, derived tables included; the 4 sequences identical; the schema identical
  except **seven CHECK constraints** written with `BETWEEN`, which Postgres prints back with different redundant
  brackets (same meaning).
- Postgres 16: no Postgres 16 server here and Docker is not running, so the file was scanned instead: no
  `transaction_timeout`, `\restrict`, `MAINTAIN`, `NOT ENFORCED`, `VIRTUAL`, `JSON_TABLE`, `uuidv7`, named NOT NULL
  `ADD CONSTRAINT`, `postgres` role. **The first real Postgres 16 run is the operator's `make wipe-dev`** - if it refuses,
  nothing is applied (one transaction).

## Phase 5 - D-07, the seeds

On a database built from the baseline with the full locality set: `047_delivery_dev.sql`, `108_banners_dev.sql` and
`129_review_demo.sql` (`postcode=3999`) run clean, and clean again (re-runnable); `reset_shops.sql` and `reset_drivers.sql`
dry-run clean; `purge-orders.sh` passes its own preflight and dry run; `seed-list-volumes.sh`'s order insert passes the
paid-order day check. `create-shops.ts`, `seed-products.sh` and `seed-fleet` need Cognito: type-checked only.

## T090-T095 - full run (2026-12-19)

- `pnpm -r typecheck`: every package passes.
- `pnpm -r --no-bail test`: every package passes but one file under the parallel run - notifications
  `worker/drain.test.ts` (20,000 deliveries, timed); alone 17/17. A first run also timed out customer
  `pre-sign-up.test.ts`; alone 4/4. Counts: shared-types 700, shared 1740, shop 367, customer 219, admin 250, commerce 251,
  back-office 397, shop-web 553, customer-web 685, design-system 56, emails 20, legal-content 27.
- Guards: every `scripts/check-*.sh` and `*-guard.sh` passes but `check-no-telemetry-pii.sh` (pre-existing);
  `make store-texts`, `toast-guard`, `app-updates-check`, `legal-docs-check`, `email-check`, `delivery-words-guard` pass;
  `make cm-tokens-check` fails as on HEAD (above). The three Kotlin contract generators reproduce the working tree byte
  for byte (`contract:check` compares with git, so it fails until 136 is committed).
- Container suites on a local Postgres 18 from the ONE baseline: shared **33/33** (shopper-handler over TCP), commerce 6/6,
  customer 8/8, driver 5/5, fleet 10/10, inventory 1/1, notifications 6/6, ops 1/1, orders 12/12, storefront 1/1, admin 9/10,
  catalog 7/10, shop 15/17 - the failures are the known ones, plus shop `insights/repository.container` "redesign 2", which
  places orders 20 and 50 minutes ago and asks for "today": run at 00:20 Melbourne they are yesterday's (see the re-run below).
- Customer app: `:shared:testAndroidHostTest` 628/629 (`UnitPriceWordsTest`, pre-existing), `:androidApp:assembleDebug`,
  `:shared:compileKotlinIosSimulatorArm64` pass. Driver app: host tests 240/240, `:androidApp:assembleDebug`,
  `:androidApp:compileReleaseKotlin`, iOS compile pass. No `cm-apk`/`dm-apk` (they raise the build number).
- Web: back-office, shop-web, customer-web `pnpm build` pass.
- Gateways (the tree, `gateway-capacity.contract.test.ts`): shared 201/300, staff 211/300, catalogue 45/300 - unchanged.
