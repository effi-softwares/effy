# Tasks: Store Reviewer Access (129)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: included - the repo's quality gates require unit/container tests and guards for every writer, predicate and
contract (plan, Constitution Check "Quality gates").

**Order**: the stories depend on each other in one direction. Review access must exist (US4) and the accounts be marked
with codes (US5) before a reviewer can sign in (US1) or get demo work (US2). Review checkout (US3) and history (US6)
need only the marks. The texts (US7) describe all of it. Phases follow that order; story labels keep the spec's
numbers. The operator runs every Terraform, migration, seed and deploy step (marked OPERATOR). Never commit or push.

**Paths**: `EA` = `apis/edge-api`, `BO` = `apps/back-office/src`, `ST` = `packages/shared-types/src`,
`RV` = `apis/edge-api/shared/src/review`, `SS` = `docs/store-submission`.

## Phase 1: Setup

**Goal**: the law, the words and the tables exist; nothing behaves differently.

- [X] T001 Confirm the operator approved constitution v4.4.0; remove "PROPOSED … awaiting the operator's approval" from the Sync Impact Report and "(proposed, awaiting approval)" from the version line in `.specify/memory/constitution.md`. **Stop the feature here if it is not approved.**
- [X] T002 [P] Update CLAUDE.md: Auth (a review-driver bullet beside 124's PIN bullet, pointing to `@effy/edge-shared/review`), Prohibited values (the four review addresses, for those accounts only), and a 129 line in "Features recorded"
- [X] T003 [P] Create `ST/review-access.ts` from contracts/words.md: `REVIEW_ACCOUNTS`, `ReviewSlot`, `REVIEW_POINTS_TARGET`, `REVIEW_ORDER_HOURS`, `REVIEW_ACCESS_MAX_DAYS`, `REVIEW_DEMO_IDLE_HOURS`, `REVIEW_DEMO_PHOTO_DAYS`, `REVIEW_POINTS_ONLY_SENTENCE`, and the DTOs `ReviewAccessView`, `ReviewAccountRow`, `SignInRow`, `ReviewOrderRow` from contracts/review-access-api.md; `review-access.test.ts` (four slots, unique addresses, each address `hello+…@effyshopping.com`, audience/store pairs); export from `ST/index.ts`
- [X] T004 [P] Add live kind `review` (back-office) to `ST/live.ts` with a comment; update `live.test.ts`
- [X] T005 Migration `db/migrations/<ts>_store_review_access.sql` (new file; never edit a committed one): `review_access` (row id 1 inserted), `review_access_change`, `review_account` (+ `review_account_target_ck`, unique ids), `review_driver_code`, `review_demo_set` (+ one-open-set partial unique index), `review_upkeep_state` (row id 1); `"order".review` + CHECK + partial index + `order_review_fixed` trigger (refuses any UPDATE of the column); `shop.is_demo` + unique partial index; `delivery_zone_postcode.review_only` + check (`NOT review_only OR zone_id IS NULL`); `points_entry_reason_check` replaced with `review_top_up` added; `public.review_access_on()`; `coverage_for_postcode` dropped and recreated with `p_review boolean DEFAULT false` (data-model.md "Changed function"); goose up/down/up on local Postgres
- [X] T006 [P] Scaffold the stack `EA/fleet/serverless.review.yml` (service `effy-edge-fleet-review`, staff gateway httpApi id + back-office authorizer from SSM like `serverless.phones.yml`, env for the OTP table name, OTP HMAC secret ARN, driver pool id, payment secret ARN; `reviewUpkeep` with `rate(5 minutes)` and a daily `cron` at 03:00 Effy time computed from `OPERATING_TZ` at build, input `{ "daily": true }`); add `fleet-review` to `EA/shared/src/lib/serverless-stacks.ts`; add `EDGE_STACK_DIR_fleet-review`, `EDGE_STACK_CONFIG_fleet-review`, the `edge-deploy` usage text and `EDGE_ALL_SERVICES` (after `fleet-phones`) in `Makefile`
- [X] T007 [P] Terraform `infra/envs/dev/review-access.tf`: SSM ARNs the stack reads; IAM for `fleet-review` (`dynamodb:GetItem/PutItem/DeleteItem/Query` on the OTP table, `secretsmanager:GetSecretValue` on the OTP HMAC secret and the payment secret, `cognito-idp:AdminUserGlobalSignOut` on the driver pool); for `auth` add `dynamodb:PutItem` (review-use) if not already granted; CloudWatch alarms `review_code_limited ≥ 1/5 min`, `review_code_failed ≥ 10/1 h`, `review_upkeep_failed ≥ 1/15 min` to the alerts topic
- [X] T008 [P] `docs/api/path-assignment.md`: a `fleet-review` row (staff, back-office, review access and demo work; one writer `@effy/edge-shared/review`) and a 129 note (staff 233 → 242/300); update `EA/shared/src/lib/gateway-capacity.contract.test.ts` expectations if it pins a count
- [ ] T009 OPERATOR: `make db-up ENV=dev`; `make apply ENV=dev`; `make gateway-usage ENV=dev` (confirm staff ≈ 233 before any new route)

## Phase 2: Foundational - Stage A, review data kept apart (blocks every story)

**Goal**: with no account marked, nothing changes for anyone; once data is marked, no real reader can see it.

- [X] T010 Create `RV/sql.ts`, the only place these are written: `realOrderSql(o)` (`o.review IS NULL`), `realPackageSql(sf)` (the package's shop is not the demo shop: `NOT EXISTS (SELECT 1 FROM public.shop ds WHERE ds.id = sf.shop_id AND ds.is_demo)`), `realCustomerSql(c)`, `isReviewCustomerSql(c)`, `isReviewDriverSql(d)`, `notDemoWorkSql(o)` (`o.review IS DISTINCT FROM 'demo_work'`); plus `isReviewCustomer(q, customerId)` and `isReviewDriver(q, driverId)`; `RV/index.ts`; add `"./review": "./src/review/index.ts"` to `EA/shared/package.json` exports; `sql.test.ts`
- [X] T011 Create `RV/review.guard.test.ts`: (a) the named reader list from research R7, where each listed file's SQL that reads `public."order"` / `"order"` uses `realOrderSql(`/`notDemoWorkSql(`, and each that reads `shop_fulfillment` as work uses `realPackageSql(`, or carries `review-exempt: <reason>`; (b) no INSERT/UPDATE/DELETE on `review_*` tables outside `RV/`; (c) no UPDATE/DELETE of `review_access_change`; (d) no write of a `review#` DynamoDB key outside `RV/grants.ts`; (e) no read of `review-use#` outside `EA/fleet/src/review/`; (f) no log call in `RV/` or `EA/auth/src/otp/review.ts` that names `code`
- [X] T012 [P] Create `RV/review-addresses.guard.test.ts`: the four addresses appear only in `ST/review-access.ts`, `SS/review/`, `SS/review-access.md`, `specs/129-store-review-access/`, `.specify/memory/constitution.md` and CLAUDE.md; any other `hello+` address anywhere in the repo fails
- [X] T013 [P] Apply the predicates in `orders`: `EA/orders/src/customers/repository.ts`, `orders/repository.ts`, `orders/assignments.ts`, `reports/money.ts`, `activity/points.ts`, `housekeeping/activity.ts`, `delivery-details/service.ts` (`realOrderSql`/`realCustomerSql`; review orders never offered to an order tool - an order fetched by id with `review` set answers `404`); add `reviewAccount: boolean` to each customer list row (FR-010)
- [X] T014 [P] Apply the predicates in `fleet`: `EA/fleet/src/planner/{sql,repository,service,release}.ts` (gather no demo-shop package via `realPackageSql`; `loadCandidates` excludes `isReviewDriverSql`; `releaseUnworkable` and the overdue/opening/returns pushes skip rounds of review drivers), `dispatch/{sql,windows}.ts`, `exceptions/sql.ts`, `deliverydays/repository.ts`, `sequence/sql.ts`, `hub/repository.ts`, `overview/*`, `reports/*`; add `reviewAccount: boolean` to each row of `drivers/list.ts` (FR-010)
- [X] T015 [P] Apply the predicates in `shop`: `EA/shop/src/insights/{repository,reconcile,rollup,stock}.ts` (review orders' items name real shops), `today/*`, `orders/repository.ts`
- [X] T016 [P] Apply the predicates in `admin` and `admin-messages`: `EA/admin/src/promotions/promotion-extras.ts` (statistics), `EA/admin/src/messages/service.ts` and the audience queries (no review customer or review driver in any count or send, research R14); the shops list labels a demo shop (`isDemo: true`)
- [X] T017 [P] Points readers: every points report and the liability figure use `realCustomerSql` (`EA/orders/src/activity/points.ts`, `EA/shared/src/points/reads.ts` report functions only - the ledger itself is untouched); the points expiry notice in `EA/notifications` skips review customers
- [X] T018 Coverage: `EA/shared/src/delivery/coverage.ts` `coverageForPostcode(q, postcode, opts?: { review?: boolean })` passes `p_review`; `EA/customer/src/addresses/model.ts` passes `isReviewCustomerSql` for the signed-in customer; `EA/shared/src/delivery/quote.ts` passes `review` from `isReviewCustomer`; staff callers unchanged; update `coverage.guard.test.ts` only if it pins the call shape; container test: a `review_only` postcode answers `effy` for review, `none`/`unknown_postcode` otherwise, even with courier delivery on
- [X] T019 [P] Demo shop seed: `scripts/review-seed.ts` + `make review-seed ENV=<env> POSTCODE=<4 digits>` (refuses without `POSTCODE`, refuses a postcode already on the list unless it is already the `review_only` one): idempotently creates the `is_demo` shop "Effy Demo Pantry" (contracts/words.md), about eight products through `insertProduct` (`@effy/edge-shared/catalog` `authoring.ts`, the one writer), each with Effy's hold (status `unavailable`), untracked stock, one chilled; the `review_only` postcode with no group and a distance band from the hub
- [X] T020 `RV/review.container.test.ts` (first part): seed a review customer, a review order with items from a real shop and no packages, and a demo-shop package; assert the order is absent from the back-office order list and search, customers' order counts, the money report, shop Insights after a rollup, promotion statistics, points reports and the shop's queue and Today; assert the package is absent from planner gathering, dispatch, hub, exceptions and overview. Extended by T046 and T058
- [ ] T021 OPERATOR (Stage A): `make edge-deploy` for `fleet`, `orders`, `shop`, `admin`, `admin-messages`, `notifications`, `commerce`, `customer`, `storefront`; `make review-seed ENV=dev POSTCODE=…`; check the storefront shows no demo product and the demo postcode is refused

**Checkpoint**: review data is invisible to every real reader; nobody is marked yet.

## Phase 3: User Story 4 - The operator turns review access on (Priority: P1)

**Goal**: one switch with an end date, off by itself after it, and the page that shows readiness.

**Independent Test**: turn review access on with an end date, check the page; set an end in the past minutes away and see it off; check that a manager cannot change it.

- [X] T022 [US4] `RV/access.ts`, the one writer of review state: `readAccess(q)`, `turnOn(tx, { endsOn, actorSub })` (date ≤ today + 30 on Effy's clock, ends 23:59 that day; `end_too_far` / `end_in_past`), `changeEnd`, `turnOff`, each appending `review_access_change`; `access.test.ts` + container test for the 30-day limit and `review_access_on()` turning false after the end
- [X] T023 [US4] `RV/grants.ts`, the one writer of the DynamoDB mirror (contracts/auth-review-code.md): `writeGrant(q, driverId)` / `removeGrant(driverId)` / `syncAllGrants(q)` from Postgres, signed calls through `EA/shared/src/lib/sigv4` like `phones/ticket.ts`; `digestReviewCode(code)` with the OTP HMAC key (`review:` prefix, same HMAC as `auth/src/otp/codec.ts digestCode`); `grants.test.ts` with a fake fetch (marked+on+code → expiresAt = end; off → 0; no code → empty digest; unmarked → DeleteItem)
- [X] T024 [US4] `RV/activity.ts`: an activity source over `review_access_change` with the log lines in contracts/words.md, for `activityResponse` (104); register it where activity sources are listed so `activity.guard.test.ts` passes
- [X] T025 [US4] `EA/fleet/src/review/` repository + service: `view(q)` building `ReviewAccessView` (four rows from `REVIEW_ACCOUNTS`, the account found at each address in its audience, readiness checks per contracts/review-access-api.md, `endsSoon`, `lastUpkeepAt`); `setAccess` (admin only via the staff record, 119), which writes, commits, then `syncAllGrants`, `announce("review")` and `admin.audit_log`
- [X] T026 [US4] Handlers in `EA/fleet/src/functions/`: `review-access-get.ts` (`GET /fleet/v1/review-access`), `review-access-put.ts` (`PUT`), `review-access-activity-get.ts` (`GET …/activity`); declare them in `serverless.review.yml`; route tests (403 for manager/csa on PUT, 422s)
- [X] T027 [US4] `EA/fleet/src/functions/review-upkeep.ts` + `RV/upkeep.ts` skeleton: takes `review_upkeep_state` with an advisory lock; step 1 (`syncAllGrants`, `ended_by_date` once per end); records `last_pass_at`/`last_outcome`; metric `review_upkeep_failed` per failed step; `announce("review")` when anything changed. Steps 2-4 are filled in by US2, US3 and US6
- [X] T028 [P] [US4] Back-office feature `BO/features/review-access/`: `api.ts` (repo), `queries.ts` (query keys), `ReviewAccessScreen.tsx` (route `/settings/review-access`: status block, warning, accounts `StaticTable`, sign-ins and orders sections as placeholders until US1/US3, head "More" → activity drawer), `TurnOnDialog.tsx`, `TurnOffDialog.tsx`; skeleton in the page's own shape (`DetailPageSkeleton`/`StaticTable loading`); words from contracts/words.md; shadcn as-is, one control size
- [X] T029 [P] [US4] Wire-up: a "Review access" row in `BO/features/settings/SettingsIndexScreen.tsx`; the route in the router; the live kind `review` → `queries.ts` keys in `BO/features/live/routes.ts`; `useTourPage("review-access", …)` with `data-tour` keys; tour `RA` in `BO/features/tours/tours.ts` and `specs/107-backoffice-guided-tours/spec.md` (contracts/words.md, step 3 `roles: ["admin"]`); write controls hidden for non-admins
- [X] T030 [P] [US4] Back-office tests: `ReviewAccessScreen.test.tsx` (off, on, ends soon, manager sees no write buttons), and the existing `tours.guard`, `skeletons.guard`, `list-screens.guard` pass

**Checkpoint**: the switch works and ends by itself; the grants follow it (still empty - nobody is marked).

## Phase 4: User Story 5 - The operator marks the accounts and sets each driver's code (Priority: P1)

**Goal**: only the four approved addresses can be marked; a driver's code is shown once.

**Independent Test**: try to mark another address (refused); mark the four; set a code, see it never shown again, replace it.

- [X] T031 [US5] `RV/access.ts`: `mark(tx, slot, actorSub)` (find by the slot's address in its audience, citext; `no_account`, `already_marked`), `unmark(tx, slot, actorSub)` (delete the mark and a driver's code row; end its open demo set `unmarked`), `setCode(tx, slot, actorSub)` (driver slots only; `crypto.randomInt` six digits; store `digestReviewCode`; return the code to the caller only); container tests for every refusal and that no column anywhere holds the code
- [X] T032 [US5] Service + handlers: `POST …/accounts/{slot}/mark`, `…/unmark`, `…/code` in `EA/fleet/src/functions/` and `serverless.review.yml`; after commit: `writeGrant`/`removeGrant`; on unmark or a replaced code call `endDriverSessions` (`@effy/edge-shared/phones` `sessions.ts`) for the driver; audit + `announce("review")`; the code response is never logged (`setCode` handler test checks the log lines)
- [X] T033 [P] [US5] Back-office: Mark / Unmark… / Set code… / Replace code… actions in the accounts table; `SetCodeDialog.tsx` (the code large, Copy, the once-only sentence, the store's form named), `UnmarkDialog.tsx`; readiness column shows the first missing check; tests
- [X] T034 [P] [US5] Labels: "Review account" badge in `BO/features/customers` and `BO/features/drivers` list rows (`reviewAccount`), "Demo - hidden" in `BO/features/shops` (`isDemo`); tests

**Checkpoint**: four accounts marked, two codes set, grants in DynamoDB.

## Phase 5: User Story 1 - A driver app reviewer signs in with the code (Priority: P1) 🎯 MVP

**Goal**: a reusable code works for the two review drivers only while review access is on; every use is recorded.

**Independent Test**: on an unregistered phone, sign in with each review driver and its code; turn review access off and try again; replace a code while signed in.

- [X] T035 [US1] `EA/auth/src/otp/review.ts`: `readGrant(pool, sub)` (GetItem, 1.5 s timeout, unreadable → `null` + `review_grant_unreadable`), `countTry(pool, sub, now)` (UpdateItem ADD on the hour and day items, TTL; limits 6/24), `encodeReview`/`decodeReview` (`r1:<expiresAt>:<digest>`), `verifyReview(answer, offered, now, key)` (constant time), `recordUse(pool, sub, clientId, now)` (PutItem `review-use#`, TTL 90 days, never throws); no `pg` import; `review.test.ts`
- [X] T036 [US1] `EA/auth/src/functions/create-auth-challenge.ts`: after 124's ticket branch, driver pool only - grant present → review mode or the closed envelope, never `sendCode` (contracts/auth-review-code.md); a session that already holds a review envelope reuses it; metrics `review_code_offered/closed/limited`; `triggers.test.ts` cases: no grant → email as before; on → no email, review params; off/ended/no code/over limits → closed, no email; customer/shop/admin pools never read a grant
- [X] T037 [US1] `EA/auth/src/functions/verify-auth-challenge.ts`: `mode === "review"` → driver pool, user exists, `now <= expiresAt`, digest match; on success `recordUse`; metric `review_code_failed` on a wrong answer; tests (right, wrong, expired between offer and answer, unknown user, wrong pool)
- [X] T038 [US1] Driver service: `EA/driver/src/driver/service.ts` `requireDriver` raises `DriverAccessError("signed_out")` for a review driver while `review_access_on()` is false (one query beside the driver row, `isReviewDriverSql`); `service.test.ts` + repository container test
- [X] T039 [US1] Sign-ins: `GET /fleet/v1/review-access/sign-ins` (Query `review-use#` for both review drivers, newest 50, `capped`), handler + `serverless.review.yml`; fill the "Code sign-ins" section of `ReviewAccessScreen.tsx`; tests
- [ ] T040 [US1] OPERATOR: `make edge-deploy SERVICE=auth ENV=dev` → `SERVICE=driver` → `SERVICE=fleet-review`; back-office deploy; mark, set codes, turn on; walk quickstart rows 1, 2, 12, 13

**Checkpoint**: a reviewer can sign in to the driver app; with US4-US5 this is the MVP that unblocks the driver app's review (Today is still empty).

## Phase 6: User Story 2 - A driver app reviewer always finds a run to work (Priority: P1)

**Goal**: an open demo set per review driver at any hour, replaced when finished, idle or reset; never seen by anyone real.

**Independent Test**: at an hour with no real round open, work a whole demo set through the driver app; a new one appears; a real driver and back-office saw nothing.

- [X] T041 [US2] Read before writing (plan Risks): `EA/fleet/src/planner/repository.ts` `commitWave` and the pass lock; `EA/driver/src/work/{service,open,load,checkin,delivery,complete,drop-window}.ts` for any read of the slot booking, shop status or window that demo rows must satisfy. Record the findings in `research.md` R10 ("Read in tasks") and adjust T042 if `commitWave` cannot be reused (then `demo-work.ts` writes the rounds and `review.guard.test.ts` names it the second round writer)
- [X] T042 [US2] `RV/demo-work.ts` `buildDemoSet(tx, driverId, now)`: under the planner's advisory lock; three `review = 'demo_work'` orders owned by the same store's review customer (none → the set is not built and readiness says so), paid, Effy, promise `day` for today, no slot booking, recipient names/addresses from contracts/words.md at the demo postcode, items from demo products; `recordDeliveryType`; `shop_fulfillment` at the demo shop `ready_for_pickup`; `createFirstParcels`; a second bag on one package through the parcel writer (096); `order_package_delivery` for each; a collection round (demo shop pickup, hub check-in) and a delivery round (three drops) for the driver via the round writer; deadlines per research R10; a `review_demo_set` row
- [X] T043 [US2] `RV/demo-work.ts` `keepOpen(tx, now)` (unfinished demo collection rounds: `deadline_at = greatest(deadline_at, now + planning_lead_min)`; delivery rounds: `deadline_at = greatest(deadline_at, now + 2 h)`), `endSets(tx, now)` (finished → `finished`; `last_touched_at` older than 12 h → cancel its open rounds, `idle`), `resetSet(tx, driverId, actorSub)`
- [X] T044 [US2] Upkeep step 2 in `RV/upkeep.ts`: while `review_access_on()`: `endSets`, `buildDemoSet` for each marked review driver without an open set, `keepOpen`; metric `review_demo_built`; reset route `POST …/accounts/{slot}/reset` for driver slots (handler + `serverless.review.yml`) and a "Reset demo work" action in `ReviewAccessScreen.tsx`
- [X] T045 [US2] Customer side of demo work: `EA/commerce/src/orders/repository.ts` list and get leave out `notDemoWorkSql`; `EA/customer/src/closure` open-order checks leave out demo work; `notify()` in `EA/shared/src/notifications` records `skipped` for a customer recipient whose subject is a `demo_work` order; tests for each
- [X] T046 [US2] `EA/fleet/src/review/demo-work.container.test.ts`: build a set and run it through the driver service's own functions in order (Today open at 03:00 Effy time, collect both packages and both bags by typed code and by hand, hub check-in, load, deliver two with a photo, fail one, return it); `finish_collection_first` before collecting; the set ends `finished` and the next upkeep builds a new one; a real driver cleared everywhere gets none of it from `runPass`; extend `RV/review.container.test.ts` (T020) with the set's orders and packages
- [X] T047 [P] [US2] Demo photos: `EA/customer/src/erasure/photos.ts` `removeOldPhotos` also takes proof photos on `demo_work` orders older than `REVIEW_DEMO_PHOTO_DAYS` (one more condition); `erasure.container.test.ts` case
- [ ] T048 [US2] OPERATOR: deploy `fleet`, `commerce`, `customer`, `notifications`, `fleet-review`; walk quickstart rows 3, 4, 5

**Checkpoint**: the driver app is reviewable end to end.

## Phase 7: User Story 3 - A customer app reviewer places an order with points (Priority: P1)

**Goal**: review orders paid wholly in points, with no packages, cancelled after 24 hours with points returned.

**Independent Test**: place an order as a review customer; check that no shop, stock, window, list or report changed; after 24 hours it is cancelled and the points are back.

- [X] T049 [US3] `EA/commerce/src/checkout/service.ts` + repository: for `isReviewCustomer` set `review = 'order'` on the pending order's insert; points cover the whole total regardless of the request, else `409 review_points_only` with `REVIEW_POINTS_ONLY_SENTENCE` before anything is written; judge the window without holding it (a judge-only path beside `captureDelivery`); skip `holdStock`; record promotions without holding uses (`recordPromotions(…, { holdUses: false })`); answer `paidWithPoints: true` (contracts/review-checkout.md)
- [X] T050 [US3] `EA/shared/src/payments/finalize.ts`: `finalizeReviewOrder` branch when `review = 'order'` - paid, `recordDeliveryType`, `spendHeld`, receipt dispatch, `order_paid` push, cart emptied; nothing else; `finalize.review.container.test.ts` asserts no `shop_fulfillment`, bag, slot booking, stock movement, shop notification or promotion use
- [X] T051 [US3] Upkeep step 3 in `RV/upkeep.ts`: `review = 'order'` paid more than `REVIEW_ORDER_HOURS` ago and not cancelled → `refundService.cancel` (`EA/shared/src/payments/refunds/service.ts`) with a system actor `review_upkeep` and reason `review_order`, adding the actor/reason values the refund service needs; metric `review_orders_cancelled`; container test: points returned, the customer's order reads cancelled with points returned
- [X] T052 [US3] Review orders list: `GET /fleet/v1/review-access/orders` (newest 50, `capped`, `cancelsAt`), handler + `serverless.review.yml`; fill the "Review orders" section of `ReviewAccessScreen.tsx`; tests
- [X] T053 [P] [US3] Verify both customer apps show a 409's `detail` at checkout: read the payment-intent error handling in `apps/customer-web` and `apps/customer-mobile` (no change expected); if one does not, record it in `research.md` R6 and rely on the notes (T066) - do not add a customer contract field
- [ ] T054 [US3] OPERATOR: deploy `commerce`, then `fleet-review`; walk quickstart rows 7-11

**Checkpoint**: the customer app's checkout is reviewable without a card, and nothing real moved.

## Phase 8: User Story 6 - A customer app reviewer finds orders to look at (Priority: P2)

**Goal**: three prepared orders, the saved demo address and a points balance, restored daily.

**Independent Test**: sign in as each review customer and check the three orders; spend points down; the next daily run restores them.

- [X] T055 [US6] `RV/demo-work.ts` `ensureHistory(tx, customerId, now)`: the saved demo address (recipient the customer's name, the demo postcode) if missing; three `review = 'history'` orders from demo products if missing or changed - delivered (package `delivered`, an arrival through the existing arrival writer, a few days ago), scheduled (package `collected`), cancelled (paid with points, then `refundService.cancel`); tests read them through `EA/commerce/src/orders/service.ts` and get stages `delivered`, `scheduled` and a cancellation
- [X] T056 [US6] `RV/upkeep.ts` daily step 4: points top-up through `@effy/edge-shared/points` `credit` (kind `auto_credit`, reason `review_top_up`, flow `review_upkeep`, dedupe key per customer per day) to `REVIEW_POINTS_TARGET`; `ensureHistory` for each marked review customer; also run both when review access is turned on (`setAccess`); add `review_top_up` to the points vocabulary (`EA/shared/src/points/vocabulary.ts`) and its test
- [X] T057 [US6] Reset for customer slots: `POST …/accounts/{slot}/reset` runs top-up + `ensureHistory` now; "Reset history" action in `ReviewAccessScreen.tsx`; readiness checks `savedAddress` and `pointsAtTarget` read live
- [X] T058 [US6] Extend `RV/review.container.test.ts` (T020) with history orders and review points: absent from every listed reader and the points liability
- [ ] T059 [US6] OPERATOR: deploy `fleet-review`; reset both customers; walk quickstart row 6

**Checkpoint**: every part of the customer app has something to show.

## Phase 9: User Story 7 - Ready-made words for each store's form (Priority: P2)

**Goal**: four texts, checked, and the submission checklist.

**Independent Test**: follow each text from scratch as a reviewer; the check passes.

- [X] T060 [P] [US7] `SS/review/driver-apple.md` and `SS/review/driver-google.md`: the text to paste (sign in with the address and the code from the credentials field; the demo run - shop, hub, load, deliver; no labels: type the code the app shows or mark by hand; a chilled parcel and a two-bag parcel; failing a delivery and returning the parcel; new work appears within minutes; the Effy phone and PIN exist only on Effy-registered phones and why the reviewer won't see them; the app is for Effy's employed drivers; for Apple, a line for the unlisted request), then an operator part (what goes in which field; turn review access on first)
- [X] T061 [P] [US7] `SS/review/customer-apple.md` and `SS/review/customer-google.md`: sign in with the password from the credentials field; use the saved address (an address abroad is outside Effy's area); turn on points at checkout, no card needed; orders made with this account are test orders, cancelled with points returned after about a day; register a throwaway account before testing deletion (from `SS/review-notes.md`); then an operator part
- [X] T062 [US7] `scripts/check-review-texts.mjs` + `make store-texts`: fails an Apple paste part over 4,000 bytes, any six-digit run, any address but that file's own review account, and a missing file; add it to the repo's CI checks beside the other scripts
- [X] T063 [US7] `SS/before-submitting.md`: tick nothing; add under each app the FR-040 lines (review access on with an end date past the expected review; Settings › Review access all Ready; credentials fields filled; texts pasted from `SS/review/`); mark the driver app's "A way for a reviewer to sign in" and "Sample work for that account" as `[CODE]` built by 129; point `SS/review-notes.md` and `SS/review-access.md` to the new files

**Checkpoint**: everything a submission needs is in the repo.

## Phase 10: Polish & cross-cutting

- [X] T064 [P] `FEATURE-HISTORY.md`: a 129 entry (what changed, deploy order from quickstart, the operator steps still open: prod seed, accounts, PostHog filter, approval of v4.4.0); CLAUDE.md "Features recorded" status line
- [X] T065 [P] Run the full suite: `pnpm --filter @effy/edge-api test` (incl. `review.guard`, `review-addresses.guard`, `review.container`, coverage, availability, points, activity, change-map and gateway-capacity tests), back-office tests, `node scripts/check-review-texts.mjs`, `pnpm --filter @effy/shared-types test`; fix what fails
- [X] T066 Reconcile docs with what was built: research R6/R10 findings from T041/T053 into the store texts and `quickstart.md`; `docs/api/path-assignment.md` count from `make gateway-usage`
- [ ] T067 OPERATOR: full dev walk of quickstart rows 1-15 with both stores' accounts, including two reviewers at once (Apple and Google driver signed in together); record the walk in FEATURE-HISTORY.md
- [ ] T068 OPERATOR (before the first submission): PostHog internal-users filter for the four subs; `make review-seed ENV=prod POSTCODE=…`; create and mark the four production accounts; set codes; turn on review access; paste the texts

## Dependencies

- **Phase 1 → Phase 2 → stories.** T001 (approval) gates everything. Stage A (Phase 2) ships alone and changes nothing for real users.
- **US4 → US5 → US1 → US2.** The grants need the switch and the marks; sign-in needs grants; demo work needs signed-in review drivers to be useful and the review customer of the same store to own its orders (a US5 mark).
- **US3** needs Phase 2 and US5 (the customer mark); independent of US1/US2.
- **US6** needs US5 and the upkeep (T027); independent of US1-US3.
- **US7** last: it describes the built behaviour (and T041/T053 findings).

## Parallel opportunities

- Phase 1: T002, T003, T004, T006, T007, T008 together after T001; T005 alone.
- Phase 2: T013, T014, T015, T016, T017 (different services) together after T010; T012 and T019 alongside.
- US4: T028, T029, T030 (back-office) alongside T022-T027 (backend) once the DTOs (T003) exist.
- US5: T033, T034 alongside T031-T032.
- US2: T047 alongside T042-T046.
- US3: T053 alongside T049-T052.
- US7: T060 and T061 together.
- US3 and US6 can run in parallel with US1/US2 once US5 is done.

## Implementation strategy

1. **Stage A** (Phases 1-2): approval, tables, predicates, seed. Deploy and confirm nothing visible changed.
2. **MVP** (US4 + US5 + US1): the switch, the marks and the code sign-in. Deploy and prove a reviewer can sign in.
3. **Driver app reviewable** (US2): demo work. The driver app can now be submitted.
4. **Customer app reviewable** (US3, then US6): points checkout, history and top-up.
5. **Texts** (US7), then polish and the full walk.

## Amendment A - Review phones (2026-12-10, built)

- [x] TA01 Constitution v4.5.0 (review phones), approved by the operator 2026-12-10
- [x] TA02 Migration `20261210090000_review_phones.sql`: `shared_phone.review`, `review_phone_code`, two log kinds
- [x] TA03 `@effy/edge-shared/review`: `setPhoneCode`, `phoneCodeState`, log words
- [x] TA04 `@effy/edge-shared/phones`: review branch of `registerPhone` (cap ten), `removeReviewPhones`, roster and
      `startSession` scoping, `VerifiedPhone.review`, `PhoneRow.review`
- [x] TA05 fleet-review: `POST /fleet/v1/review-access/phone-code`; review phones removed at turn-off and by the upkeep
- [x] TA06 driver: no PIN email to a review driver
- [x] TA07 Back-office: Review phones section and dialog; "Store reviewer's phone" in the phone list
- [x] TA08 `make review-ready` makes the setup code; `make review-check` proves it with a test phone and removes it
- [x] TA09 Store texts: the setup-code steps; `check-review-texts.mjs` refuses a real code
- [x] TA10 Tests: `phones.container.test.ts` "review phones" (4), back-office Review access (1), stack contract (10 routes)
- [ ] TA11 Operator: migrate, deploy driver → fleet → fleet-review → back-office; `make review-ready`; walk on a phone
