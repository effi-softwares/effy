# Effy - feature history

Per-feature build record: what each slice changed, the defects found while building it, what was
verified, and the operator steps still open. Moved verbatim out of `CLAUDE.md` (2026-10-04) so it is
read on demand rather than in every session. Newest first. Links are relative to the repo root.

**135-runs-route-engine** (2026-12-19, spec → plan → tasks → build; the warehouse model's spec C). **Built 2026-12-19; not
committed, migrated, deployed or walked.** Spec, plan, tasks, contracts: [specs/135-runs-route-engine/](specs/135-runs-route-engine/).
Drivers collect from Effy's warehouses and deliver directly. At each **run time** a route engine plans one route per
on-duty driver from the orders that are ready - an order goes on a route only when **every** package is Ready, never
split - so **no two drivers go the same way**; the plan is deterministic. Drivers are not tied to a warehouse: the first
route of the day starts from **quarters**, a later one from the driver's fresh location, else their last stop. Operator
rules: no legacy, no shims; everything an operator tunes is in back-office; duty, vans, the vehicle check, PIN, Effy
phones, proof photos, notifications, history and the review sets kept.
- **The engine** (`@effy/edge-shared/routing`, pure): postcode blocks → route count → a sweep cut at the widest gap into
  contiguous arcs → vans by payload and cold → nearest-next pickups then drops → 2-opt → boundary moves (no swaps: they
  interleave routes) → over-limit work becomes leftovers with a reason. Property tests over 200 cities (each order placed
  once, same input same plan, no two routes interleave); 500 drops in < 3 s.
- **One writer** (`routing/`): `delivery_run`, `delivery_run_waiting`, `route`, `route_stop`, `delivery_attempt`,
  `driver_location` (`routes-writer.guard.test.ts`). Steps `arrive | pickup | deliver | fail` (`steps.ts`); `release.ts`
  takes an order off a route when a warehouse reopens it, it is cancelled or its day moves; `dispatch.ts` moves a drop,
  re-plans a run, ends a route; `returns.ts` finishes a return stop when the warehouse scans the bags in. A missing bag at
  pickup takes its whole order off. A failed drop adds a **return stop** per warehouse with bags on board; the order is
  retried on its next day, and at the **attempts limit** it is **Could not deliver** - its items refunded through commerce's
  reconciler (key `cnd:<orderId>`), the customer told (`order_not_delivered`). Exceptions are derived, never stored.
- **Fleet**: `runsPlanner` every minute (claims due runs, marks missed ones, alarms `RunPlanFailed` and
  `ExceptionsOverThreshold`); routes `GET /fleet/v1/runs`, `POST …/runs/{id}/replan`, `GET /fleet/v1/routes/{id}`
  (+ `/activity`, `/end`), `POST /fleet/v1/stops/{id}/move`, `GET …/stops/{id}/proof`, `GET /fleet/v1/exceptions`. Duty end
  and a driver's status change go through `endDuty` / `forgetLocation`: a planned route goes back to waiting, a started
  one refuses with 409 `route_unfinished`.
- **Driver service**: `GET /driver/v1/route`, the four stop steps, proof presign (`proof/<stopId>/`), `POST /driver/v1/location`
  (on duty only, latest only), history and a route's history; phone hand-over and end of shift refuse while bags are on
  board. Live kinds reused: `work` (driver), `dispatch` (operations).
- **Admin**: run times on Delivery days (1-8, sorted, each after the cut-off - the admin rule; the database checks shape
  only), **Settings › Routing** (`GET/PUT /admin/v1/delivery/routing`: quarters, most drops, speed, minutes per pickup and
  drop, road factor, balance, alert threshold, location freshness), coverage refuses a postcode with no location
  (`postcode_point`).
- **Back-office**: **Dispatch** (runs, routes as rows, Waiting with why, drivers without a route; Re-plan / Plan now), **a
  route** (stops, Move drop, End route, activity, proof), **Exceptions** (Not delivered today · Retrying · Could not deliver;
  Move to next delivery day - the Change day sheet pre-set - and Cancel and refund), Settings › Routing, the order page's
  route / failed drops / could-not-deliver rows. Tours `dispatch`, `route`, `exceptions`, `routing` (v1) and
  `delivery-days` v4 (spec 107: 60 → 64).
- **Driver app**: `features/route` (Route, Pickup with "{x} of {y} bags" and Not found / Damaged, Drop with scan at the
  door and the proof flow, Not delivered with a required door photo except "something else", Return stop), Today and
  History rewritten on routes, location (`core/location`: Android location manager, iOS when-in-use; sent every 2 minutes
  on duty and with each step), the proof outbox keeps failure photos too, `route_unfinished` replaces "end shift anyway".
  Deleted: collection, manifest, delivery, the run map, openings, the hub sort, the hub desk phone, the due/late tab mark.
  Analytics `route_opened`, `pickup_completed`, `drop_delivered`, `drop_failed`, `location_permission`.
- **Customers**: stage `could_not_deliver` (website, app, email `order-not-delivered`); failed-delivery and running-late
  wording reworded. Erasure clears a failed drop's note and its door photo by the 180-day rule.
- **Documents**: driver-handbook v2 (routes, quarters, pickups, return stops, attempts, location), driver-privacy v3
  (location on shift only, latest only, deleted at shift end and when a driver leaves); `legal:gen` run.
- **One migration** `db/migrations/20261220090000_runs_routes.sql`: run times and the routing settings, the six route
  tables, `postcode_point`, `order.could_not_deliver_at`, hand-over and read steps on routes, proofs on stops, refund
  reason `could_not_deliver`, notification types, review sets on routes; the 13 round tables and `round_opens_at` dropped.
  Down restores them.
- **Defects found while building**: the migration's Down recreated `round_opens_at` before the column it reads; the
  engine named the wrong leftover reason for an order heavier than every van; a cross-column run-times CHECK refused the
  test fixtures' 23:59 cut-off (moved to admin); a refused pickup rolled back the reads it must keep (now committed, then
  refused); two could-not-deliver refunds could race (one key, the first answers); the exceptions query failed on
  untyped unused parameters; the driver app's debug design gallery had not compiled since 131 (Account's new parameter).
- **Verified (2026-12-19)**: `pnpm -r typecheck`; every package's tests (back-office 397, shared 1740); the driver and
  commerce contracts regenerate byte for byte; every guard but the pre-existing telemetry-PII hit; container suites on a
  local Postgres (fleet 10/10, driver 5/5, orders, commerce, customer, notifications, shop 16/17, shared 32/33, admin
  9/10 - the three failures pre-exist); driver app host tests, iOS compile, Android debug + release; customer app host
  tests 628/629 (`UnitPriceWordsTest`, pre-existing); back-office build. Details: `specs/135-runs-route-engine/baseline.md`.
- **Operator steps (none run)**: commit → `make purge-orders ENV=dev` (optional) → `make db-up-one ENV=dev` →
  `make seed-delivery ENV=dev` → `make plan/apply ENV=dev` (planner alarm) → `make edge-deploy-all ENV=dev` (every stack:
  the round tables had readers in many) → push back-office and customer-web → `make legal-docs ENV=dev` → driver app
  (`make dm-apk`; iPhone per the runbook) → `make gateway-usage ENV=dev` (expect shared 201, staff 211) →
  `make review-ready` / `review-check` → set the real quarters in Settings › Routing → the walk in
  `specs/135-runs-route-engine/quickstart.md` §3.

**134-warehouse-console** (2026-12-18, spec → plan → tasks → build; the warehouse model's spec B). **Built and committed
2026-12-18 (`147a613e`, `6d292d23`, `e56d505e`); migrated to dev 2026-12-18; not deployed or walked.** Spec, plan, tasks, contracts: [specs/134-warehouse-console/](specs/134-warehouse-console/).
The shop console becomes the **warehouse console**: a warehouse runs its own day - the batch fixed at the cut-off, what to
buy, one pack sheet per package, courier parcels sent by hand, bags coming back - with no back-office step. Code name
`shop` stays in code, routes, tables, roles and the Cognito pool; people read "Warehouse". Operator rules: no legacy, no
shims; a warehouse runs its orders without approval; can't supply cancels and refunds the whole order automatically
(manager or staff); stock never blocks a sale (only the manual switch does) - stock clamps at 0 and the shortfall is "to buy".
- **One package status, eight words** (`package-status.ts`): Preparing · Ready · With driver · Delivered · Returning ·
  Could not deliver · Sent by courier · Cancelled, read from `shop_fulfillment.status` alone (12 stored states:
  `pending, received, picking, ready_for_pickup, returned, with_driver, delivered, returning, could_not_deliver,
  sent_by_courier, cant_supply, withdrawn`); the cancel detail says who ("Couldn't supply", "Cancelled by the customer",
  "Cancelled by Effy", "Another part couldn't be supplied"). `collected`/`unfulfillable` mapped by the migration.
  Customers gain stage `sent_by_courier` ("Sent by courier", drawn where "On the way" is) and `courierTracking` links.
- **The day (B-05..B-07)**: `GET /shop/v1/batch` (preview until the cut-off, then fixed; Effy packages by delivery day,
  courier packages by the first cut-off after payment; added-after-cut-off / moved / cancelled shown as changes; closed or
  paused days said), `GET /shop/v1/batch/buy-list` (by product and size, frozen → chilled → ambient, "to buy" from
  `order_item.to_buy_quantity`, "Check the shelf" when the shelf count was unknown), `GET /shop/v1/pick-lists` → **pack
  sheets**, paged by `after`, never capped. shop-web pages Today's batch, Buy list (print), Pack sheets (print all).
- **Packing (B-11)**: Mark ready = everything goes in the package (no packed short: `unavailable_quantity`, short picks and
  `order_items_unavailable` deleted); "Waiting for the rest of the order" when another warehouse's part is not ready.
- **Can't supply (B-08)**: `POST /shop/v1/fulfillments/{id}/cant-supply` (fixed reasons `supplier_out | damaged |
  discontinued | other`, note required for Other) → `refundService.cancel({ cantSupply })` cancels the WHOLE order, this
  package `cant_supply`, the others `withdrawn`, card + points refunded once; 409 `already_cancelled` / `already_left`; a
  disputed payment cancels with the refund `held`. Notifications `order_not_supplied` (customer, important, email) and
  `shop_order_cancelled` (the other warehouses). Deleted: refund proposals (+ the orders dismiss route), the warehouse line
  refund (`POST /shop/v1/orders/{orderId}/refunds`, `RefundSheet`), the placement promise (`readyBy`, `atRisk`).
- **Courier (B-09)**: `GET /shop/v1/courier`, `POST /shop/v1/fulfillments/{id}/courier-sent` (optional https tracking link,
  hand-over per bag, link editable later without a second notice); the customer is told once (`order_sent_by_courier`,
  email with the links) when the last courier part is sent; website and app show "Track parcel" / "Tracking will follow by
  email" (`COURIER_TRACKING_WORDS`, Kotlin twin in `OrderStageWords.kt`).
- **Returned bags (B-12)**: `POST /shop/v1/returns/scan`, `GET /shop/v1/returns` through the one read and hand-over
  writers; a package is `returned` when every live bag is back; spec C writes `returning`.
- **Warehouses in back-office (B-02, B-15)**: route `/warehouses` (was `/shops`), nav "Warehouses"; a **Location**
  (latitude, longitude; Australia only; required to activate; 409 `location_required`, 422
  `location_required_while_active` / `location_out_of_range`); the order page shows who couldn't supply and when, and a
  courier part's sent time and link. Tours `warehouses` / `warehouse` (v1, with the Location step).
- **Words (B-01, B-14, B-16)**: `scripts/check-warehouse-words.sh` (336 hits → 0; allow-list `scripts/warehouse-words.allow`)
  over shop-web, back-office, web-kit, emails, notification words, shop/admin/orders refusals and the driver app; "Effy
  Warehouse" title and manifest; stock words "None on shelf" / "Low on shelf"; `check-shop-delivery-words.sh` also fails
  "At hub", "Out for delivery", "With carrier", "collection run", "Next collection". Documents: refunds-returns v3,
  driver-privacy v2, driver-terms v2 (`legal:gen` run). shop-web **24 tours** (five new: batch, buy-list, pack-sheets,
  courier, returns; ten rewritten, versions raised); back-office: 20 tours reworded and raised. Specs 106/107 match.
- **Today and Insights (B-04, B-18)**: Today rebuilt on the batch (cut-off, courier to send, bags coming back; no
  collection runs or courier pickups); Insights lose the run figures (`shop_run_figures` dropped) and units-short figures.
- **One migration** `db/migrations/20261219090000_warehouse_console.sql`: `shop.latitude/longitude` (filled from the
  postcode's locality, CHECK while active), state mapping, `cant_supply_*` and `courier_*` columns, new event types and
  notification types, `pick_shortfall` stock activity folded into `correction`, drops; Down reverses.
- **Defects found while building**: the orders service's "awaiting arrival" read the dropped arrival rows (now
  status-based: `STILL_ON_ITS_WAY`); delivery-note "part/unavailable" lines are unreachable now (a cancelled order is
  never `paid`) - left, noted; the package-status guard caught a lane map and an action-label map keyed by stored states;
  the rewording pass, replacing a literal exactly "Shop", renamed five identifiers and an email `{shop}` parameter (caught
  by the type-check and `email-kit compile`; the guard now ignores `{param}`); the buy list printed in walking order
  (ambient first) instead of frozen first; the warehouses rail label did not fit ("Warehouse"). Found before applying (dev
  pre-check, 2026-12-18): the two review demo warehouses (postcode 3999, no place data) would have failed
  `shop_active_location_ck` - the migration (not yet applied anywhere, so edited) and `ensureReviewShop` now fall back to
  Effy's pricing point; the review container test had hidden it with a made-up place row.
- **Verified (2026-12-18)**: `pnpm -r typecheck`; shared-types 695, edge-shared, shop 367, orders, admin 250, commerce 251,
  notifications, shop-web **553**, back-office **376**, customer-web 684, web-kit 268, emails, legal-content, design-system;
  every word/refresh/mobile/driver guard; both console builds; container suites on a local Postgres (shop incl. batch,
  packed, courier + returns; shared incl. refunds/can't supply; orders, commerce, customer incl. erasure, notifications,
  fleet, driver, inventory, storefront, ops); driver app host tests; customer app host tests 1 failing
  (`UnitPriceWordsTest`, before 133). Pre-existing failures: `specs/134-warehouse-console/baseline.md`.
- **Operator steps (none run)**: commit the rest (`db-up-one` checks for it) → `make db-up-one ENV=dev` → every edge stack
  (`make edge-deploy-all ENV=dev`; at least shop, commerce, orders, admin, notifications straight after the migration -
  they read the new states) → push customer-web, shop-web, back-office → `make legal-docs ENV=dev` →
  `make gateway-usage ENV=dev` (expect shared 192, staff 201) → customer and driver app builds → the walk in
  `specs/134-warehouse-console/quickstart.md` §3.

**133-delivery-days-checkout** (2026-12-17 → 2026-12-18, spec → plan → tasks → build; constitution **v4.8.0**, the warehouse
model's spec A). **Built; Terraform applied, dev orders purged, migrated, seeded and every edge stack deployed to dev 2026-12-18 (shared 186, staff 202, catalogue 45 of 300); web apps pushed and built (Amplify) the same day; customer app not built; not walked.** Spec, plan, tasks, contracts:
[specs/133-delivery-days-checkout/](specs/133-delivery-days-checkout/); PRD `docs/prd/2026-12-warehouse-prd.md`.
One daily cut-off and delivery DAYS replace windows and slots; courier delivery is one estimate and one fee; stock no
longer stops a sale. Operator rules: no legacy, fee plans stay, every section-2 value configurable.
- **The day (F1)**: `@effy/edge-shared/delivery` `days.ts` - one pure `judgeDay` + one reader. The next delivery day is
  today before the cut-off (default 11:00), else the first open day after; a day is closed by weekday, by date, by a
  warehouse of the order being closed or paused, or full at the daily limit. The quote carries
  `effy {nextDay, cutoffAt, choosableDays, fee}`; the customer may choose a later day within `daysAhead` at the same fee.
  The intent sends `deliveryType` (required), `deliveryDate` + `deliveryChoice` (`next` | `chosen`) or `courierAccepted`;
  refusals `delivery_day_changed`, `day_full`, `delivery_type_changed`, `courier_not_accepted`, `no_delivery_day`,
  `item_unavailable`, `delivery_fee_changed` - each answers with the fresh quote. Carry rule (customer-web `carryDay`,
  app `EffyDays.carry`): a chosen later day is kept while still choosable, otherwise the order is for the next day.
- **Decisions R1-R17** (research.md): R1 everything that read what A drops is deleted in A (planner, rounds, dispatch,
  readiness, clearances, hub check-in/station, hand-over, consignments, courier services, override/compensation, holds) -
  the driver app is left for spec C; R2 a day's load is counted from `order.delivery_date` under a per-day advisory lock
  (no booking table); R3 a payment confirmed after the cut-off keeps its day, an order paid after its day passed moves to
  the next one; R4 one day rule; R5 the fee engine keeps its one sum - no surcharge, courier priced per parcel (F3),
  distance from the **pricing point** (no hub), a courier plan's top band must cover `max_parcel_grams`; R6 courier
  availability = the existing switch + an active plan; R7 on sale = active, the shortfall becomes `order_item.to_buy_quantity`
  (114's holds deleted); R8 who delivers is `order.delivery_type` only (type history table gone); R9 staff change a day
  through `POST /orders/v1/orders/{id}/delivery-day` (+ `…/options`), one writer, one notification ("Your delivery day
  changed"); R10 one settings resource (cut-off, limit, days ahead, attempts, closed weekdays, courier switch + estimate,
  pricing point, cost model) + closed dates; R11 quote and intent keep their paths; R12 words in
  `shared-types/delivery-day.ts` (`DELIVERY_DAY_WORDS`, `arrivesLine`, `countdownLine`, `courierSentence`,
  `formatDeliveryDay`), Kotlin twin `DeliveryDayWords.kt` pinned to the fixture; R13 analytics events replaced; R14
  notifications, emails and documents rewritten (delivery policy, terms and help v2 with `[GAP]`s); R15 dev orders purged,
  one migration `20261218090000_delivery_days.sql`, seed rewritten; R16 guards rewritten; R17 deploy order below.
- **Surfaces**: customer-web and the customer app - the delivery step ("Arrives today", live countdown, "Choose another
  day", courier panel with its accept box), receipts and order pages say the day; back-office - Settings › Delivery days
  and Delivery fees (simulator, cost per drop), Coverage without groups, the order page's **Change day**, the orders list's
  Delivery day facet, the Overview rebuilt on the cut-off; the dispatch, round, courier-parcel, exceptions, hub-station
  and window screens deleted with their tours (back-office now **60 tours**, spec 107's tables regenerated). Shops and staff
  are told "Effy driver" / "Courier" only. Shop / customer wording stays "shop" (the warehouse rename is B-01).
- **Defects found while building**: `fee.guard` caught the order page adding fee parts itself (now rows only); the
  committed commerce Kotlin contract still described windows until regenerated (contract:check would have failed); the
  first wording pass said "warehouse" on shop screens (B-01's job, reverted); tests dated on a Saturday read as closed;
  the day-change refusal was named `same_day` (renamed `already_that_day` by the dead-word sweep).
- **Verified (2026-12-18)**: `pnpm -r typecheck`; every package's unit tests; the delivery-word, mobile, refresh-timer,
  tours, skeletons and list guards; container suites on a local Postgres (customer, commerce incl. the 50-intents-for-10-places
  case and the fee grid, orders, fleet, storefront, notifications, driver, inventory, ops); customer app host tests
  627/628 (`UnitPriceWordsTest` failing before 133); iOS, Android and driver app compile. Failures that predate 133 and the
  sweep's deliberate leftovers are listed in `specs/133-delivery-days-checkout/baseline.md`.
- **Operator steps (none run)**: commit; `make purge-orders ENV=dev` (DRY_RUN=1 first) → `make db-up-one ENV=dev` →
  `make seed-delivery ENV=dev` → every edge stack at once (`make edge-deploy-all ENV=dev`; the stacks that read dropped
  tables fail until deployed) → customer-web with commerce, then back-office and shop-web → a customer app build →
  `make plan ENV=dev` / `make apply ENV=dev` (alarms: `NoDeliveryDay` added; stock-holds, courier, dispatch alarms and the
  wave-planner / courier-late-sweep functions removed) → `make gateway-usage ENV=dev`; then the walk in quickstart.md §3.
  The documents' `[GAP]`s need wording before a production publish.
- **Found while applying (2026-12-18)**: `purge-orders.sh` refused - 130's `payment_dispute*` tables were not in its list
  (added). With a review set on, 129's upkeep (every minute) rebuilds the demo orders straight after a purge, so the
  migration then refused (orders exist) and once deadlocked on `order_package_delivery`: run the purge and
  `db-up-one` back to back (the migration is one transaction and rolls back cleanly).

**132-google-apple-sign-in** (2026-12-16, spec → plan → tasks → build, constitution **v4.7.0** approved the same day).
**Partly built: backend, infrastructure, website and the customer app's Google done; the app's native Apple sheet not started. Google applied and deployed to dev and working (operator, 2026-12-17); the full walk not recorded.**
Google and Apple sign-in for customers, always into the one account per verified email. Spec, plan, tasks:
[specs/132-google-apple-sign-in/](specs/132-google-apple-sign-in/).
- **Built**: Cognito module takes `apple` beside `google` (one hosted domain; `federation_providers` output); dev root
  `customer_apple` (null until the paid Apple account; key and token key in Secrets Manager), the mobile app client lists
  the pool's federated providers, customer-web build gets `NEXT_PUBLIC_SIGN_IN_GOOGLE/APPLE` and the hosted domain.
  Website: `ProviderButtons` (Google, Apple) drawn only when switched on - the "isn't available yet" button is gone.
  `POST /customer/v1/sign-in/apple` (public): verifies Apple's identity token (Node crypto, Apple's keys, audience, nonce),
  links or creates by THE linking function, keeps Apple's refresh token sealed (`customer_apple_authorization`, migration
  `20261216110000_apple_sign_in.sql`), issues 124's single-use ticket; the auth worker offers/accepts a ticket on the
  customer pool too. Erasure revokes Apple's authorization (`erasure/apple.ts`). Words and the iPhone rule
  (`offeredProviders`: Google on iPhone only with Apple) in `@effy/shared-types/sign-in-words.ts` + fixtures.
- **Customer app (Google, 2026-12-16)**: `AuthDriver.signInWithProvider` - Amplify's web UI in a Custom Tab (Android,
  `AmplifyAuthDriver.attach(activity)` from `MainActivity`, Amplify's `HostedUIRedirectActivity` claims `effy-customer://`)
  and a PRIVATE `ASWebAuthenticationSession` (iPhone, `SwiftAuthBridge.signInWithWebUI`; no browser on sign-out). The
  Amplify config gains `oauth` only when a switch is on: build keys `COGNITO_AUTH_DOMAIN` (output `customer_auth_domain`),
  `GOOGLE_SIGN_IN` / `APPLE_SIGN_IN` = `on` (a switch on without the domain fails the build). The welcome draws the buttons
  by `offeredProviders` (Kotlin twin `SignInWords.kt`, pinned to the fixtures both ways) - so **Google never shows on an
  iPhone until Apple is on**; "coming soon" is gone. A cancelled page says nothing; the trigger's refusal says
  `googleUnverified`; the first-link failure is retried once, like the website. No join steps after Google (as the
  website). ⚠ On Android, signing out of a Google session opens a Custom Tab briefly (Amplify clears the hosted cookie).
- **Effy's own sign-in address (2026-12-17)**: Google's consent screen named `effy-dev-customer.auth…amazoncognito.com` -
  until the brand is verified it shows the redirect host, and Google verifies only domains Effy owns. The module's optional
  `custom_domain` serves the hosted pages at `auth.dev.effyshopping.com` BESIDE the prefix domain (one of each per pool;
  the prefix stays for older builds - output `customer_auth_prefix_domain`); `auth_domain_fqdn` now answers the custom one.
  Dev: `customer_auth_custom_domain = true`, certificate in us-east-1, an A alias. ⚠ Cognito refuses the domain unless its
  parent (`dev.effyshopping.com`) resolves. Applied 2026-12-17; Google brand verification for `effy-dev` approved 2026-12-17 (consent screen names Effy).
  Steps in quickstart.md; production repeats them in the `effy` project with `auth.effyshopping.com`.
- **Still to do**: the iPhone's native Apple sheet (T012, the Swift bridge + entitlement once the Apple account exists),
  the account-deletion statement and privacy policy naming the Google/Apple links,
  the store privacy forms, per-source rate limiting on the Apple route.
- **Operator steps (Google, dev)**: create the Google OAuth client (redirect `https://<hosted domain>/oauth2/idpresponse`),
  put its id/secret in SSM `/effy/dev/auth/customer/google_client_{id,secret}`, `make db-up`, set
  `customer_google_enabled = true` → `make apply` → `SERVICE=customer` → set `customer_pre_sign_up_lambda_arn` → `make apply`
  again → `SERVICE=auth` → push customer-web → the app: `COGNITO_AUTH_DOMAIN=<make output customer_auth_domain>` and
  `GOOGLE_SIGN_IN=on` in `apps/customer-mobile/secrets.properties`, then build. Never Google without the linking trigger.

**131-driver-leaving-data** (2026-12-16, spec → plan → tasks → build). **Built; not migrated, deployed or walked.**
A driver who leaves no longer keeps their personal details on the platform for ever. Operator decision 2026-12-16: personal
extras erased **90 days** after leaving; the work record kept **7 years** (Fair Work), then it stops naming them. Spec,
plan, tasks: [specs/131-driver-leaving-data/](specs/131-driver-leaving-data/).
- **The rule, once**: `@effy/shared-types/driver-retention.ts` (`DRIVER_PERSONAL_DAYS`, `DRIVER_WORK_YEARS`, the words); the
  Driver Privacy Notice's `[DRIVER_RECORD_RETENTION]` gap is filled and a `## Your account and data` section added
  (effective date 2026-12-16), held to the numbers by `legal-content` `documents.test.ts`.
- **Migration** `20261216100000_driver_retention.sql`: `driver.left_on` (set by `setStatus` on offboarding, Effy's clock),
  `personal_erased_at`, `anonymised_at`, `former_number`; `driver_erasure` (resumable stages) and `driver_erasure_hold`.
- **Nightly `driverRetention`** (fleet, 17:00 UTC): at 90 days the personal columns, PIN, phone sign-ins, PIN grants,
  notifications, push tokens and badge go, the audit log's personal values are scrubbed, then the driver-pool user is
  deleted and PostHog asked to forget the sub - each outside step stamped, a failure finished the next night. At 7 years
  name → "Former driver N", work email → `former-driver-N@erased.invalid`, dates to their year. ONE writer:
  `fleet/src/retention/repository.ts` (`retention.guard.test.ts`). The PostHog client moved to `@effy/edge-shared`
  (`analytics-deletion.ts`) for customers and drivers alike. A returned driver whose details were erased is refused
  (409, "Add them again as a new driver"). Audit `REDACTED_FIELDS` now also covers notes, licence class/expiry, avatar.
- **Back-office** (driver page, "Their data"): left on, when personal details go, when the work record stops naming them;
  erased fields read "Erased". Administrators only: **Erase personal details now** (type the name) and **Keep for now** /
  release (a reason; reminded to workspace-admin@ yearly, template `staff-driver-data-hold`). Three routes on `fleet`,
  staff gateway **246 → 249 / 300**. Alarm `driver-retention` (background-functions.tf).
- **Driver app**: Account › Privacy and terms › **Your account and data**, drawing the notice's section offline
  (`YourDataScreen.kt`, `legalSection`).
- **Tests**: 5 retention container tests, the guard, legal-content, 316 driver-app host tests, back-office.
- **Operator steps**: `make db-up ENV=dev` → `make apply ENV=dev` → `make edge-deploy ENV=dev SERVICE=customer` (moved
  analytics client) → `SERVICE=fleet` → push back-office → `make legal-docs ENV=dev` → driver app build. ⚠ Dev drivers
  offboarded over 90 days ago are erased by the first night's run. A lawyer may still adjust the notice's wording.

**130-card-disputes** (2026-12-16, spec → plan → tasks → build). **Built; not migrated, deployed or walked.**
When a customer's bank disputes a card payment, Effy records it, tells staff at once and before its deadline, shows it in
back-office, and keeps refunds from paying the customer twice. Evidence is sent in Stripe's dashboard (operator decision,
"track and alert"). Spec, plan, contracts, quickstart: [specs/130-card-disputes/](specs/130-card-disputes/).
- **Recording**: the one webhook (`commerce`) now handles `charge.dispute.created|updated|closed|funds_withdrawn|
  funds_reinstated`. ONE writer `@effy/edge-shared/payments` `disputes.ts` (`disputes.guard.test.ts`): `payment_dispute`
  (upsert, an older event never moves it back), `payment_dispute_event` and `payment_dispute_movement` (append-only).
  Migration `20261216090000_payment_disputes.sql` (also `refund.status` + `held`). An event from the other Stripe mode is
  ignored (`STRIPE_LIVEMODE`, SSM `/effy/<env>/stripe/livemode`, Terraform `stripe_livemode`).
- **Telling staff**: the webhook fires the alarm at once (`DisputesOpened`, `card-dispute-opened` in commerce-alarms.tf).
  The emails are sent by the **admin** service's scheduled `disputeMail` (every 5 min; template `staff-dispute` to
  `MAIL_REPLY_TO_INTERNAL` = workspace-admin@): on opening or a warning, 3 days and 1 day before the deadline, and the
  outcome, each claimed once (`claimDueEmails`, `claimReminders`, entry `@effy/edge-shared/disputes`). ⚠ Not sent from
  commerce on purpose: adding the email package to commerce re-resolved shared AWS SDK versions and broke the auth
  service's types. Words: `disputeEmailWords`. Alarm `dispute-mail` (background-functions.tf).
- **Back-office**: Orders › Disputes (`/orders/disputes`, admin/manager, DataTable over `parseListQuery`, open first by
  deadline) and a dispute page (status, time left, Open in Stripe, the order's evidence facts from its own detail, money
  movements, the customer's record, held refunds); every order page shows an open or lost dispute (all roles). The
  dispute's every step is in the order's activity drawer (kind `dispute`). Live kind `disputes` (ops only). Tours CB, CE
  (107's spec); RX raised to version 2. Exports: `report=disputes` (each money movement on its Effy day).
- **Refunds**: one check in `recordRefundIn` - while a formal dispute is open, staff refunds, cancellations and courier
  compensation are refused (409 `payment_disputed`, `DISPUTED_REFUND_SENTENCE`); a customer's cancel says only "can't be
  cancelled"; a shop's refund is written `held` and the shop sees "submitted". Won / warning closed / prevented release held
  refunds automatically (the customer is told then); after a loss staff Send or Call off each on the dispute page
  (`POST /orders/v1/disputes/{id}/held-refunds/{refundId}`). A lost amount comes off the card ceiling. Customers never see
  a held refund; shops count it as pending. Staff gateway **243 → 246 / 300**.
- **Tests**: 40 refund/dispute container tests, the orders dispute reads, the disputes money export, webhook routing,
  guards (one writer; refund transitions now six). Pre-existing failures seen, not from this work:
  `change-map.guard` (driver-avatar-v1-put, 125) and `package-status.guard` (shop-web collection.ts, 099).
- **Operator steps**: `make db-up ENV=dev` → `make apply ENV=dev` → `make edge-deploy ENV=dev SERVICE=commerce`, then
  `orders`, `shop`, `admin` (the email sender) → push back-office → Stripe dashboard (test mode) › the dev webhook endpoint › add the five
  `charge.dispute.*` events. Walk: [quickstart](specs/130-card-disputes/quickstart.md). Production: the same five events on
  the live endpoint, and `stripe_livemode = true` in prod.tfvars.

**129-store-review-access** (2026-12-09, spec → plan → tasks → build). **Deployed to dev 2026-12-09; set up by the new tools below, not walked.**
App Store and Google Play reviewers can sign in to both apps and use every part of them in production, without touching a
real customer, shop, driver, card, report or stock figure. Spec, research ("As built"), contracts and quickstart:
[specs/129-store-review-access/](specs/129-store-review-access/). Constitution **v4.4.0** (approved by the operator 2026-12-09):
Principle IV's second bounded exception (review drivers' reusable code) and the four approved hello+ review addresses.
- **Review access** (back-office › Settings › Review access, stack **`fleet-review`** on the staff gateway, 9 routes, staff
  233 → 242/300): one switch with an end date ≤ 30 days (`public.review_access_on()`, never stored, ends by itself), the four
  review accounts (`REVIEW_ACCOUNTS`, `@effy/shared-types/review-access.ts` - only those addresses can be marked), a
  driver's code shown once, code sign-ins, review orders, an activity drawer (`bo-review-access`), tour RA, live kind
  `reviewers`. ONE writer: `@effy/edge-shared/review` (`access.ts`, `grants.ts`, `demo-work.ts`, `upkeep-state.ts`).
- **Review drivers' code**: the auth triggers read a grant mirrored into 035's DynamoDB table (`review#<pool>#<sub>`,
  written only by `grants.ts` from Postgres); review mode sends no email, limits 6 sessions an hour / 24 a day, records each
  sign-in (`review-use#…`, 90 days). While access is off a review driver is `signed_out` in the driver service.
- **Demo work** at the hidden demo shop (`shop.is_demo`): three orders (`order.review = 'demo_work'`, owned by the same
  store's review customer, never shown or told to them), one chilled, one in two bags; a collection round through the planner's
  own `commitWave`, the delivery round once every parcel is picked up; kept open at any hour by moving due times ahead
  (`round_opens_at` unchanged); replaced when finished, idle 12 h or reset. The planner, dispatch, hub, exceptions, reports and
  overview never see it (`realPackageSql`, `realDriverSql`). Demo proof photos go after 7 days (122's purge).
- **Review customers**: points-only checkout (409 `review_points_only` if short); a review order (`review = 'order'`) gets
  **no packages**, no window place, no stock hold, no promotion use; it shows "Confirmed" and is cancelled after 24 h with its
  points returned (refund service, system actor). A daily top-up to 100,000 points (`review_top_up`), a saved address at the
  demo postcode (`delivery_zone_postcode.review_only`; `coverage_for_postcode(p, p_review)` answers `none` to everyone
  else), and three prepared orders (delivered, scheduled, cancelled).
- **Kept apart by two predicates** (`review/sql.ts`): `realOrderSql` in every business reader (back-office orders, customers,
  money report, shop Insights, promotion stats, message audiences, points warnings), `realPackageSql` in every work reader.
  Guards: `review.guard.test.ts` (reader list, one writer, no update of `order.review`, no code logged),
  `review-addresses.guard.test.ts` (the four addresses only where allowed, no other `hello+`).
- **Store texts**: `docs/store-submission/review/{customer,driver}-{apple,google}.md`, `make store-texts`.
- **Amendment A - review phones (2026-12-10, constitution v4.5.0)**: "Set up as an Effy phone" was a dead end for a
  reviewer (a hidden flow). One reusable review setup code registers "Review phone N" while access is on (≤ 10); only review
  drivers sign in on one, review drivers on no other; removed when access ends (turn-off and upkeep step `phones`). Closed a
  129 leak: real phones' "Who's driving?" offered review drivers with demo work today. No PIN email to review drivers.
  Migration `20261210090000_review_phones.sql`; route `POST /fleet/v1/review-access/phone-code` (fleet-review 10 routes);
  back-office Review phones section. ⚠ `make reset-drivers` now MARKS phones removed - deleting them left a real iPhone
  stuck ("Couldn't sign you in": the server said "unrecognised", which the app never acts on; reinstall clears it).
  Proved: `phones.container.test.ts` review phones (4), fleet review + driver phone containers, back-office 515.
- **Amendment B - two review sets that never meet (2026-12-12, constitution v4.6.0)**. **Built 2026-12-12; not migrated,
  deployed or walked.** The operator wanted each store's reviewers to see nothing of the other's, and ordinary names instead of
  `hello+driver-apple@`-style addresses. Researched first: App Store 2.1 / 2.3.1 and Play's App access policy limit neither the
  number of demo accounts, their names, nor separate data per store. Now `apple` and `google` sets (`REVIEW_SETS`,
  `REVIEW_ACCOUNTS` in `review-access.ts`), each: a customer + two drivers at six Workspace-alias addresses (Olivia Hart, Liam
  Brooks, Noah Reid / Emma Lane, Jack Turner, Ava Collins), its own demo shop (Corner Larder / Laneway Pantry, `shop.review_set`,
  made by `ensureReviewShop` from `REVIEW_SETS`), its own vans (EFY-901/902, EFY-911/912, `vehicle.review_set`; `issueVehicle`
  refuses a set's van to anyone else and a real van to a review driver), its own phone setup code and phones
  (`shared_phone.review_set`; a phone lists only its set's drivers - the first version listed BOTH stores' drivers on every
  review phone), its own switch (`review_access` one row per set, `review_access_on(set)`), ONE driver code per set shared by its
  two drivers. Recipients and the customer's "Home" address are fictional people on fictional streets in "Kingsmere" at the demo
  postcode. ⚠ The first version's `review-ready` issued ANY free van - in production a real van would have gone to a reviewer;
  now each set makes its own. Migration `20261212090000_review_sets.sql` (old readers keep working: `is_demo` and
  `shared_phone.review` became GENERATED; the no-argument `review_access_on()` stays as "any set on" until a later migration
  drops it). Routes renamed, count unchanged (10): `PUT …/review-access/sets/{set}`, `POST …/sets/{set}/code`,
  `POST …/sets/{set}/phone-code`. Back-office page: one section per set + Shared; tour RA v2. Tools: `make review-seed` now
  writes only the postcode; `review-ready` / `review-check` take `SET=apple|google|both`; new `make review-retire` (unmarks and
  offboards the old hello+ accounts, read from the database; `DRY_RUN=1`). `db/seeds/061_fleet_dev.sql` deleted (it deleted
  every vehicle). Store texts per set; `check-review-texts.mjs` fails a text naming the other set. Plan:
  [specs/129-store-review-access/amendment-b-plan.md](specs/129-store-review-access/amendment-b-plan.md).
  Verified: migration up → down → up on old-shape data (local Postgres 18, goose); `phones.container.test.ts` 28 (per-set phones),
  `review.container.test.ts` 10 (two shops, no mixing, one set off), driver phone 7; unit suites shared (1 pre-existing failure:
  `driver-avatar-v1-put` change-map), fleet, driver, auth, back-office 515, shared-types (1 pre-existing: package-status guard).
  **Operator steps**: create the six Workspace aliases (receipts and account emails go to them) → `make db-up ENV=dev` →
  `SERVICE=driver` → `SERVICE=fleet` → `SERVICE=fleet-review` → back-office → `make review-retire ENV=dev DRY_RUN=1`, then without
  → `make review-ready ENV=dev UNTIL=<date>` → `make review-check ENV=dev` → `make store-texts`. Later: a migration dropping
  `review_access_on()` (no argument) once those deploys are live.
- **Operator tools (2026-12-10)**, all through the writers above and the fleet service's own (`apis/edge-api/fleet/scripts/`,
  run by `scripts/review-tools.sh`): `make review-ready ENV=… UNTIL=<date>` (makes the four accounts - a customer's record
  through the app's own password sign-in and `/me` - marks them, sets a driver code only when none is set (`NEW_CODES=1`
  replaces), turns access on until UNTIL, gives each review driver a free van, runs one upkeep pass, prints new secrets once);
  `make review-check ENV=…` (signs in as each reviewer - asks for the secrets - and checks access ≥ 7 days, points, an
  address Effy delivers to, open driver work); `make seed-fleet` (dev vans, `db/seeds/fleet_dev.json`); `make reset-drivers`
  (dev: every driver, vehicle, phone and driver login). A local tool reads its secrets from `EFFY_LOCAL_SECRETS`
  (`getSecretString`, `EFFY_LOCAL_TOOL=1`). The upkeep reports `review_access_days_left`; alarm `review-access-ending` < 7
  days (`make apply`). Proved on a local database with Cognito and DynamoDB faked: all four Ready, two demo sets, a re-run
  keeps the codes.
- **Defects found while building**: the end-date query refused every date (one parameter typed two ways) - found by the container
  test; a window needs a slot, so demo deliveries carry the day only; a manual wave needs a person, so demo rounds are
  `schedule` waves; the planner would have released demo rounds of a review driver off shift (`UNWORKABLE_ROUNDS`).
- **Verified**: `fleet/src/review/review.container.test.ts` (7, local Postgres); unit suites of every backend package, back-office
  514, shared-types; existing container suites of fleet, orders, shared, commerce, customer (failures seen are pre-existing -
  research "As built").
- **Operator steps (deploy order, quickstart.md)**: `make db-up ENV=dev` → `make apply ENV=dev` (alarms) → `SERVICE=auth` →
  `driver` → `fleet` → `commerce`, `customer`, `orders`, `shop`, `admin`, `admin-messages`, `notifications`, `storefront` →
  `fleet-review` → back-office → `make review-seed ENV=dev POSTCODE=<four digits>` → create the two review drivers and register
  the two review customers → mark, set codes, turn on → walk quickstart rows 1-15. Production: the same, then the PostHog
  internal-users filter and the store forms.

**128-in-app-documents** (2026-12-08, spec → plan → tasks → build). **COMPLETE IN DEV (2026-12-09): applied, published, deployed and walked, amendment A included.** Production publish waits for the gaps.
Both apps draw their audience's documents inside the app, offline, and new wording reaches phones with no app release.
Spec, contracts and walks: [specs/128-in-app-documents/](specs/128-in-app-documents/).
- **Amendment A (2026-12-09) - help, common questions, open-source licences** (spec FR-024–FR-028, tasks T046–T054):
  - **Customer help is ONE document**, `help` (customer, category `guide`: never in a policy list, never under /legal).
    The website's `/help` and the app's Help screen both draw it (`## Topic` / `### Question` / answer, split by
    `questionGroups` (TS) / `legalQuestionGroups` (mobile-kit), both pinned by the `questions` cases in
    markdown.fixtures.json). `apps/customer-web/app/help/answers.ts` and the app's `FAQS` are **deleted**; the app's old
    answers (which promised "a few business days" and differed from the website's) are gone - the website's wording won,
    plus the app's delivery-windows answer. The deletion answer is held word for word to `DELETION_HELP_ANSWER`.
  - **Links to the shopper's own pages open in the app**: `LegalLinkTarget.AppPage` (mobile-kit, opt-in `isAppPage`);
    customer map `customerAppPage` / `openCustomerAppPage` (guest → sign in first). The driver app opts out.
  - **Driver "Common questions" are the handbook's last section** (`driver-handbook` v1, still unpublished in prod);
    Help reads them from the documents the phone holds (`handbookQuestions`); `HELP_QUESTIONS` is deleted.
  - **Open-source licences per app**, `open-source-licences` (customer, info - listed under About) and
    `driver-open-source-licences` (driver, Account › Privacy and terms). Generated by **`make licences`**
    (`packages/legal-content/scripts/licences.mjs`: the Android release runtime classpath, each licence read from the
    component's published POM; Swift packages from `Package.resolved`; every licence through
    `src/licences/licences.json`, an unknown one refuses; licence texts in `src/licences/texts/` from the SPDX list).
    ⚠ `legal:check` fails when an app's `gradle/libs.versions.toml` or `Package.resolved` changed since the last run
    (`src/licences/inputs.lock.json`) - and so does `make legal-docs` and dev's publish workflow. After a dependency
    change: `make licences`, commit. The date moves only when the list changes.
  - Verified: legal-content 25 tests + legal:check; ops 18; both apps' legal host tests (mobile-kit questions + links);
    customer-web 771 tests + cw-gates; driver/mobile guards; legal-docs-check (16 documents).
- **One source**: `packages/legal-content` Markdown. `legal:gen` now writes each app's built-in set
  (`composeResources/files/legal-documents.json`, revision 0) and `LegalMarkdownFixture.kt`; the customer app's generated
  `LegalContent.kt` and its own `LegalMarkdown.kt` are **deleted**. `scripts/build.d.mts` types build.mjs for TypeScript.
- **mobile-kit `common/legal/`**: the set's decoder, `chooseDocuments` (a set replaces the held one only with a higher revision;
  the built-in copy wins per document only with a higher version or later date), `LegalDocumentsRepository` (built-in first,
  held set for offline, ETag, one completed check per 5 minutes, plain client - never a token), `legalLinkTarget`, the Markdown
  parser (pinned to `markdown.fixtures.json`) and `LegalDocumentBody` / `LegalLinksText`. Each app passes its look.
- **Driver app**: `DriverDocumentRoute` / `DriverDocumentScreen`; Account, Help and sign-in (a page over the sign-in flow) open
  `driver-privacy`, `driver-terms`, `driver-handbook` in the app - no "Opens in your browser". `AppConfig` lost the three URLs.
- **Customer app**: Legal & policies and every document page read `container.legalDocuments` (skeletons while the phone's copy
  is read; a document published after the build is listed). Sign-up, checkout and the product page use `CustomerLegalLinksText`.
- **Both apps** check at launch, on coming back (`ON_START`) and on opening a page; a rejected file is `legal_documents_rejected`
  plus a Crashlytics non-fatal. New required build value `LEGAL_DOCUMENTS_URL` (checked against the audience).
- **Publishing**: `make legal-docs-check` / `make legal-docs ENV=<env>` (`apis/edge-api/ops/src/legal-documents.ts`). Ten
  refusals, every problem listed; revision = max(published + 1, the clock in seconds); conditional S3 writes ("another publish
  ran - run again"); one invalidation. ⚠ Production today refuses every document: the company details and three handbook rules
  are still gaps.
- **Infra (dev)**: `/legal-documents/*` CDN behaviour and bucket statement; ⚠ SSM `/effy/<env>/app_updates/distribution_id`
  **renamed** `/effy/<env>/media/distribution_id` (both publishers read the new name - **apply before the next
  `make app-updates`**); `/effy/<env>/web/deploy_branch`; outputs `legal_documents_url_<app>`, `aws_region`,
  `legal_publish_role_dev`; `github-oidc.tf` (the account's GitHub provider + a role that may write `legal-documents/*` only);
  `amplify_repository_url` now validated. Workflow `.github/workflows/legal-documents.yml` (repo variables
  `LEGAL_PUBLISH_ROLE_DEV`, `AWS_REGION_DEV` - the fifth region pin outside Terraform).
- **Guards**: `driver-guard.sh` and `mobile-guard.sh` also scan `packages/mobile-kit/common/legal` (no divider, no outlineVariant
  border, no colour literal) - each proved on a scratch copy.
- **Verified**: legal-content 20 tests, ops 40 (18 new), both apps' host tests (legal: 9 repository, 5 set, 5 links, 1 parser
  fixture; driver documents 2, customer catalogue 5), both guards, `terraform validate`. ⚠ The customer app's
  `UnitPriceWordsTest` fails (expects 17 fixtures, finds 22) - not 128's; it predates this work.
- **Deploy order**: `make apply ENV=dev` → set the two repository variables → `make legal-docs ENV=dev` → build both apps with
  `LEGAL_DOCUMENTS_URL`. The website needs nothing; an app built earlier shows its built-in copy and keeps checking.
- **Not walked**: quickstart walks 1–11 (offline open, a published change reaching a phone, the refusals by hand).

**Emails on email-kit, redesigned** (2026-12-04, design → build, no spec). **DEPLOYED TO DEV; sign-in code autofill confirmed on a phone. Not yet checked in every mail app.**
`packages/email-kit` (our own MJML + Handlebars kit) is **deleted**; every email is now [`packages/emails`](packages/emails/README.md)
(`@effy/emails`), built with [email-kit](https://email-kit.dev) 1.1.0.
- ⚠ **Restyled 2026-12-09 ("A · colour top", operator's pick; NOT DEPLOYED):** the panel's headline is two-tone (`fact` + a quieter
  `more`), up to four product photos sit ON the panel (the receipt now sends `photos`; its rows have none), the button label takes the
  panel's colour, the receipt is an uppercase label over an ink rule with hairline rows, and the foot is a grey band. Times in a
  headline keep "4 pm" together (`keepTimes`, notifications). Deploy `notifications` (it sends the new `photos` field) with the rest.
- **Design "all in the colour"** (operator's pick): every email opens on one coloured panel - wordmark, eyebrow, ONE big fact, the
  order's steps, a white button. Blue = in progress, green = done, rose = a problem, black = security and the account.
- **32 templates**: the 29 before, `message` split into `message` + `message-offer` (marketing), and two welcomes - `driver-welcome`
  (fleet `createDriver`) and `shop-welcome` (admin `createShop` / `addShopUser`, reads `SHOP_WEB_URL` = SSM `/effy/<env>/web/shop_url`).
- **Changed on purpose**: data uses optional fields, not `has*` booleans; the password email takes `change: "added" | "changed"`;
  points pass a formatted `value`; no "Re:" in the feedback reply subject; `MAIL_POSTAL_ADDRESS` is gone - the postal address is a
  **PLACEHOLDER** in `email-kit.config.ts` ("Effy shopping, ABC street, VIC").
- ⚠ **EVERY ONE-TIME CODE STARTS THE SUBJECT** ("482917 is your Effy sign-in code"). Taken out at first (email-kit's
  `subject.no-secret`), phone keyboards stopped offering the code - they read it from the new-mail notification. ⚠ For the five
  Cognito-sent codes AWS documents the `{####}` swap for the body only: check one on dev; if the subject shows `{####}`, those five
  go back to a subject without the code.
- **Product photos**: the media worker also writes `email-thumb.jpg` / `email-wide.jpg` per picture and sets
  `media_rendition.email_copy` (migration `20261207090000`); emails name them only through `emailPictureAddress`. Older pictures:
  `renderEmailCopies`, by hand, until `done: true`. The worker may now list its original prefixes (a deleted picture otherwise
  answered AccessDenied and stopped the backfill).
- ⚠ email-kit 1.1.0 cannot read a sender value inside an `If` over an object (fails at send time) - see the package README.
- **Deploy order**: `make apply` → `make db-up` → `media` + `renderEmailCopies` → `admin`, `admin-messages`, `admin-team`, `fleet`,
  `auth`, `notifications`, `customer`.

**Customer app sign-in & sign-up redesign** (2026-12-04, design → build, no spec; app only). **BUILT; NOT SEEN ON A PHONE.**
One way in, designed with the operator as an interactive prototype first. No server, contract or migration change.
- **Removed**: the first-launch introduction (`features/onboarding`, `PreferenceKeys.ONBOARDING_SEEN`, `DisplaySize.Hero`), the
  separate Sign in / Join / "Set a password" / name screens and their routes (`SignUp`, `SignUpPassword`, `ProfileName`,
  `OtpPurpose.RECOVERY`), password sign-up end to end (`signUpWithPassword` in `AuthDriver`, both drivers and the Swift bridge,
  `RegisterWithPassword`, and the `seedPassword` / `/me?route=password` plumbing it fed), `RegisterPasswordless` /
  `SignInWithEmailOtp` use cases, and the Google on/off switch (`AppConfig.googleSignInEnabled`, `GoogleSignInGateTest`).
- **Welcome** (`SignIn`, under the status bar): blue ground, the full-cart picture (`welcome_cart.webp`, made in
  `~/Projects/category-icon-kit/auth/` - Effy sells more than food; rolls in, settles, sways) on a soft disc with twinkling dots, "Your shop, one tap away.", then on a white
  panel with a straight top edge: Continue with Google (outlined), Apple (ink), email (blue). Google and
  Apple say "coming soon" when tapped (operator's choice; neither is built - Apple also needs the pool's federation).
- ⚠ **ONE EMAIL STEP FOR EVERYONE, IN THE APP** (`ContinueWithEmail`): it starts an account; `UsernameExistsException` (new
  `AuthError.AccountExists`) sends a sign-in code instead; an account never confirmed (`AuthError.NotConfirmed`, or Amplify's
  confirm-sign-up step on iOS too) gets a fresh sign-up code. Both errors steer only - never shown. Typo catch ("gmial.com") and
  domain chips (`EmailHints.kt`).
- **Code**: auto-checked when the sixth digit is in (only a changed code is sent again - the old no-auto-submit rule is reversed on
  operator direction), Open Mail (`rememberOpenMailApp`; Android `<queries>` APP_EMAIL, iOS `LSApplicationQueriesSchemes`
  `message`), countdown, "Wrong email? Change it", tries left in the refusal.
- **Password** (returning only) → Forgot password → code → **new password typed twice** with a 12-segment length bar, then signed in.
- **New account, three steps** (`JoinName` → `JoinAvatar` → `JoinAddress` → `JoinDone`, `JoinScreens.kt`, returnTo rides through):
  name (no Back); Account's avatar crowd (`ChooseAvatarScreen` gained title/subtitle/top); address + driver's phone with the address
  book's rules (`validate` / `toDraft`, recipient = the name); "You're in" with the avatar, a tick and who delivers there. Avatar and
  address have Skip. Rules kept: no focus glow, subtle shadows only, squircle controls, the type ladder, the 4 dp grid.
- **After the first walk (iPhone)**: ⚠ the code suggestion arrived as its last digit - iOS types it one call at a time, faster
  than Compose redraws, and mobile-kit's `OtpInput.ios.kt` read a stale `textField.text`; the delegate now writes the field
  itself (both apps). Both apps put the keyboard away on a tap beside the fields or a finger drag, everywhere
  (mobile-kit `dismissKeyboardOnTapOrDrag` on each app's root; it also resigns the native code field, and ignores the
  page's own scroll that shows a covered field). The driver app's code is checked on its sixth digit too, its Sign in button
  replaced by "Checking your code…" with a spinner (no tint: the driver app has no boxed messages). "Checking your code" is a blue row with a spinner.
  Name step: the shopping bag waves and says "Hi, {name}!" as it is typed. Avatar step: "Choose your avatar" / "Drag to see them
  all.". You're in: centred, larger avatar and tick, a burst of confetti, the address row and "Turn on notifications" (the phone's
  question on tap; settings if already refused). No dashes in shown sentences.
- ⚠ **New accounts can no longer be created with a password in the app** (constitution v1.7.0 lists email+password as a customer
  route): a password is added later (Account › Security) or by Forgot password. customer-web unchanged.
- **Verified**: Android + iOS simulator Kotlin compile, iPhone app build (Swift), host tests (new `ContinueWithEmailTest`,
  `EmailHintsTest`; route count 37 → 39), `mobile-guard.sh` clean. `UnitPriceWordsTest` fails on its fixture count (22 vs 17) -
  already failing, untouched here. **Open**: walk it on both phones; Google/Apple federation; consider the same flow on customer-web.

**127-category-pictures** (2026-12-03, spec → plan → tasks → implement; `specs/127-category-pictures/`). **BUILT; NOT DEPLOYED OR WALKED.**
Categories get realistic 3D cut-out pictures (generated outside the platform) drawn whole in the app's and website's aisle wells.
No migration, no new route, no contract change (101's `category.image_key`, 086's copies and `imageWidths` already existed).
- **Server** (`catalog`): `checkCategoryPicture` (`taxonomy/images.ts`) reads the stored file when staff save `imageKey` and keeps it
  only if it is a PNG/WebP with transparency, ≥ 512 px; otherwise it deletes the file and refuses
  (`picture_not_clear` / `picture_too_small` / `picture_unreadable` / `not_uploaded` - a missing key answers 403 without list access).
  The presign refuses JPEG. IAM: delete + list-versions on `categories/*` only (contract test).
- **Back-office**: Categories & attributes › **Upload pictures** (admin/manager) - a dialog over `StaticTable` (≤ 200 files): each file
  matched to the ACTIVE category whose key is its name (`Fresh Fruit.png` → `fresh-fruit`), checked in the browser (type,
  ≥ 512 px, four clear corners - catches a painted checkerboard) and redrawn at 512 px as WebP (`preparePicture`; a 1 MB PNG
  becomes ~20–80 KB; the largest copy a client draws is 320 px; a browser without a WebP encoder sends PNG), shown on a light and a dark ground, uploaded three at a time through
  the existing presign → PUT → PATCH. The General tab's single upload runs the same check and previews the whole picture.
- **Website**: `MediaFrame fit="contain"` (object-contain, 9% inset); `CategoryStrip` uses it. The aisle menu keeps 16 px line icons.
- **App**: `CategoryPicture` (core/presentation) - `ContentScale.Fit`, the copy for its size via `pictureUrl` (`core/image/Renditions.kt`,
  the Kotlin twin of `renditionUrl`, held to `media.fixtures.json`'s cases), the well drawn first, 150 ms fade, the icon on error, no
  shimmer. ⚠ The well is a **squircle** (operator 2026-12-04, after trying a 16 pt soft square): `CategoryWellShape`, four cubics
  with control points 12% in from each corner, and customer-web's `.sf-squircle` mask - the SAME path; its corner sits ~11% in, so
  a picture inset ≥ 12% is never clipped. Home 84 dp tile / 60 dp picture, browse tile inset 16 dp, website 84/104 px, 12% inset;
  skeletons the same shape. `PrefetchPictures` fetches a browse level's copies when it is shown. `Category` /
  `CategoryShortcut` gained `imageWidths`.
- **Pictures**: `~/Projects/category-icon-kit` (outside the repo): `prepare.py <set>` trims to the object, centres it at 88% of a
  1024 px square, refuses a picture without real transparency, writes `out/<key>.png` and `review.png`. Pilot: 16 departments
  ready in `pilot/out`; `hardware-and-tools` (painted black ground) must be regenerated.
- **Verified**: catalog 35 unit tests, back-office 512, customer-web 240, app host tests (Renditions, HomeBlocks, CategoryBrowse),
  design-system guards, mobile guard.
- **Operator**: `make edge-deploy SERVICE=catalog ENV=dev` → back-office → customer-web → app build; upload `pilot/out`; walk Home and the
  aisle browser in light and dark. Not built (deliberately): "a row shows pictures only when all have one" - off during the pilot.

**126-home-hero** (2026-12-02, spec → plan → tasks → implement; `specs/126-home-hero/`). **BUILT; NOT MIGRATED, DEPLOYED OR WALKED.**
The top of the customer Home stops showing the `home-hero` promotion group and shows **Home hero slides** - staff content drawn always
in the approved "editorial poster". Constitution **v4.3.0** extends the content-only colour exception (095's skins) to slides.
- **Data**: migration `20261206090000_home_hero.sql` - `public.home_hero_slide` (named checks: word limits, link shape, button ↔ link,
  picture all-or-none, `#RRGGBB`, schedule order, deferrable unique `position`), FKs `ON DELETE SET NULL`, and
  `public.home_hero_slide_state()` (hidden → leads_nowhere → ended → scheduled → showing) read by both back-office and the storefront.
- **Shared**: `@effy/shared-types/home-hero.ts` (limits, DTOs, `heroInk` white vs zinc-950 at AA 4.5, `heroInkRatio`, `heroGlyph`
  from the app's old `offerIcon` rules); `StorefrontHomeDTO.hero` (Kotlin regenerated); activity log `bo-home-hero`;
  `@effy/edge-shared` `heroPicture` (one picture address rule) and `hasImageAlpha` (PNG colour type / tRNS, WebP alpha flags).
- **Backend**: admin `src/home-hero/` (repository, service, picture, activity) + 9 handlers on the staff gateway in stack
  `admin-promotions` (233/300) with S3 delete grants for `promotions/home-hero-*` and their renditions; `presignUpload` takes SVG only
  with `allowVector`; the media worker renders a Home hero SVG at each standard width with sharp `density` (transparent WebP);
  storefront `home` adds `hero` (showing slides, resolved targets; a drawing only as its largest copy).
- **Back-office**: `features/home-hero/` - list (drag with `@dnd-kit`, keyboard sensor, Move up/down, state words, hide/show, activity
  drawer) and editor (counters, destination incl. search words and a promotion, colour swatches + hex + picker with the ratio, picture
  upload, Always / From–to, live phone preview in Light/Dark via `@effy/web-kit/home-hero`); nav "Home hero"; tours HH/HE (107's
  inventory now 66); live kind `promotions` → Home hero keys; the `home-hero` group shows a note pointing here (FR-023).
- **Website**: `HomeHero` replaces `PromoHero` (deleted with its test): posters through `PromoCarousel` (now 5 s, swipe, touch hold,
  optional dots, `onShow`), side cards kept (`home-side`), plain blue band with the search when no slide shows; hrefs worked out on the
  server; `home_hero_viewed` / `home_hero_opened`.
- **App**: `HomeContent.heroSlides`, `HomeHeroSlide`/`HeroTarget`; the poster is fed by slides (ink and glyph from the DTO; the
  colour-guessing `posterLook`/`isLightGround` deleted); `BannerPlacement` and `HomeBlock.Offers` removed - promotions are only between
  sections; `home-hero` group no longer requested; taps through `onHeroTarget` (search words → Results); `ProductImage` takes a
  `contentScale` (a slide's picture is fitted); analytics events `HomeHeroViewed`/`Opened`.
- **Defects found while building**: (1) the migration's link and picture checks let a search query with no destination and a picture key
  with no kind or size through - a `CHECK` that evaluates to NULL passes; rewritten with `coalesce`/`IS NOT NULL`, caught by the container
  test. (2) A stale save re-read the slide and remounted the form, dropping the explanation; the message now lives above the form.
  (3) The website carousel's client code imported a server-only module through the href helper; hrefs now come from the server.
  (4) The poster and the carousel both said "slide" to assistive tech; the poster no longer does.
- **Verified**: admin 23 unit + 8 container tests (local Postgres); storefront, media (SVG copies), shared-types, web-kit, back-office
  (507), customer-web (771) suites; tours, list-screen, skeleton, activity, live and promotions guards; gateway capacity 233/300; app host
  tests (600; the one failure is the known `UnitPriceWordsTest`), Android and iOS compile, mobile guard, no-refresh-timers guard.
  Pre-existing failures untouched: 125's `driver-avatar-v1-put` announce guard, 099's shop-web status-words guard.
- **Poster follow-up (2026-12-02, after the first build on a phone)**: the poster is 60% of the screen (460-600dp), the picture
  250dp with its middle level with the headline's and 62dp off the right edge (always under the words), the headline 40sp in a
  206dp column, measured into balanced lines (largest of 40/36/32/28 that fits three lines; iOS does not balance by itself), 44dp
  between the button and the search. The picture draws nothing until it has loaded - the old shimmer was the "white square" - then
  fades in moving 14dp (280ms; at once from memory or under reduced motion). The website and back-office's phone preview follow.
- **Back to the 250dp picture (2026-12-02, operator)**: design 3 ("bigger than the words") was tried and reverted. Kept from it:
  ⚠ a word is never split - the headline takes the largest of 40/36/32/28 at which its LONGEST word (punctuation included) fits the
  206dp column, and balancing never narrows below that word (the first build cut "Colle/ction" and dropped the comma of "Cheese,"
  onto the next line); the website sizes its headline from the band's own width (container units), capped by the longest word.
  New: the words are centred between the header and the search (no extra space on top); the position dots are drawn in each
  slide's button row, on the right (website: back at the bottom left).
  The app's poster goes round: after the last slide comes the first, onward - the website already did. ⚠ Not a pager: `PosterTurn.kt`
  is a true circle - one position (in slides, brought back into range after each turn), the slide is `posterSlide` (position mod
  count), only the showing and incoming slides are composed, a drag moves them by their drawing layer only, a swipe rests per
  `posterRestAfterDrag` (nearest, or one on with a flick, never two).
  Back-office's phone preview matches the app: the headline is measured like the app's (same sizes and balancing) in Geist BOLD -
  ⚠ the app bundles no ExtraBold, so its "ExtraBold" headline is drawn in Bold; the picture sets `max-width: none` (the consoles'
  `img { max-width: 100% }` capped it at the 206px column); eyebrow 14px like the app. Pull to refresh: the colour behind the
  poster is the poster's height (a long pull showed white past the old 160dp).
- **Operator steps** (quickstart.md): `make db-up ENV=dev` → `SERVICE=admin-promotions` → `SERVICE=media` → `SERVICE=storefront` →
  back-office and customer-web → the app. ⚠ The app needs the storefront first (`hero` is required in its contract). Then walk checks
  1-13.

**Customer Account pages, round 1** (2026-12-01, operator: "improve all of them in the same style"; no spec folder). **BUILT; NOT ON A
PHONE YET.** The pages under Account in the Account screen's (the driver app's) style - one way to lay a page out, in
`core/presentation/EffyPage.kt`: `EffyPage` (bar, scrolling body, the one action pinned), `EffyPageContent` (the body alone, for
pages with loading/error states), `EffyPageHero` (what a page is about, large and centred), `EffyNote` (a note as a quiet line - never
a tinted box). Nothing boxed: no `EffyCard` / `EffyNotice` / `Surface` panels; groups captioned. Round 1: Your details (was
"Personal info"), Security (password date in words), Privacy & data, Delete account (cards gone, words unchanged), the three
password pages (kit's pinned bar, button spinner; no Material `Scaffold`), Notification settings (phone-off as a hero), Effy points
(balance as the hero), Payment methods, Address book (no `Scaffold`; "Default" as a word, not a filled chip), Help, Give feedback
(Send pinned; a dead `if (…) null else null` removed), Legal & policies (titles now match the Account rows). App-only: a customer app
build. **Round 2 BUILT (2026-12-01):** Orders - no Ongoing/Completed toggle: one list, "In progress" then "Past orders", each
order an unboxed row (arrival or delivery first, beside its stage; number · placed · who delivers; pictures; items · total and Buy again;
the row opens it). Order details (also the checkout confirmation) - the order number as the hero (confirmation keeps its tick and Thank
you); the five cards are captioned sections (Delivery, Items, Payment, Delivering to, Delivery instructions, Billing, Documents, Refunds);
"Need help with this order?" is one group of rows (Report a problem, Cancel this order); every word kept. Saved - titled "Saved"; "+ New
list" is the lists bar's last chip; the bulk add is the kit's pinned bar. Notifications - captions for Important and each day, hairlines
between rows, Important unboxed in its own section. App-only.
**Round 3 BUILT (2026-12-01): Cart, Search, Checkout, Payment.** Cart - every line opens its product on the size in the cart
(`onLineClick`; the stepper and Remove keep their own taps); captions; notes not tinted boxes. Search - the start page's aisles are one
captioned list of rows ("On sale" first in green) instead of framed tiles and a tinted panel; the results grid is unchanged. Checkout - the
numbered cards are unboxed steps (number in a quiet circle, title, purpose); points and billing are captioned groups; the order summary a
captioned section; only choices (windows, days, addresses in the picker) keep an edge. Payment - the total is the page's hero; the
provider's element under "How you'll pay"; the mandate a note. "Confirming your payment" is a hero. Every word kept. App-only.
**Checkout and Cart in the Account style, for real (2026-12-02, operator: "same style as the account page").** Checkout is one short
page of ROWS, each saying what is chosen and opening a SHEET to change it: Delivery (the address; "Add phone number" when needed; when it
arrives - `chosenDeliveryWords` says the one choice in `effyWindowsView`'s own words, "Choose a delivery time" in blue until there is one,
a courier as a plain row with its estimate; Delivery instructions), Payment (points switch, billing switch, billing address row), then
the order summary and the pinned Pay now. The window/day tiles, the instructions form and the address lists live in sheets. Every word
and rule kept; `CheckoutRowWordsTest` pins the row words (a choice no longer offered is never said). Cart: the promo code is a row that
opens a sheet (apply / remove), above the order summary. `EffyNavRow` gained `labelColor` for a call to act. App-only.
- **The order confirmation showed the tab bar (operator, 2026-12-02).** Payment `resetTo`s the tab's stack to the confirmation, and the bar
  was shown at the bottom of ANY stack. Now only on a tab's own page (`showBottomBar` = the stack is just the tab's root;
  `isTabPage` for the bar's room); Back from the confirmation is `leaveToHome`, which also puts the Cart tab back on its own page
  (before, the confirmation stayed in the tab). `TabNavigationTest` pins both.

**One floating tab bar for both apps (2026-12-01, operator).** `packages/mobile-kit/common/shell/FloatingTabBar.kt` is the driver
app's bar written once (track, capsule, hop, bottom offset, shadow); `DriverTabBar` and `EffyTabBar` are thin wrappers (tabs, glyphs,
the driver's due/late dot, the customer's cart count). The shadow was raised a touch for both - radius 6 → 10, offset 1 → 2, alpha
0.03 → 0.06 (`FloatingTabBarShadow`). The customer bar now FLOATS like the driver's: `ResponsiveNavigation` draws a phone-width page
full height with the bar over it (slides away on pushed pages; the rail on wide windows is unchanged; its unused built-in bar removed);
tab pages leave `LocalBarRoom` at the end of their scroll - handed out by `rememberBottomInsetDecorator`, applied by `EffyPageContent`,
`EffyPinnedBar` (its ground runs on under the bar) and `EffyEmptyState`, and by Home, Search and Account's own lists. The bar steps
aside while the keyboard is up. Both apps need a build.

**Customer Account redesign + avatars** (2026-12-01, operator direction, no spec folder; follows 125). **BUILT; NOT MIGRATED, DEPLOYED OR
WALKED.** The customer app's Account takes the driver app's layout, and customers get the drivers' avatars.
- **Deploy.** `make db-up` (`20261205090000_customer_avatar.sql`) → `SERVICE=customer` → a customer app build. ⚠ `customer` reads the new column
  in every customer query (`CUSTOMER_COLUMNS`): migrate first, or every signed-in call fails.
- **What it does.** `PUT /customer/v1/avatar` (shared gateway 201/300) keeps an offered id (`isOfferedAvatar`, the one 125 list) in
  `customer.avatar`; refused for a barred or closing customer before anything is written; `CustomerDTO.avatar` (null until chosen). Erasure
  clears it. No gate: a customer is never asked; Account → tap the avatar opens the same crowd as the driver app.
- **ONE LIST FOR BOTH APPS - 90 avatars** (operator: a new avatar goes into the list for every app). The 72 people and animals, plus 18
  things made in the avatar kit (`things.py`): `t01`-`t17` (milk carton, apple, avocado, ice-cream cone, tomato, orange, strawberry,
  coffee, cupcake, lemon, toast, honey jar, tin can, mushroom, pear, pineapple, cheese) and `u01`, the paper shopping bag. 90 = 9 x 10
  fills the crowd's grid with no repeats; add 18 at a time. Order = the kit's `avatars.json` `order`. Defaults, both on the list: drivers
  the parcel box (`a14`), customers the bag (`u01`). Pictures in both apps (256 + 800 px, ~3.6 MB each), held by `driver-avatars.test.ts`.
  ⚠ The driver app's 18 new pictures need a driver app build too; no driver service change.
- **Review (2026-12-01, operator: "no hacks").** (1) Everything both apps did twice is written once in `packages/mobile-kit/common/avatar/`:
  the list, the crowd, its canvas, the large-picture cache, saving a choice; each app keeps its default, portrait and page. (2) The list is
  `@effy/shared-types/avatars.ts` (`AVATARS`, `DRIVER_DEFAULT_AVATAR`, `CUSTOMER_DEFAULT_AVATAR`), was `driver-avatars.ts`. (3) The driver
  app had the customer's defect in a quieter form: its chooser's state was cleared only after a save, so after Back with a save still
  running the page would close itself when next opened, and an old error stayed. `rememberAvatarChoice` resets on leaving, in both apps.
  Any failure is now "didn't save", never a crash. (4) The customer route writes in ONE guarded UPDATE (active, not closing/erased) and reads
  only to say why nothing was written; database tests for it, and erasure is checked to clear it (65 customer container tests, local
  Postgres). (5) Sign-out wording made exact; dead code and 49 unused imports removed; one stack-root check for the back arrow and the inset.
- **Account:** avatar, name, email, a points pill; Orders · Saved · Notifications as circles; Shopping / Your account / Help lists unboxed;
  Appearance inline (Auto / Light / Dark); Sign out (with a confirmation) moved here from Security, which keeps "Sign out on all devices".
  No large title or bell on this page.
- **Not done:** customer-web shows no avatar yet (it receives `avatar`) - the parity gap to close next.
- **Verified:** customer service tests, shared-types tests, gateway capacity, customer-web typecheck, customer app host tests, Android and iOS
  Kotlin compile, mobile guard. **Not verified:** on a phone, a real save, container tests. Known before this: `UnitPriceWordsTest`, `package-status.guard`.

**125 - Driver Avatars** (built directly from the operator's design choices, no spec folder). **BUILT 2026-12-01; NOT MIGRATED,
DEPLOYED OR WALKED.** A driver chooses one of 72 3D avatars; it replaces the initials circle in all six places.
- **Deploy.** `make db-up` (`20261204090000_driver_avatar.sql`) → `driver` → a driver app build. ⚠ `driver` reads the new column: migrate first.
- **What it does.** `PUT /driver/v1/avatar` (shared 199/300) keeps an id in `driver.avatar`; `/me` and the roster carry it. No gender is stored. `AvatarGate`
  (inside `PhoneGate`, so after a PIN) asks a driver with none, decided once on the way in: never offline, never on shift; "Not now"
  appears only after a save fails. Account → tap the avatar changes it.
- **One list:** `@effy/shared-types/driver-avatars.ts`; the Kotlin twin and both pictures of every one are held to it. A released id
  is permanent; `retired` hides one. An id the build has no picture for shows initials and is not asked again.
- **Pictures:** 256 px (`drawable/avatar_*.webp`, lists and the crowd) and 800 px (`files/avatars/`, one shown large; three kept decoded).
  2.9 MB in the app. Made in Blender by code, outside this repo (the operator's avatar kit).
- **The crowd** is `Crowd.kt` (pure, tested: nothing overlaps wherever it settles) drawn on one canvas by `ChooseAvatarScreen`.
- **Verified:** shared-types, driver and phones tests, container tests on local Postgres (driver 158, phones 24), driver app host tests,
  Android debug build, iOS Kotlin compile; on an emulator in light and dark, a small screen with large text, drag, throw, tap, offline.
  **Not verified:** iPhone, TalkBack / VoiceOver, the haptic tick, a real save against the API. Known before this: the
  `package-status.guard` failure (099's).
- **After the first phone test (2026-12-01).** (1) For a frame or two the avatar arriving in the middle was drawn with the LAST one's large
  picture: `produceState` keeps its old value when its key changes. The picture is now remembered for its id. (2) Avatars touched the
  circle: the middle one is drawn at 0.9 (`Crowd.MIDDLE`), two wide ones smaller; every picture measured, at least 8 units clear. (3) Account cut the
  shoulders to a circle.
- **The PIN page and the default (2026-12-01, operator).** Until a driver chooses they are shown as the parcel box (`DEFAULT_AVATAR`; still asked), so
  no screen draws initials. The PIN page has no ring, no tick and no sentence: the avatar bobs with the dots, hops when right, shakes its head when
  wrong; what was written is said to a screen reader. `shortName` never gives only letters ("T Van Driver" stays whole; both
  twins and the fixture) - the list needs `driver` deployed.
- **The loading screen (2026-12-01, operator chose "Road").** `DriverWorking` replaces the small spinner while an Effy phone starts and while work is sent
  before it is handed over: the splash's mark in the splash's place (`DriverMark.kt`, shared with `DriverIntro`), its wheel steering, a
  road going by. It starts to move after 0.3 s, and after 8 s says "Still working. Your signal may be weak."
- **Today, less below the block (2026-12-01, operator).** The progress bar and its line are gone; the block's "Stop 1 of 1 >" opens the run.
  The hub row under it says "After the last shop", greyed and not tappable, and the hub check-in screen says "Not yet - collect from ... first"
  while a shop is left. The server already refused that (093, `stops_outstanding`); the app now says so before the driver tries.

**124 - Shared Driver Phones** ([specs/124-shared-driver-phones](specs/124-shared-driver-phones/spec.md)). ✅ **BUILT
2026-11-30; APPLIED, SEEDED AND DEPLOYED TO DEV (operator, same day); NOT WALKED.** Constitution **v4.1.0** (operator, 2026-11-30): a driver PIN on
Effy-registered phones only, and a third (**catalogue**) gateway. Canvas: the 124 design artifact; words: `shared-phones.ts`.
- **Deploy.** Stage A: `make apply` → `catalog` → `inventory-staff` → `admin` → back-office (`VITE_CATALOGUE_API_URL` comes from
  Terraform). Stage B: `make apply` → **seed `effy-dev-driver-pin-pepper` once** (quickstart; changing it later makes every PIN
  wrong) → `make db-up` (`20261203090000_shared_driver_phones.sql`) → `auth` → `notifications` → `driver` → `fleet` →
  `fleet-phones` → back-office → `make dm-apk`. ⚠ `auth` before `driver`: a ticket the trigger does not know falls back to an email.
- **Gateways as built:** shared 199/300, staff 224/300, catalogue 45/300.
- **Found while planning and building:** one `granted_at` per driver would have let a PIN sign-in reset its own PIN → a grant
  history. A 401/403 for a wrong PIN would have signed the driver out → 422/423/409/412. A ticket nobody used would have
  swallowed the next email code → offered once. A sign-in cut short (tokens, no record read) would have opened the app to
  whoever restarted it → it opens locked. The camera permission was only asked after sign-in, so a fresh phone could never scan
  its set-up code (seen on the emulator) → asked by that screen.
- **Existing defects fixed on the way:** inbox/devices/live routes checked only the token's subject (a suspended driver could
  read them; now `gated()`); the offline queue and proof outbox had no owner; the shell's ViewModels lived in the activity under
  fixed names, so the next driver met the last one's Today (`ScopedTo`); `DesignGalleryActivity` did not compile at HEAD, so no
  debug build did. Not fixed: `unregister` on sign-out runs after the tokens are gone (session end deletes the row instead on an
  Effy phone). `AmplifyAuthDriver` names an `AuthStepMappingTest` that does not exist in this app.
- **Verified:** driver app 256 host tests, Android debug build, iOS Kotlin compile; on an emulator every new screen in light and
  dark, set-up with the camera, and the Keystore key (its signature verified with `node:crypto` as the server does) and PIN
  verifier. Container tests on local Postgres: shared 123, driver 157, notifications 50, fleet 177. goose up/down/up.
  **Not verified:** the Secure Enclave on a real iPhone, StrongBox, any Cognito sign-in with a ticket, two phones.
- **After the first phone test (2026-11-30).** (1) Every screen blanked every 3 s: the live kind `phone` was wired to `onRequestRejected`,
  whose `bootstrap` went through `Restoring` and closed the channel that had just said "read now". Both re-check quietly now
  (`SessionManagerTest`). (2) The screens were redrawn without boxes: `DriverStop`, `DriverMessage`, `driverEnter` in the kit,
  `FullScreenWindow` for the lock (edge to edge on both platforms), `EffyRoles.link` for blue that is read. (3) The keypad lost a digit
  when two landed in one frame. Not yet on a real phone. (4) The operator removed "no red" (constitution
  v4.2.0): problems in the whole driver app are rose (`EffyRoles.problem*`, `destructiveMuted` added to the generated themes).
- **Driver app redesign, stage 1 (2026-11-30).** Canvas "Effy Driver - app redesign", page "Home B, refined" (option 1) and the Account
  row. Today is one coloured block (`HomeBlock.kt`, pure, `HomeBlockTest`): black off duty, green waiting/done, blue working, orange due,
  rose late; one button; duty pill, lock and bell small on top. "Run done" is read from History (`readDoneToday`), never guessed.
  ⚠ The status bar is said by `StatusBarOn` (last speaker wins), apart from `applyAppearance`; on iOS it is the app's
  (`UIViewControllerBasedStatusBarAppearance` = NO). Alerts, rows and tabs lost their boxes (`DriverAlert`, `DriverListRow`,
  `DriverStopRow`). `attention` (orange) added to the generated themes. Not yet: runs, stops, scanning, proof, hub, History, inbox, Help. ⚠ Every screen change is
  `DriverStage` (opaque screens, whole-width slide, the bar travels with the tabs' pane); never another `AnimatedContent` in the shell.
- **Small movement (2026-12-01)**: `DriverGlyph` - Lucide's lines moved part by part in code (no Lottie), played twice inside five
  seconds and then still; `DriverSheet(glyph = …, beside = …)`. `ShiftDot`: a full dot that beats on shift, a hollow one that dims off it.
  The bell rings for a new notification. The tab bar's pill stays primary; a dot on Today (`HomeTone.mark`) when a drop is due or late.
  All of it is off with reduced motion. `DriverGlyphTest` holds each to ending exactly as drawn.
- **The room around a sheet (2026-11-30).** Both apps added a margin ON TOP of the home indicator's (50 below, 29 above, on an iPhone).
  One rule now, `packages/mobile-kit/common/ui/SheetSpace.kt` (`sheetBottomPadding`): an indicator's room IS the margin; only a bar with
  buttons (`tappableElement`) is cleared and then given one. `DriverSheet` / `EffySheet` own both ends; content adds none.
  `driver-guard` fails a `ModalBottomSheet` elsewhere (`mobile-guard` already did). Ghost buttons in the driver app are 48 high.
- **One shift (2026-11-30, operator).** The driver app has Start shift and End shift; "go off duty" is gone (the server's duty route is
  unchanged: back-office and dispatch still say "on duty"). **Defect found and fixed**: the app never sent `acknowledgeHeldPackages` and
  `HandOver` swallowed the 409, so a driver holding packages could end a shift on an Effy phone, be signed out and stay on duty. Now
  the shift ends before the sign-out (`HandOver.settle`), `AppError.HoldingPackages` is shown as a list with "End shift anyway", and a
  shift that cannot end keeps the driver signed in. Personal phones: `endShiftHere`, still signed in. `Leaving.kt` hosts both.
- **Known failures not from this work:** `package-status.guard`; fleet `driver-told.container` "dispatch's answers"
  (`vehicle_papers_expired`, 957d7ac2); `check-no-telemetry-pii.sh` (the word `email(` in `drain.ts`).

**Pilot fixes 16-32 (except 30-31) - built 2026-11-30; NOT MIGRATED OR DEPLOYED.** Details per item in
[docs/pilot-readiness.md](docs/pilot-readiness.md). Seven migrations, `20261202100000` to `20261202160000`.
- **16:** order stage from real package facts (`orderStages`; adds `scheduled`, `attempt_failed`; words in
  `order-stage.ts` + app twin). ⚠ An old app can't decode the new stages.
- **17:** an assumed weight is a missing required "Weight" (`product_missing_required`).
- **18:** `vehicle_papers_expired`. The exclusion CHECK also gained `vehicle_check_due` / `vehicle_unsafe`: missing
  before, so turning the vehicle check on would have broken planning.
- **19-22:** five customer notices (refund, cancelled, items unavailable, delivery failed, running late; push + email;
  `customer-notices.ts`, five email-kit templates).
- **23-24:** delivery proof in back-office and the door photo for customers. `orders`, `commerce` and `fleet` gained
  read-only `proof/*`, with their guards narrowed to exactly that.
- **25:** staff correct a paid order's delivery details (append-only `order_delivery_details_change`, erased with the
  account).
- **26:** failed-drop evidence (called tick, photo).
- **27-28:** Orders › Exports (driver hours, four money CSVs; spec 107 gained tour RX).
- **29:** shop pause and closed days in the ONE availability rule (`shopSellingSql`). ⚠ This also stops a suspended
  shop's products selling, which they still did.
- **32:** an Exceptions decision must be done before it's recorded (new outcome `courier`, 2-attempt cap). The planner
  re-plans only a redelivery.
- **30-31:** skipped (they break the no-geometry rule in specs 063/072).

Gotchas: the append-only table uses REVOKE, not a trigger (`triggers.guard`). Report SQL must name every column, because
pg keys a row by name and duplicate `sum` columns collapse. A `beforeEach(() => mock.mockReset())` returns the mock,
which vitest then runs as a cleanup. Staff gateway is at 258/300 (86%). Known failures that aren't from this work:
`package-status.guard`, app `UnitPriceWordsTest`, catalog `products/list` "page past the end", and the dash in
consignment P6 / orders status S4.

**Pilot fix 15 - A part that can't be supplied no longer freezes the order** ([docs/pilot-readiness.md](docs/pilot-readiness.md)
item 15). ✅ **BUILT 2026-11-30; NOT DEPLOYED.** `NOT_COMING = ['unfulfillable', 'withdrawn']` in
`shared/src/lib/order-completion.ts`: `stageFor` filters them out (they scored 0 and pinned the order at "Confirmed");
`enqueueOrderDeliveredIfComplete` asks "every part still coming has an arrival AND one arrival exists"; the shop's
`transition` to `unfulfillable` also calls it (the rest may already be delivered); `customerViewChanged` is true when a
part enters/leaves `unfulfillable`. Commerce `shortfalls` now lists an unfulfillable part's items in full and keeps a short
part's list through `delivered` (it was `ready_for_pickup`/`collected` only, so shortfalls vanished at delivery). ⚠ The
customer APP has no "not supplied" list at all - website only. Tests: `order-completion.test.ts`, shop
`packed.container.test.ts` (+3), commerce `shortfalls.container.test.ts`; shop 30, driver proof 43, orders arrival 10
container tests on local Postgres. Deploy: commerce, shop, driver, orders.

**Pilot fix 14 - "Out for delivery" by email** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 14). ✅ **BUILT
2026-11-30; NOT DEPLOYED.** `tellCustomersOutForDelivery` (`driver/src/work/load.ts`) now sends `["push", "email"]` with
the customer's email snapshotted (as "delivered" does). New email-kit template `order-out-for-delivery` (vars
`orderNumber`, `arrival`, `orderUrl` only; `dist/` regenerated with `pnpm email:gen`), rendered by the notifications
worker's `loadOutForDelivery`: an Effy order's window via `formatArrival` when sold a time (`window`, or NULL before
085), else "Today". Tests: email-kit 102, `out-for-delivery-email.test.ts`, driver container 150 (the 110 test now
expects one email and one push delivery). ⚠ Deploy `notifications` BEFORE `driver`: an email row the worker has no
template for fails as `no_email_template` and is not retried.

**Pilot fix 13 - "Your order is packed" once per order** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 13). ✅
**BUILT 2026-11-30; NOT DEPLOYED.** `transition` (`shop/src/fulfillments/repository.ts`) notified `order_ready` per part
(dedupe scope = the part), so a two-shop order pushed it twice - telling the customer there were two suppliers. Now
`notifyPackedWhenLast` runs on entry to `ready_for_pickup` or `unfulfillable` and notifies once no part is
`pending`/`received`/`picking` and one is `ready_for_pickup`/`collected`/`delivered`; dedupe scope = the order.
⚠ Concurrency: under READ COMMITTED two shops finishing together each saw the other preparing and NEITHER sent -
`pg_advisory_xact_lock(hashtext('order_packed:'||order_id))` serialises them (no order row lock: cancellation locks order
then parts). `packed.container.test.ts` 7/7, and its concurrent case fails with the lock removed. Deploy: `SERVICE=shop`.

**Pilot fix 12 - Drivers know where the hub is** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 12). ✅ **BUILT
2026-11-30; NOT MIGRATED OR DEPLOYED.** New nullable `delivery_settings.hub_address` (`delivery_settings_hub_address_ck`:
trimmed, non-empty, ≤ 200), written by the admin settings PUT (tidied; blank or absent = NULL; in the audit detail) and
typed on back-office › Hub and runs. `DriverMeDTO` gained `hubAddress` + `hubPoint` (`hubPlace()` in `run-map.ts`;
Kotlin regenerated). ⚠ "Navigate to the hub" existed but read `map.hub`, and the run map is NULL with fewer than two known
points: every hub button now goes to `Driver.hubDestination` (point, else address) first. The address shows on Account,
hub check-in, Return to hub and Today's return step. `hub` stays the label "Effy Hub". Tests: admin container 29/29 (local
Postgres), driver unit 91 + container 150, back-office 474, app host tests (`DriverMapperTest`). Deploy: db-up → admin →
driver → back-office → driver app.

**Pilot fix 11 - A delivery photo must really be stored** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 11). ✅
**BUILT 2026-11-30; NOT DEPLOYED.** `submitProof` (`driver/src/proof/service.ts`) accepted any non-empty `mediaKey`. It now
refuses a key that is not this drop's slot (`isProofKeyFor` in `proof-prefix.ts`, the exact shape `presignUpload` makes) and
one with no stored, non-empty file (`storedObject` in `media.ts`, a HeadObject). ⚠ The driver role has NO `s3:ListBucket`
(`config.contract.test.ts` - listing would show every customer's proof), so S3 answers a missing key with 403: the driver
passes `forbiddenMeansMissing`; other faults still throw. Tests: `service.test.ts`, `media-stored.test.ts`; driver unit
90/90, shared 1184. Deploy: `SERVICE=driver`, no migration, no app build.

**Pilot fix 10 - A licence expires on Effy's clock** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 10). ✅ **BUILT
2026-11-30; NOT DEPLOYED.** `eligibilityReasons` (`shared/src/lib/driver-eligibility.ts`) took the end of the expiry day in
UTC, so in Melbourne an expired licence kept getting work until about 11am the next day. It now compares the date with
today on Effy's clock (`localDateParts`), the same rule as the drivers list and readiness SQL. The planner's candidate query
reads the date as text (`to_char`), not a `Date` that `toISOString()` could shift by a day. Boundary tests in
`driver-eligibility.test.ts`; fleet unit 170/170, planner container 75/75 (local Postgres). Deploy: `SERVICE=fleet`, no migration.

**Pilot fix 1 - A phone on every delivery address** ([docs/pilot-readiness.md](docs/pilot-readiness.md) item 1). ✅ **BUILT
2026-11-29; NOT DEPLOYED.** The driver calls the address's phone, so it is no longer optional.
- **One rule**: `phoneProblem` / `hasDeliveryPhone` / `ADDRESS_PHONE_WORDS` / `PHONE_REQUIRED_CODE` in
  `@effy/shared-types` `address-phone.ts`. It accepts Australian 02/03/04/07/08 numbers (ten digits, or +61 and nine) and
  any other country's number written with "+". Spaces, dashes, dots and brackets are ignored. The number is stored as
  typed, trimmed. Kotlin twin `features/addresses/domain/AddressPhone.kt`; both are pinned to `address-phone.fixtures.json`
  (29 cases and the words).
- **customer**: create refuses a missing or invalid phone (400, `errors: [{field: "phone"}]`, the shared sentence). An
  update may change the phone but never empty it, and an update that leaves it out keeps the saved one. No migration:
  `customer_address.phone` stays nullable, because addresses saved before this have none.
- **commerce**: the intent refuses a delivery address with no callable phone before anything is written, held or charged
  (422 `phone_required`, `ADDRESS_PHONE_WORDS.needed`). A billing address needs none.
- **customer-web / customer app**: the phone field is required, with a hint. A saved address with no phone says so. At
  checkout the chosen address shows "Add phone number", which edits that address in place, and Pay stays disabled until
  it is done. The app maps `phone_required` to `PhoneRequired`.
- **Verified**: shared-types 34 phone cases; customer address service 22; commerce unit tests 251 and checkout against
  real PostgreSQL 75/75 (one new); customer-web 776/776 plus typecheck; app host tests for addresses, checkout, delivery
  choice and points; `mobile-guard.sh`. ⚠ Two failures that were already there and are not this change: shared-types
  `package-status.guard` (099), and the app's `UnitPriceWordsTest` (expects 17 fixture cases, the fixture now has 22).
- **Operator steps**: deploy customer-web and build the customer app, then `make edge-deploy ENV=dev SERVICE=customer` and
  `SERVICE=commerce`. Walk: add an address without a phone (refused), pay with an old phone-less address (Pay disabled,
  "Add phone number" → pays), and check the driver's Call button on the drop.

**123-notifications-redesign** - Notifications Redesign and Complete Driver Notifications ([spec](specs/123-notifications-redesign/spec.md),
[design](docs/reference-screens/Effy%20Notifications%20Redesign/Notifications.html)). ✅ **BUILT 2026-11-29; NOT MIGRATED, DEPLOYED OR
WALKED.** Design chosen by the operator: settings behind a header icon, no boxed row; settings as ONE ANSWER PER KIND (two switches per
row was refused).
- **One row per order or run**: `thread` (customer `order:<id>`, driver `run:<entity_id>`; never important or a message) and
  `orderNumber` are worked out at read (`notifications/thread.ts` `threadSql`), never stored. Reading or archiving an item acts on its
  thread up to it, in one statement (one `archived_at`, so undo restores exactly that archive). Clients fold loaded items
  (`foldInbox`, Kotlin twins `InboxThreads.kt` / driver `Inbox.kt`). Days: Today / Yesterday / Last 7 days / Earlier.
- **Customer settings**: rows say Phone and email / Phone / Email / Off; a sheet (app) or dialog (web) picks one. For Offers and News
  the answer IS the consent, through the existing PATCH (`answerChanges` in shared-types, twin `PreferenceAnswer`). ⚠ Consent wording
  is now **`marketing-2026-12`** (new footnote) - DRAFT, needs the operator's approval; old yeses stand. "Notification settings" left
  the website's account menu. Telemetry: `notification_answer_chosen` replaces `notification_setting_changed` and `marketing_email_toggled`.
- **Driver**: 14 events, words that name the run (`RunFacts` subject, built in `fleet/shared/driver-push.ts`, the one place fleet tells a
  driver). New types: `run_open`, `run_overdue` (093's overdue rule, `RUNS_GONE_OVERDUE`), `run_go_ahead`, `delivery_report_closed`,
  `package_hold_settled`, `vehicle_cleared`, `vehicle_changed`, `duty_ended`, `returns_due` (`TO_RETURN_SQL`, 30 min after the last
  drop), `driver_test`. Inactive drivers are told nothing. "Areas changed" left out (operator).
- **Driver app**: tabs All / Unread / Work / From Effy (`category` may be a comma list), header icons, a Notification settings page
  (from the inbox and Account; Account lost its category list) holding only on/off + Turn on, the phone's sound and vibration, and a
  test (its result says what to do if it doesn't arrive); the always-on kinds are one line, not a list. The test: `POST /driver/v1/notifications/test` (shared gateway 190/300; once a
  minute, 409 `no_phone`, 429 `test_too_soon`, expires in 15 min).
- **Fixed**: the app's "You won't get  from Effy any more" (missing word).
- **Migration** `20261201090000_driver_notifications.sql` (CHECK only). Verified: shared, fleet, driver container suites on local
  Postgres; all unit suites; customer-web, shop-web; both apps' host tests and iOS compile; mobile, driver and refresh guards.
  Not mine and still failing: shared-types `package-status.guard` (099) and the customer app's `UnitPriceWordsTest`.
- **Operator**: `make db-up ENV=dev` → deploy `fleet`, `driver`, `customer`, `shop` → customer-web → both apps. Walk:
  [quickstart](specs/123-notifications-redesign/quickstart.md). Approve the new consent sentence.

**122-account-deletion-store-ready** - Account Deletion, Ready for the Stores ([spec](specs/122-account-deletion-store-ready/spec.md),
[designs](specs/122-account-deletion-store-ready/design/account-deletion.html)). ✅ **BUILT 2026-11-29; NOT APPLIED, MIGRATED,
DEPLOYED OR WALKED.** Model A (operator): close at once, 30 days to restore, then erased for good. 034 and 113 did the deleting; this
makes everything around it true, complete and designed (19 boards, one timeline used everywhere).
- **Found in review**: a closing customer who signed in was shown the BARRED screen in the app (every 403 → sign out + `Barred`; the
  restore screen was unreachable, and could not be left) and an outage page on the website, which had no restore at all; nothing
  confirmed a deletion; the public page said "Deleted straight away" (false); four texts disagreed on what is kept; a payment in
  progress spent the code and the app had no resend; dates were cut from UTC timestamps; a failed sign-out-everywhere answered 503 for
  an account that was closed. ⚠ **113 defect, fixed**: the media bucket is VERSIONED, so courier-label "deletes" only hid the file.
- **Migration** `20261130090000_account_deletion_store_ready.sql` (additive; goose up / down / up on a fresh local Postgres):
  `customer_closure_request.completion_email_at`, `delivery_proof.media_removed_at` (+ widened CHECKs), `analytics_deletion`.
- **Server** (customer service; no new route): the preview answers open, closing and barred, with dates and `daysLeft` on Effy's
  clock and the one statement; `paymentInFlight` (gateway) is asked before the code is spent; closed is always reported closed; typed
  `closure-blocked` / `closure-requested`; restore also needs `status = 'active'`. Emails `account-closed` / `-restored` / `-erased`
  and `auth-account-deletion-code` (Cognito-sent, chosen by `ClientMetadata.purpose` in the CustomMessage trigger).
- ⚠ **The last email leaves no trace**: the SES identity has a default configuration set, so admin deliverability IGNORES every event
  of `account-erased` (`ACCOUNT_ERASED_TEMPLATE`). **Deploy `admin` before `customer`.** Stamped in the transaction, sent after the
  commit from memory: at most once.
- **Erasure job** adds, in order: the erased-account list (private bucket `effy-<env>-erasure-ledger`, ids only, 400 days) before
  anything is deleted; after the commit the last email; then delivery photos of erased customers older than 180 days (every
  version; file first, then row), and analytics (`analytics_deletion` → PostHog bulk delete; unconfigured = waits quietly,
  configured and waiting 24 h = alarm). Clean-ups counts and words added. `make reapply-erasures ENV SINCE [APPLY=1]`
  (docs/runbooks/restore-a-backup.md); `make purge-old-labels` once, for 113's leftovers.
- **App**: `SessionState` gains `Closing(…)`, `Closed`, `Restored`; a 403 keeps the session and reads why (`onForbidden` →
  `recheck`, one at a time); `features/account/presentation/{deletion,closing}/`; `DeletionFlow` takes callbacks, so a barred
  customer deletes from the root. `DeleteAccountScreen.kt` removed.
- **Website**: `lib/account-state.ts` (the one reading of why), `app/(gate)/…` (restore, restricted, account-closed), the delete page
  at `/account/privacy/delete`, `goTo` after sign-in, the closed page behind a ten-minute `HttpOnly` cookie, which also clears this
  browser. The website now tells a signed-in barred customer so (it hid it before).
- **One statement** `@effy/shared-types/account-deletion.ts`; privacy policy **v3** held to it word for word.
- **Infra** (`make apply`): `erasure-ledger.tf`, PostHog project id / API host / private-key shell, two alarms.
- **Verified**: every service typechecks and its unit suite passes (shared 1,167; customer 204; auth 153; admin 229; …); container suites on
  local Postgres - customer 62, commerce 109, notifications 50, driver 148 all pass; shared, admin and orders fail exactly the tests
  they fail with this feature stashed (consignment P6, shopper-handler, pricing console, promotion groups, orders S4). back-office 472,
  shop-web 540, customer-web 763 + build, bundle budget, depcruise; email-kit 96; legal-content 10; app host tests 558/559
  (`UnitPriceWordsTest`, pre-existing) + Android and iOS compile; driver app tests + iOS compile; guards. Screens compared with the boards:
  website (Chrome, 1280 and 390: public, delete, blocked, closed) and app (a throwaway emulator: closing, last day, past, closed,
  barred, review, kept sheet, code; dark). Not seen running: the signed-in website restore page, the restored screen, emails in a
  mail client, iPhone. Playwright was rewritten but not run (its browser isn't installed). Pre-existing failures elsewhere:
  `package-status.guard` (099) and `check-no-telemetry-pii.sh`
- **Open (operator)**: quickstart order - tfvars `posthog_project_id` (optional) → `make apply` → seed the PostHog private key → `make
  db-up` → `SERVICE=auth` → `SERVICE=admin` → `SERVICE=orders` → `SERVICE=driver` → `SERVICE=customer`, then push (web) at once → both apps;
  `make purge-old-labels`; the walk; docs/store-submission/before-submitting.md: a demo account with a password; production `/delete-account` live before the Play form; legal
  review of the retention wording (180 days for photos is a default chosen here).

**121-in-app-updates** - App Updates Inside the App ([spec](specs/121-in-app-updates/spec.md)). ✅ **SIGNED OFF 2026-11-13: APPLIED AND
PUBLISHED IN DEV, WALKED BY THE OPERATOR on Android (emulator) and a real iPhone - notice, optional and mandatory, the
redesigned screens and words. Store-only checks (Play in-app update flows, staged rollout) wait for the store listings.** The customer and driver apps (iPhone and Android) check, before Home, a small public file for
their app and environment, and decide from their own build number: **mandatory** (below `minimum`: a full screen, nothing
else reachable), **optional** (below `recommended`: a sheet with Update now / Later at every launch) or **notice** (below
`latest`: the same sheet once per latest build). No back-office page (operator decision: it is a developers' setting).
- **The file**: `config/app-updates/<env>/<app>.json` (committed; git history is the record) → `make app-updates ENV=<env>
  [APP=…]` (refuses an invalid or uncommitted file, uploads with `Cache-Control: public, max-age=60` and the commit as
  metadata, invalidates `/app-updates/*`) → `https://media.<zone>/app-updates/<app>.json` on the 086 media CDN: a new
  `/app-updates/*` behaviour (60 s, compressed) and bucket statement `CdnReadsAppUpdateSettings` - ⚠ NOT added to
  `public_media_prefixes` (not a picture). No service, route or gateway; ~US$1 per million launches past the free tier.
  Rules for raising each number: `config/app-updates/README.md`. `make app-updates-check` validates without AWS.
- **One rule, both apps**: shape + publisher checks `@effy/shared-types/app-updates.ts`; the phone's reading, decision,
  fetch (ETag → 304), saved answer and launch gate in `packages/mobile-kit/common/update/` (both apps compile it);
  `app-updates.fixtures.json` pins TypeScript and Kotlin (18 decide, 21 publish, 13 phone cases; the Kotlin copy is
  checked byte-for-byte). mobile-kit gained `commonTest/`, srcDir'd into both apps (22 tests).
- **Timing**: a saved answer under 3 min is used at once, else the gate waits ≤ 1.5 s, then the saved answer, else lets
  the person in; the read always finishes and a late **mandatory** takes over (a late "lifted" releases a stale mandatory).
  Back on screen: re-read, act on mandatory only. ⚠ The waits are `withTimeoutOrNull` - no timers.
- **Update now**: Android - Play In-App Updates (`AndroidStoreUpdater`, attached by each `MainActivity`; immediate when
  mandatory, background download + "Update downloaded · Restart" otherwise; optional/notice shown on a Play install only
  when Play has the update for that phone - staged rollouts); else the Play page. iPhone - the App Store app. A null
  `storeUrl` (dev only) hides Update now.
- **Placement**: above sign-in, the introduction and the shell (guests too); the launch intro waits for the answer.
  ⚠ Driver: BELOW `App.kt`'s root effects that flush the offline queue - work recorded without signal is still sent under
  the mandatory screen. Back on the mandatory screen leaves the app. A pending push/link waits behind the gate.
- **Account**: version + build shown; "Update available" row while optional or notice applies (even after Later).
- **Version numbers** (amended after the walks): **Android and iOS are numbered independently.** Android:
  `version.properties` (`make cm-apk` / `dm-apk`, BuildKonfig `APP_BUILD` / `APP_VERSION`). iOS: its own
  `iosApp/Configuration/Version.xcconfig`, included by `Config.xcconfig` (the old hard-coded 1.0 / 1 removed), raised only
  by `make cm-ios-version` / `dm-ios-version` (`scripts/bump-ios-version.sh`); the iOS app reads its build from its bundle
  (`installedVersionOrNull`). `scripts/check-app-versions.sh` checks both and fails a Version/Build typed into Xcode's General
  tab. Android Studio and Xcode builds read the files and never change them. BuildKonfig also gained the **required**
  `APP_UPDATES_URL` (added to both local `secrets.properties`).
- **Telemetry**: `app_update_prompt_shown`, `app_update_action`, `app_update_completed` (platform-events.md).
- **Verified**: shared-types (47 app-updates tests), edge-ops (6), the media guard (+1), Kotlin update tests on the
  Android host in both apps, both Android apps `assembleDebug`, both apps' iOS main compile, `mobile-guard`,
  `driver-guard`, `check-no-refresh-timers`, `terraform validate`. ⚠ **Found, not fixed (older than 121)**: both apps'
  iOS **test** builds fail on test names containing commas (Kotlin/Native forbids them - e.g. `TabNavigationTest`,
  `InboxMessageTest`; 121's own names were fixed); customer `UnitPriceWordsTest` expects 17 fixture cases, the file has 22
  (since 2026-10-30); shared-types `package-status.guard` (099).
- **First walk (2026-11-13, customer app, Android emulator, build 4 vs 5)**: notice, optional and mandatory all shown as
  specified. Defects found and fixed: (1) **Update now went to Home, waited ~1 s, then opened the Play Store** - the gate
  passed to Home before asking Play; now the screen stays with the button working (`AppUpdateGate.busy`) until Play's
  download has started or the store page has opened, and the sheet is still there on the way back (spec FR-014a);
  (2) **a glitch on the first mandatory launch** - a saved answer under 3 minutes old was acted on first (the optional
  sheet from the previous test), then swapped; the launch now always waits for the real answer, ≤ 1.5 s (FR-008
  amended). **Redesign** at the operator's request: the bare grey launch screen behind the sheet is gone (the sheet sits
  over the app, FR-011 amended); one animated picture for both apps, `mobile-kit/common/update/UpdateHero.kt` (the app's
  own "e." icon, an update badge with an arrow dropping into its tray, a soft pulse; drawn in code from the theme, still
  under reduced motion), words staggered in; full screen with the action pinned at the bottom and "You have version …";
  words revised. Second walk: separate words per level (optional "Remind me later", notice "Not now"; mandatory says what
  changed, not that the app is broken), and the icon is now the **real app icon file** - `@effy/brand` gained a
  `compose-app-icon` target writing `effy_app_icon.xml` into each app's Compose resources (its vector writer now keeps a
  rect's rounded corners), so the "e." sits in the tile exactly as on the home screen. The mandatory screen shows the
  version only ("You have version 1.0.2"); the build number stays in Account. Re-walked and signed off.
- **Not proven until the stores exist**: Play's immediate/flexible flows and the staged-rollout check (quickstart
  "Store-only checks"); prod (no prod environment yet).
- **Done in dev**: `make apply ENV=dev` (media.tf), `make app-updates ENV=dev`, both apps walked. **Still open**: the
  prod environment (same two commands, then real `storeUrl`s once the apps are listed), and the store-only checks.
  Commands and version files: [docs/runbooks/mobile-builds.md](docs/runbooks/mobile-builds.md). Words approved (spec "Words").

**120-effy-toasts** - Effy's Own Toasts ([spec](specs/120-effy-toasts/spec.md)). ✅ **SIGNED OFF 2026-11-13: DEPLOYED TO DEV
AND WALKED BY THE OPERATOR ("good for now") - sound in both consoles, toasts at the top centre.** One toast of Effy's own, built from scratch (outside toast products were studied for what makes them feel good,
nothing copied), for shop-web, back-office and customer-web - replacing sonner (consoles) and customer-web's
`toast-store` + `ToastRegion`. No backend, database or infrastructure change.
- **Where**: `@effy/design-system/toast` (new export; `@effy/design-system/ui` re-exports `toast`/`Toaster`, so the
  consoles' 27 imports did not change) + `@effy/design-system/toast.css` (consoles through `console.css`, storefront
  through `globals.css`). Imports nothing outside React and its own folder.
- **Rules** (`store.ts`, pure over an injected clock, 24 tests): one toast at a time; a new message takes it over in
  place; ⚠ **a failure still showing is never replaced by a lesser message** - the newest lesser one waits and appears
  when the failure closes; only the owning caller changes it, a stale caller's late **failure** still gets through (spec
  FR-008 amended while planning), its late success is dropped; repeats count "×n"; 5 s for success/info/warning,
  sticky for failure, in progress and any toast with a button unless the caller sets `duration`; hover/focus pause.
- **Motion** (`motion.ts`, `spring.ts`): content laid out once; a separate surface sized by springs (semi-implicit Euler,
  fixed 1/240 s step, retargets keep velocity) and the content clipped to it - the page never reflows and text never
  re-wraps mid-move; no transform at rest. Arrival from the edge, shake for a failure, hop for a warning, pulse for
  success, the in-progress ring caught mid-turn. Reduced motion: fade only, no frame loop.
- **Sound** (`sound.ts`, `cue.ts`): the platform's ONE sound set, made by the browser. Policy per Toaster: shop-web
  `on`/`off` from its Sound setting (`ShopToaster`); back-office `on` for every toast - ⚠ first built as scanning only
  (`opt-in`), changed after the first walk (operator 2026-11-13: "no sound … that is the main thing"); a found label,
  which opens its order with no toast, plays `playCue("success")` itself; storefront `never`. ⚠ **The first tones peaked
  at 0.18 and were easy to miss**: raised to master 0.55, peaks 0.8-1.0, filter 3.6 kHz. Verified in headless Chrome
  (real `AudioContext` running, two oscillators per success). Both consoles' toasts moved to the **top centre**. ⚠ The shop's **new-order chime moved here unchanged** (`playCue("new-order")`; test pins its notes and gains);
  `apps/shop-web/src/lib/chime.ts` is deleted.
- **Reading**: two live regions always on the page (polite; assertive for failures), a repeat said again, progress-only
  changes silent; verified that a toast raised over a Radix dialog is still read out (`aria-hidden` spares `[aria-live]`).
  Alt+T focuses the toast, Escape closes it and gives focus back; swipe to dismiss.
- ⚠ **STOREFRONT BUDGET, MEASURED**: with everything on first load (6.1 KB) the search page was **173.8 / 174 KB**. So the
  first load is only the rules, announcer and live regions (**3.2 KB**, `check-toast-size.mjs` holds ≤ 4 KB); the drawing
  code (`ToastView.tsx`, 4.6 KB) loads when the page is idle or a toast arrives, the tones (0.9 KB) the first time one is
  wanted. Guest pages before → after (arrivals included): index 165.7 → 167.8, search 168.1 → 170.3, product 163.7 →
  165.8, cart 165.3 → 167.4, legal 156.9 → 159.0 KB. ⚠ The bell is in every page's header, so the arrival code first
  added **1.9 KB to every guest page**; it is now `import()`ed from the bell (`arrivals.ts`), 0.2 KB.
- **Storefront kinds corrected**: its old toast had one look for everything, so failures ("We couldn't save that…")
  carried a tick; each message now has the kind its words say (failures `error`, "Sign in to save items for later"
  `info`). Its toasts with a button keep their 5 s (`duration: 5000`). Words unchanged.
- **Arrivals (phase 2)**: shop-web and the signed-in storefront toast a new inbox item with **Open** (several: "N new
  notifications" → the inbox), driven by the bell's existing count (no timer, no new route); first read only sets the
  mark; nothing on the inbox page or the item's own page; never `shop_new_order` (the banner owns it). One rule,
  `inboxArrivals` / `inboxArrivalTitle` in `@effy/shared-types`; "open an item" extracted once per app
  (`openInboxItem.ts`) and used by the inbox and the toast. Telemetry `notif_arrival_shown` / `notif_arrival_opened`
  (type only). ⚠ **Defect found while building**: two quick count changes could drop the first look's mark and swallow a
  real arrival; looks now run one after another from the last mark (test "two quick changes never lose an arrival").
- **Guards**: `make toast-guard` / `scripts/check-one-toast.sh` (+ `web.yml`) fails a sonner import or dependency, a
  `toast-store*`, or an app's own toast region (proven by breaking each); `check-component-shape.mjs` holds the toast's
  surface at the overlay corner and its buttons at the control corner; `check-toast-size.mjs`.
- **Verified**: design-system 56 toast tests + all guards; shared-types arrivals tests; shop-web 540, back-office 472,
  customer-web 750 tests; typecheck of all six packages; production builds of all three apps; storefront `depcruise`,
  `size`; `make live-guards`, `make toast-guard`, `make brand-guards`. ⚠ Not caused by 120: shared-types'
  `package-status.guard.test.ts` fails on `shop-web/.../fulfillment/collection.ts` (the known 099 failure), and one
  web-kit test failed once and passed on three reruns.
- **Signed off as walked**: the spring values (`spring.ts`, research R2 starting values) and the louder tones (`sound.ts`,
  master 0.55) were accepted as they are; any later tuning is a small follow-up, not an open step.

**119-backoffice-team-management** - Back-Office Team Management ([spec](specs/119-backoffice-team-management/spec.md)). ✅ **SIGNED OFF
2026-11-13: APPLIED, MIGRATED AND DEPLOYED TO DEV (`make gateway-usage`: staff 253/300); operator confirmed it works.** Settings › Team and access manages the back-office team: add a
person with one role (optional invitation), change role, disable / re-enable, remove (record kept), sign out everywhere,
rename (an admin anyone; anyone themselves), a person's page with its activity, and a check that shows and repairs where
the sign-in pool disagrees with the records.
- ⚠ **THE PIVOT (research R1): THE RECORD IS THE ORIGIN AND THE AUTHORITY.** `/me` no longer creates a record for any
  token or rewrites roles from `cognito:groups` (`upsertOnContact` is gone). It reads the record and touches
  `last_seen_at` only; no record → 403 `not_on_team`, disabled/removed → 403 `staff_disabled`, and the console signs the
  browser out and says "Your back-office access has ended. Ask an administrator." (`useAccessEnded`). The pool group is
  a mirror written by the same change. The shell takes its roles from `/me` once read.
- **ONE WRITER**: `@effy/edge-shared/team` (`writer.ts`) writes `admin.staff`, `staff_role`, `staff_former_subject`,
  `sign_in_orphan`, `team_check` and the `team.*` audit rows, under ONE advisory lock (`hashtext('admin.team')`) that
  makes "always an active administrator" race-proof. Rules once (`rules.ts` `refusalFor` / `actionsFor`): the page offers
  exactly what the server allows. Stale views refused by `revision` (409 `staff_changed`). The Cognito adapter
  (`sign-in.ts`) takes the SDK command classes from its caller - the shared library does NOT depend on the SDK (adding
  it re-resolved Amplify/smithy across the lockfile; refused). `team.guard.test.ts`: no team write outside `team/`, no
  UPDATE/DELETE of `admin.audit_log` (113's erasure is the named exception), no staff handler reads `groups(event)`, only
  `admin-team` may change the back-office pool.
- **Two systems, one order (R5)**: record first (one transaction), then the pool, then emails, then `announce("team")`.
  A failed pool step marks the person Needs attention (`sign_in_issue`), writes `team.sign_in_failed`, emits
  `TeamSignInStepFailures` (Terraform alarm, ≥1 in 15 min → alerts) and answers `complete: false`. An add's pool account
  is made first and ADOPTED on retry.
- **Migration** `20261114090000_backoffice_team.sql` (goose up/down/up on local Postgres): one role per person (highest
  kept, `UNIQUE (staff_id)`), `removed` status, revision, added/disabled/removed by + when, invitation, sign-in issue,
  email → citext UNIQUE, three new tables. ⚠ **BACKFILL DISABLES ACTIVE PEOPLE WITH NO ROLE** (`no_role`, audited by
  `system:119`, named "Effy") - list them before migrating (quickstart). Stops with `backoffice_team_duplicate_email` on
  two records with one email.
- **Stack `admin-team`** (`admin/serverless.team.yml`): 13 new routes + `GET /admin/v1/staff` MOVED from `admin`. Staff
  gateway **240 → 253/300**. ⚠ **THE NEXT STAFF-ROUTES FEATURE MUST AMEND THE CONSTITUTION FOR A THIRD GATEWAY FIRST.**
  New SSM `/effy/<env>/web/back_office_url` from Terraform's own output, required (no default). Emails
  `staff-invitation` (no code, no sign-in link) and `staff-admin-granted` (every other active admin).
- **Break-glass**: `make create-first-admin` / `make delete-admin` now write through the same writer, signed "Operator";
  delete disables and REMOVES (record kept) - `FORCE=1` still overrides the last-admin rule, audited `{forced:true}`.
- **Names**: `staffNameSql` falls back to `staff_former_subject` (a returning person keeps their name on old actions) and
  says "Operator" / "Effy"; the ad-hoc name joins in `delivery/override.ts`, `fleet/dispatch/sql.ts` and the catalog
  product and import repositories moved onto it.
- **Web**: `features/staff-identity` → `features/team`; the People list is 103's `DataTable` (search, Role and Status
  facets incl. Removed / Never signed in / Needs attention); the Not on the team panel; Add person; the person page
  `/settings/team/$staffId` with Change role, Send invitation (again), Disable, Re-enable, Remove, Sign out everywhere,
  Repair, Rename and the activity drawer (`bo-team-member`); Rename in Your back-office record. Live kind `team`. Tours:
  `admin-access` v3 (5 steps), new `admin-person` (107's spec AA rewritten, AP added; inventory 61).
- **Verified**: shared 1,159 + team containers 7 (backfill, UNIQUE, last-admin race - exactly one of two wins - not
  yourself, revision, role required, re-add naming old actions); admin 228 (team service order of steps, refusal words);
  ops 10 + containers 4; back-office 468 + build; gateway capacity staff 253/300; refresh-timer and design-system guards.
  Pre-existing, not 119: shared-types package-status guard (shop-web `collection.ts`), consignment/orders container
  dash wording, catalog imports fixture SHA check.
- **Deploy order** (operator): `make apply ENV=dev` → `make db-up ENV=dev` → `make edge-deploy SERVICE=admin ENV=dev` →
  `make edge-deploy SERVICE=admin-team ENV=dev` → `make edge-deploy-all ENV=dev` (staffNameSql reaches orders, fleet,
  catalog, admin-messages, admin-promotions) → push `dev` → walk [quickstart.md](specs/119-backoffice-team-management/quickstart.md).
  ✅ All done 2026-11-13 (operator); the walk was not recorded row by row.

**116-links-badges-urgency** - Reaching the Right Place ([spec](specs/116-links-badges-urgency/spec.md)). ✅ **APPLIED, MIGRATED AND
DEPLOYED TO DEV 2026-11-12; CUSTOMER APP WALKED ON ANDROID (links Part 1, badge Part 2, urgency Part 3 of `test-plan.md`).
Driver app walk pending; iPhone half waits for the paid Apple account.** The last notifications backlog items (B7, C6, D7): the backlog is complete.
Android works now; the iPhone halves are built and switched off until the paid Apple account.
- **Migration** `20261113120000_badge_corrections.sql` (additive; goose up / down-to 20261113090000 / up on local Postgres):
  `notification_badge_correction` (one row per person and audience, customer/driver), `notification_badge_sweep` (the
  expiry sweep's watermark, one row), partial index `notification_expiring_unseen_idx`.
- **Links (B7)**: the customer app claims exactly `APP_LINK_PATHS` (shared-types) - home, orders, an order, points, a
  product, search/aisle, offers - never unsubscribe, help, legal or sign-in. ONE parser, `parseWebLink` (the inverse of
  `customerWebPathFor`), Kotlin twin `WebLink.parse`, both pinned to `web-links.fixtures.json` (the TS test also pins the
  Kotlin copy and the Android manifest's paths). customer-web publishes `/.well-known/assetlinks.json` and
  `apple-app-site-association`, prerendered from the build env, **404 until the operator supplies the identity**.
  `proxy.ts` skips `/.well-known/`. A link opens through the shell like a tap: public pages at once, orders and points
  after sign-in (`linkPlan`); nothing is checked with the server - the screen loads through the signed-in session.
  Analytics `app_link_opened{kind}`. Every shopper link in emails is now `customerWebUrlFor` - the points email moved
  from `/account?tab=points` (never an app page) to `/account/points`; the receipt drain's fallback to the reserved
  production apex is gone (unset `WEB_SITE_URL` fails loudly).
- **Badge (C6)**: an inbox change anywhere (seen, read, read all, archive; a new item whose push did not go out at once,
  via `notify()`; an expiry or a 112 withdrawal, via the watermark sweep) queues ONE correction per person
  (`@effy/edge-shared/notifications` `badge.ts`; `badge.guard`). The drain sends it after 15 s (combining) as a silent
  push: iOS `aps.badge` only (`apns-push-type: alert`, priority 5, collapse id); Android a data message with the count and
  the latest 50 unseen ids, and the app takes away shown notifications not in it. ⚠ **EVERY APP PUSH IS NOW TAGGED BY
  ITS NOTIFICATION ID** (`android.notification.tag`; the in-app path too) - that is how Android finds them. While the
  app is open, `rememberSetAppBadge` (replacing 110's `rememberClearAppBadge`) follows the bell, from a count actually
  read (`InboxBadge.known`), and sign-out clears it. Metrics `BadgeCorrections{audience, outcome}`,
  `BadgeCorrectionsQueued`; no new alarm (the drain's covers it). An Android phone in Doze may receive a correction late.
- **Urgency (D7)**: `interruptionLevelFor(importance, category, on)`: important → `time-sensitive` (importance wins),
  offers/news → `passive`, else `active`; never `critical`. `time-sensitive` only when `APPLE_TEAM_ID` is a real id
  (`isAppleTeamId`; SSM holds `off` until then). Android unchanged (111's channels, now pinned).
- ⚠ **REAL-WORLD IDENTIFIERS**: Terraform `android_app_cert_sha256` and `apple_team_id` have **no default** (`plan` fails
  until `<env>.tfvars` says them); dev.tfvars says `[]` / `""` = off on purpose. The app's `WEB_SITE_HOST`
  (`secrets.properties`) is optional: empty claims no links. New `infra/envs/dev/app-links.tf`.
- **Verified**: edge-api units 3,046; containers notifications 50 (badge 6), customer 53, shared 302 (notify +1 badge
  case); shared-types (link fixtures 40); customer-web 749 + build (both well-known routes static) + depcruise; customer
  app host tests 514/515 + Android and iOS Kotlin compile (the full Xcode build was skipped - it stalled resolving Swift packages - so the one-line `onContinueUserActivity` in `iOSApp.swift` is not compiled yet; it is switched off anyway); driver app host tests + both compiles; mobile-guard,
  driver-guard; `terraform validate`. **Failures not caused by 116** (each seen in 115 too): shared `shopper-handler` 070,
  consignment P6, app `UnitPriceWordsTest`, shared-types package-status (099), `check-no-telemetry-pii.sh` (the drain's
  `email` channel name).
- **Defects found walking it on Android (2026-11-12), both fixed**: (1) a link while the app was open stacked a SECOND
  `MainActivity`, and the one underneath (sharing the container) took the link - the visible screen stayed on Home;
  `MainActivity` is now `launchMode="singleTop"`. (2) `/search?q=…` opened the bare Search tab (109's router never passed
  the words) and every `SearchScreen` shared one ViewModel, so an "On sale" list left the Search tab filtered to sale;
  the router now pushes `Results(query = …)`, and each result list keys its own ViewModel (`stateKey`).
  (3) ⚠ **ONE PUSH ARRIVED OVER AND OVER (2026-11-13)**: the drain's batch transaction holds the Lambda pool's ONLY
  connection (`max: 1`), and the email sender read through `pooled` / `query()` inside it - every email waited 5 s, threw,
  and rolled the batch back AFTER its pushes had gone, so they were re-sent every minute with attempts still 0. Latent
  since the email loaders moved into the drain (053/109); exposed by 115's message emails. Fixed: every email read goes
  through the batch's own transaction (`BatchStore.db`), an email that throws is that email's retry (`emailSafely`),
  never the batch's, and `drain.test.ts` fails a `query(` or bare `pooled` in `email-sender.ts`.
- **iPhone switch-on**: `docs/observability-apple-blockers.md` "After paying", steps 6–7 (team id → apply → notifications
  + customer-web; Associated Domains and Time Sensitive capabilities).
- **Deploy order**: set `android_app_cert_sha256` (the app's signing key SHA-256; the dev debug key's from
  `./gradlew :androidApp:signingReport`) in `dev.tfvars`, `make apply ENV=dev` → `make db-up ENV=dev` →
  `make edge-deploy-all ENV=dev` (edge-shared changed; notifications carries the drain step) → customer-web → set
  `WEB_SITE_HOST` and build both apps. The walk: `specs/116-links-badges-urgency/quickstart.md`.

**115-messages-email-automation** - Messages That Do More ([spec](specs/115-messages-email-automation/spec.md)). 🔨 **BUILT
2026-11-12; NOT MIGRATED, DEPLOYED OR WALKED.** Notifications backlog E11 (email as a channel), E12 (triggered and repeating
messages) and E13 (the first name). Both consent wordings are DRAFTS awaiting the operator's approval.
- **Migration** `20261113090000_messages_email_automation.sql` (additive; goose up / down-to 20261112120000 / up on local
  Postgres): email choice rows for offers/news; consent `channel` (`notifications` | `email`) and `message_id`;
  `marketing_consent_current` reads notification answers only, new `marketing_email_consent_current`;
  `notification_delivery_not_before_ck` widened to email; `customer.email_unsubscribe_token` (UNIQUE, 43 chars);
  `message.email` / `name_fallback` / `automation_id` + `message_title_name_check`; tables `message_automation`, `_run`,
  `_recipient`, `_event` (revoked from `effy_shopper`).
- **Email (US1)**: a message may also go by email (customers only) through `notify()` and the drain (email-kit template
  `message`). Offers and news by email need the category's yes AND the email switch, which is a recorded yes in Effy's email
  wording (`marketing-email-2026-11`, DRAFT). ⚠ **G1: THE LIMITS COUNT MARKETING MESSAGES, NOT PUSHES** (`promoSentSinceSql`) - over
  a limit push and email are both `capped`; a marketing email at night waits for 08:00 like the push. Suppressed addresses
  (bounced/complained) are `skipped` / `suppressed`. The report gains an email partition that adds up. Test sends also email
  (straight through email-kit, `Test: `). Customer settings (web + app) gain an Email switch under Offers and News, asking in the
  email wording first.
- **Unsubscribe (US2)**: two PUBLIC routes on `customer` - `POST /customer/v1/email-unsubscribe` (body, or RFC 8058 one-click
  `?t=&m=`) and `/undo` (7 days); one shape always, so a wrong token reveals nothing. Writes stay in `preferences.ts`
  (`unsubscribeFromEmail`, `undoEmailUnsubscribe`, `emailUnsubscribedCountSql` - 111's guard caught the report reading the
  consent table directly). customer-web `/email/unsubscribe` posts **from the browser after load** (mail scanners prefetch).
  Erasure clears the token and the automation recipient rows. The consent log says "by email", "from an email", "through the
  unsubscribe link", "with their mail program's unsubscribe button".
- **Automatic messages (US3/US4)**: six staff routes on `admin-messages` under `/admin/v1/messages/automations…` (the literal
  segment beats 112's `{id}`; `automations/routes.test.ts`). The runner is the first step of every `messages` pass
  (`notifications/src/messages/automations.ts`): a run becomes an ORDINARY message (status scheduled, sent the same minute by
  112's path). ⚠ **`notifications/src/messages/repository.ts` IS NOW THE SECOND CREATOR OF `public.message`** ("automatic runs",
  `messages.guard`). Triggers (offers/news to customers only): `not_ordered_days` at 07:00 Effy time, `cart_left_hours` hourly;
  once per occurrence (UNIQUE recipient key: the last paid order, plus the cart for a reminder - removing or refilling a line
  makes no new key); only moments at or after `activated_at`, which a changed trigger AND a resume reset (no backlog, nothing
  missed sent). The run's audience is the internal filter `automationRun` (parseAudience refuses it from staff). Repeats: day /
  week on days / month on 1–28 at a time; a run waits while the last is still sending, then advances to the first due time after
  now; past its end it finishes. Metrics `AutomationRuns`, `AutomationRecipients` (Effy/Notifications); no new alarm.
- **First name (US5)**: `{first name}` in the body only (never the title - DB CHECK too), stored as `{first name|fallback}`;
  filled at read (`fillFirstName`): inbox and email get the name (drivers/shop staff: the first word of their name), every push
  and the email preheader the fallback. No name in any row, log or metric.
- **back-office**: composer (Insert first name, fallback, email switch and preview); report email lines; Messages › Automatic
  messages (list, page with runs and pause/resume/end and activity `bo-automation`, editor with When). Tours AM, AE, AU new (107's
  inventory now 60; AE was not in the plan - the automatic editor is its own screen), ME raised to version 2.
- **Gateways**: shared 187 → 189/300; staff 234 → **240/300 (80%)**. ⚠ 112's plan - a third gateway (constitution amendment)
  before about 255 - is now close: the next feature adding staff routes should do it first.
- **Verified**: shared notification containers (email 7, unsubscribe 5, audience 10, all), notifications containers 44 (automations
  10, first name 4), customer containers 52 (erasure 7), orders notification-settings 5, admin messages routes 18; every edge
  unit suite (3,023); shared-types, email-kit 92, legal-content; back-office 455 + build; customer-web 745 + build + depcruise;
  customer app host tests (505/506) and the driver fixture. Defects caught while building: the shared word check refused an
  offer DRAFT not naming Effy (112 allows it until send) - fixed with a `draft` option; a flaky consent-log test (two rows, one
  timestamp). **Failures not caused by 115** (each checked): shared `shopper-handler` 070 (local role limits), consignment P6 and
  orders S4 (a "—" vs "-" in wording), admin pricing/courier-services/promotions (local stub has no `DB_HOST` for pooled queries),
  app `UnitPriceWordsTest`, `check-no-telemetry-pii.sh` (the drain's `email` channel name - same three hits on HEAD), shared-types
  package-status (099).
- **Before a real offer goes out**: the operator approves `src/consent/marketing.json`'s 111 wording and `marketing-email.json`
  (115), and sets `/effy/<env>/mail/postal_address` (shown in the marketing footer; empty today).
- **Deploy order**: approve both wordings → `make db-up ENV=dev` → `make edge-deploy SERVICE=notifications ENV=dev` (the drain
  must know message emails before anything writes one) → `make edge-deploy-all ENV=dev` (edge-shared changed: customer,
  admin-messages and orders carry the new routes) → back-office, customer-web → the customer app. The walk: `specs/115-messages-email-automation/quickstart.md`.

**114-checkout-stock-holds** - Hold Stock at Checkout ([spec](specs/114-checkout-stock-holds/spec.md)). 🔨 **BUILT 2026-11-12;
NOT MIGRATED, APPLIED, DEPLOYED OR WALKED.** Pressing Pay holds the counted sizes in the order for the hold time, so two shoppers
can never both buy the last unit (closes 054's accepted residual oversell window, candidate register item 16).
- **Migration** `20261112120000_checkout_stock_holds.sql` (additive; real goose up / down-to 20261112090000 / up on local
  Postgres): table `stock_hold` (order, size, customer, quantity, `held_until`; PK (order, size)); `housekeeping_settings.stock_hold_min`
  (default 15, CHECK 5–60).
- ⚠ **A HOLD COUNTS ONLY WHILE `held_until > now()`** - nothing sweeps it. Rows are DELETED when the order ends (paid →
  `consumeStockHolds`, abandoned/failed → `releaseStockHolds`, both in `finalize.ts`) or replaced by the next Pay. ONE writer:
  `@effy/edge-shared/stock` `holds.ts` (`holds.guard.test.ts`). A hold never changes `stock_on_hand`.
- ⚠ **LEFT TO SELL = SHELF − OTHER CUSTOMERS' LIVE HOLDS**, written once: `stockHeldSql(v, exceptCustomer?)` in
  `lib/availability.ts`; `variantPurchasableSql` / `productAvailableSql` / `variantAvailabilityColumns` / `purchasable` /
  `outOfStock` / `leftToSell` all take it. "Own" is the CUSTOMER, never the order (a shopper can briefly have two unpaid orders).
  Listings pass no customer. `availability.guard` now also fails a hand-written `stock_on_hand` comparison in shopper code -
  it caught the cart, and saved items had a second definition (both moved onto the rule).
- ⚠ **BEHAVIOUR CHANGE: THE INTENT CARRIES `shownLines` (REQUIRED)** - the payable lines the client showed. Any difference,
  before writing or under the size locks, is 409 `stock_changed` (`STOCK_CHANGED_MESSAGE`, Kotlin twin pinned to
  `checkout-words.fixtures.json`); nothing charged, the order's holds released. Before 114 checkout silently charged for
  whatever was left. **The stock is held LAST** (after promotions, points, the window, billing), and any error after it
  releases it - except `PaymentInProgressError` (a payment that did start keeps its stock).
- **Finalize**: the shortfall and the shelf deduction use left = shelf − other customers' live holds, so a payment that
  outran its hold takes nothing another shopper holds in time (SC-002); `StockHoldLate{outcome}` (short = today's short-order
  path). Metrics `StockHolds`, `StockHoldsEnded`, `StockHoldLate` in `Effy/Commerce` (`MONEY_METRIC_NAMESPACE`) whichever
  service ends the hold; alarm `StockHoldLateShort` (≥ 3 a day) in `infra/envs/dev/stock-holds.tf`.
- **Live**: after commit, `announceStockChange` → shop `stock` + `ops` `stock` (the intent route, `abandonOrder`, failed orders,
  finalize). The intent route left `change-map.guard`'s SILENT list. shop-web `stock` now refreshes the product page;
  back-office maps `stock` → products and shop stock.
- **Operators**: `ProductStockDTO.held` / `leftToSell` (built only by `stockState()`; inventory, shop product page,
  Availability), `BackOfficeVariantDTO.stockHeld` (catalog). Consoles show "2 in checkouts · 3 left to sell" under the shelf
  count (`heldStockWords`, shared-types; web-kit product page sizes and shop Availability). Low/out stay on the shelf (FR-018).
  back-office Shop › Stock is a low-stock list and is unchanged. shop-web `VariantsSection.tsx` is dead code (nothing imports it).
- **Hold time**: Settings › Clean-ups gains "Stock at checkout" (admins; 5–60 min) on 113's route (`stockHoldMinutes`, at least
  one field per PUT; a change row per field); activity words; tour HK version 2 (step 4, in 107's inventory). **No new routes**
  (staff gateway 234/300).
- **Clients**: customer-web sends `shownLines(mirror lines)` and on 409 adopts the returned cart; the customer app's
  `PlaceOrder.shownLines` (`shownLinesOf` over the cart store), `StockChanged`, ViewModel re-reads the cart and quote.
- **Verified**: holds container 12/12 (SC-001: 20 racing for 5 → exactly 5), commerce checkout container 74/74 then 108/109
  in the full run, orders housekeeping 5/5, inventory/storefront/customer container all pass; every backend service typechecks
  and its unit suite passes; back-office 445, shop-web 533, customer-web 740, web-kit 259; three builds and depcruise clean;
  app host tests 501/502 + Android and iOS compile. **Failures not caused by 114** (each checked): commerce 094 "changed
  promotion refused" (passes alone, fails only in the full run), consignment P6, orders S4, catalog 103 "page past the end"
  (fails with 114's catalog changes reverted), shop Availability 103 paging (fixture breaks `product_option_value_position_check`),
  shop insights time-to-ready, app `UnitPriceWordsTest`, `check-no-telemetry-pii.sh` (the notifications worker's `email`).
- **Docs**: ORDER-FLOW-GAPS (054 A6 closed), the candidate register (#4, #6, #16 done + a staleness note), customer
  capabilities (Notifications row), Apple blockers (D7's time-sensitive step) - notifications backlog F5 done. F8 left open.
- **Deploy order**: `make db-up ENV=dev` → `make apply ENV=dev` → `SERVICE=commerce`, `SERVICE=orders`, `make edge-deploy-all` →
  customer-web **together with commerce** (`shownLines` is required: an older client is refused at Pay with 422) → back-office,
  shop-web → the customer app. The walk: `specs/114-checkout-stock-holds/quickstart.md`.

**113-data-lifecycle** - Data Lifecycle ([spec](specs/113-data-lifecycle/spec.md)). ✅ **SIGNED OFF 2026-11-12: APPLIED, MIGRATED AND
DEPLOYED TO DEV; WALK NOT RECORDED.** Three clean-ups that run by themselves, a back-office page to watch them, and the rules
for what a deleted customer leaves behind (candidate register items 2 and 3, notifications backlog A9).
- **Migration** `20261112090000_data_lifecycle.sql` (additive; real goose up / down-to 20261111090000 / up on local Postgres):
  order status `abandoned` + `order_unpaid_idx`; refund kind `unplaced` / reason `order_abandoned`; customer `erased`, nullable
  `email`, `erased_at`, `matches_erased_barred_on` (+ CHECKs); closure `erased_at` + `closure_due_idx`; new
  `erased_barred_fingerprint`, `housekeeping_run` (append-only, one writer `recordRun`), `housekeeping_settings` (+ `_change`).
- **Unpaid orders** (commerce `unpaidOrders`, every 15 minutes): closes orders awaiting payment past the abandon time (default 24 h,
  admin 1 h-7 d) through ONE entry point, `abandonOrder` (`@effy/edge-shared/payments`): the payment is cancelled at the provider
  first, then `finalizeAbandoned` frees points, promotion uses and the delivery place; a payment that went through is placed; one
  in progress or a provider that can't be asked is left for the next run. "Placed" is defined once: `PLACED_ORDER_SQL`
  (`placed_at IS NOT NULL`), five readers switched, `placed-order.guard`.
- ⚠ **DEFECT FOUND AND FIXED**: a declined card marked the order `failed` at once (webhook `payment_failed`), so a retry that then
  succeeded on the same screen was **charged with no order placed**. A decline now only marks the payment `failed`; the order
  stays awaiting payment. A success for an order already ended (`abandoned`/`failed`) is refunded in full (`refundUnplaced`,
  kind `unplaced`, keyed on the intent; alarm `UnplacedPaymentRefunded`). The storefront's completion page treats a declined
  payment as "not completed" instead of waiting.
- **Erasure** (customer `accountErasure`, hourly, 25 a run): provider customer deleted (`gateway.deleteCustomer`), Cognito user
  deleted (`AdminDeleteUser`), then one transaction (`customer/src/erasure/repository.ts`): points forfeited first; personal tables
  deleted; **no order deleted** (RESTRICT children: promotion uses, refunds, points entries) - every finished or never-paid order
  stripped to suburb/postcode, notes and refund-request messages removed, delivery-proof notes removed, courier label keys cleared
  through `clearLabelsForErasure` (consignment.ts, the one writer) and the files deleted after commit; an order still on its way
  keeps its address until `scrubFinishedOrders` on a later run; tax invoices kept as issued; deliverability audit entries scrubbed;
  a tombstone customer row; HMAC fingerprints of email/phone for a barred account only (key in Secrets Manager, seeded by hand).
  A failing step leaves the account `closing` and the run `partial`; alarm after three failing runs. Known accepted window: Cognito
  deleted but DB step failed → the email can't re-register for up to an hour.
- **Closure**: an unpaid order no longer blocks (034 FR-042 amendment 3) - closing abandons it, refusing with
  `payment-in-progress` only if its payment is going through (the customer service never settles a payment). Restore refused once
  `erase_after` has passed (`closure-final`). `ClosureBlockerDTO` lost `order_awaiting_payment` and `resolvableByShopper` (both
  clients updated). "What we keep" moved to `customer/src/closure/retained.ts`; the security line rewritten to say exactly what is
  kept. Every line of the deletion screen checked against the built erasure (034 SC-010).
- **Phone registrations**: the notifications purge removes registrations unconfirmed for 270 days (`pruneRegistrations`, its own
  run) and runs older than 400 days (`purgeRuns`). shop-web re-confirms on open (`useConfirmRegistration`); both apps already
  re-register on start (customer pinned by a SessionManager test; driver read, no host test - it needs the whole container).
- **Staff**: back-office Settings › Business › **Clean-ups** (`/settings/housekeeping`, every role reads, admins edit the abandon
  time; StaticTable, activity drawer `bo-housekeeping`, tour HK, skeleton, live kind `housekeeping`); "Deleted customer" on orders of
  an erased customer (no link, no email); "Being deleted: erased on {date}" and the barred-match note on the customer page. Three
  routes in `orders`: staff gateway **231 → 234/300 (78%)**.
- **Infra** (`make apply`): `housekeeping.tf` (fingerprint-key secret + SSM ARN, staleness alarms 1 h / 2 h / 26 h on
  `HousekeepingRan`, erasure-retried, unplaced-refund), `background-functions.tf` (`unpaid-orders`, `account-erasure`).
- **Verified**: every service `tsc` and vitest (shared 1,092; commerce 249; customer 187; orders 31; notifications 65; all others
  green); container suites on local Postgres - shared 279/281, commerce 102/103, customer 51/51 (erasure full-database scan finds
  only the issued tax invoice), notifications 30/30, orders 97/98, admin 73/90. Failures not caused by 113: consignment P6, orders
  S4, admin 077 pricing + 080 courier services (`DB_HOST is not set` and one validation status; no file they read changed), and
  commerce "094 - the cart's promotions … a changed promotion refused" (fails with 113's promotions change reverted; the step under
  test - the quote refusing an ended promotion - is untouched; not re-run at HEAD: no offline install). back-office 443, shop-web
  532, customer-web 738 + builds + depcruise; design-system guards; no-refresh-timers; customer app 497/498 (`UnitPriceWordsTest`,
  pre-existing) + Android/iOS builds; driver app host tests + Android/iOS builds; mobile and driver guards.
- **Open**: seed the fingerprint key (`aws secretsmanager put-secret-value --profile ef --region ap-southeast-2 --secret-id
  effy-dev-erasure-fingerprint-key --secret-string "{\"key\":\"$(openssl rand -hex 32)\"}"`); deploy in quickstart order:
  `make apply ENV=dev` → `make db-up ENV=dev` → `SERVICE=commerce` → `SERVICE=customer` → `SERVICE=notifications` →
  `SERVICE=orders` → `make edge-deploy-all ENV=dev` → back-office, shop-web, customer-web → customer app; then the quickstart walk.

**112-backoffice-messages** - Back-Office Messages ([spec](specs/112-backoffice-messages/spec.md)). ✅ **SIGNED OFF 2026-11-11:
APPLIED, MIGRATED AND DEPLOYED TO DEV (operator); THE QUICKSTART WALK WAS NOT RECORDED.** Spec 4 of the notifications programme (backlog E1–E8, E10; E9 dropped by decision 5;
E11–E13 later). Staff write a message once, choose who gets it from fixed filters, preview it, send it now or later, and read
what happened. Kinds: announcement (drivers, shops), important (anyone; pinned), offer and news (customers who said yes), direct
(one person or one shop's staff; customer support may send it).
- **Migration** `20261111090000_backoffice_messages.sql` (additive; real goose up / down-to 20261110090000 / up on a fresh
  database, clean): `message` (kind, words, picture key, push, status, send/end/sent times, the sending cursor, version),
  `message_audience` (filter jsonb, destination, matched count, frozen report), append-only `message_event`;
  `notification.message_id` + `image_url`; three types `customer_message` / `driver_message` / `shop_message` (CHECK: a
  message type is never `source = 'system'`); `notification_message_idx`; `notification_settings.max_recipients_per_message`
  (default 20,000).
- **One writer, unchanged rules.** `notify()` gained a `message` input (words, category, importance, destination, picture,
  message id) for the three message types only, so 111's consent, choices, limits and night hold apply to messages without a
  second copy. The kinds and their filing are `MESSAGE_KINDS` in `@effy/shared-types` `messages.ts`, held to the migration
  CHECKs and 111's policy by `messages.test.ts`.
- **Audiences** are fixed SQL fragments in `@effy/edge-shared/notifications` `messages/audience.ts` (customers: people,
  postcodes, coverage groups, ordered in N days, never ordered, has points, uses the app; drivers: on duty, work today,
  collection/delivery today, clearance, people; shops: chosen shops, managers only). The live count and the sender use the same
  fragments. ⚠ `ON_DUTY_EXISTS` moved from fleet to `shared/src/lib/driver-duty.ts` (one copy).
- **Sending** is a new route-less `messages` function in `notifications` (every minute): due messages start (or are `not_sent`
  over the largest-message limit), sending ones are written 1,000 people a page, ONE transaction per page with the cursor, so a
  crash or a stop never repeats or skips anyone; withdrawn messages are announced to open inboxes. 20,000 recipients wrote in
  about 1 s locally. The notifications stack gained `LIVE_*`, `MEDIA_PUBLIC_BASE_URL` and `appsync:EventPublish`.
- **Withdraw** ends every recipient's item (`expires_at = now()`, `messages/withdraw.ts`, added to 109's writer guard); the
  drain's existing expiry stops queued and night-held pushes.
- **Report** counted from the rows (`messages/report.ts`, shared); the purge freezes it 29 days after sending, before deliveries
  go, and removes an erased customer's id from every message they were chosen for.
- **Routes**: new stack `admin-messages` (`admin/serverless.messages.yml`, Makefile, placement table), 13 staff routes. ⚠ **Staff
  gateway 218 → 231/300 (77%) - past the 75% warning**; the decision it asks for is in research R2 and
  `docs/api/path-assignment.md` (third gateway for `catalog` + `inventory-staff`, after an amendment, before ~255). The orders
  settings PUT gained `maxRecipientsPerMessage` (admin only, 403 for a manager's change).
- **Back-office**: People › Messages (list), the composer with lock-screen/inbox previews, audience builder with live count,
  destination picker (108's `LinkPicker` moved to `components/link-picker/`), picture upload, Send to me, the send sheet
  (schedule, typed count for all customers); the message page (report table, stop/cancel/withdraw, duplicate, activity);
  Send message + Messages received on customer, driver and shop pages; Largest message on Notification limits. Tours ML, ME,
  MS new, CN → v2 (107 inventory: 56 tours, 312 steps). Live kind `messages` (ops; Kotlin `LiveKind` too).
- **Inboxes**: `InboxItemDTO.imageUrl`; a message opens its detail with the picture on all four surfaces (customer app and
  website, driver app, shop console); the push carries the picture on Android and to the shop console's service worker.
- **Terraform**: a failure alarm for the `messages` worker (`background-functions.tf`), required by the background-alarms guard.
- **Verified**: tsc in all 15 services; edge-shared 1,080 unit; containers - shared 265/266, admin 74/90, notifications 28/28,
  orders 93/94; admin 186, notifications 65, orders, fleet, customer, driver, shop unit; back-office 438 + build, shop-web 529 +
  build, customer-web 737 + build + depcruise; shared-types 440/441; customer app 495/496 host tests + Android + iOS; driver app
  host tests + Android + iOS; mobile and driver guards; design-system token guards; no-timer check. Failures that predate this,
  none in 112's files: consignment P6, orders S4, shared-types package-status (073), customer `UnitPriceWordsTest`; admin 077
  pricing container suite (16, "DB_HOST is not set" - the suite reaches the real pool; no file it reads changed here, not
  re-run at HEAD to prove it).
- **Deployed 2026-11-11** (checked read-only: dev at goose `20261111090000`, `effy-edge-admin-messages-dev-*` and
  `effy-edge-notifications-dev-messages` live, alarm `effy-dev-background-message-sender-errors` present; no message sent yet).
- **Open**: the quickstart walk (it also covers 111's marketing steps); the 111 consent wording is live as a DRAFT and must be
  approved before the first real offer or news message.

**111-notification-preferences** - Notification Preferences & Marketing Consent ([spec](specs/111-notification-preferences/spec.md)). ✅ **SIGNED OFF
2026-11-11 WITH 112: MIGRATED AND DEPLOYED TO DEV (operator); NOT WALKED; CONSENT WORDING (`marketing-2026-11`) IS LIVE AS A DRAFT
AND AWAITS OPERATOR APPROVAL.** Spec 3 of the notifications programme
(backlog D1–D6, D8–D10; D7 iOS interruption levels deferred until the Apple account is paid). Customers choose what Effy sends and
how; offers and news reach only those who said yes, in Effy's words, with the yes recorded.
- **Migration** `20261110090000_notification_preferences.sql` (additive; checked with real goose up / down-to / up):
  `customer_notification_choice` (changeable categories only - the CHECK refuses a row for important/support),
  `customer_marketing_consent` (append-only: UPDATE/DELETE revoked from `effy_shopper`) + view `marketing_consent_current` (the one
  reader of "is it yes now"), `notification_settings` (singleton limits 1/day, 3/week) + `notification_settings_change`,
  `notification_delivery.not_before` (push only) and statuses `skipped` / `capped`, partial index `notification_marketing_idx`.
- **The policy is code, declared once**: `@effy/shared-types` `notification-categories.ts` (required, marketing, defaults, changeable
  channels, Android channel, words) + fixture, Kotlin twins in both apps; `notification-categories.test.ts` holds TS ↔ fixture ↔
  Kotlin ↔ migration CHECKs; the catalogue test fails a type whose category its audience does not declare.
- ⚠ **THE RULES LIVE IN `notify()` (the one writer), in the same statement**: marketing without a current yes → NO ROW AT ALL (no
  inbox, push or email); a channel turned off → delivery `skipped`; a marketing push over either limit → `capped` (a marketing send
  takes `pg_advisory_xact_lock` first, so two campaigns can't both pass a limit - proven with 3 concurrent sends); a marketing push in
  [21:00, 08:00) Effy time → `pending` with `not_before` = next 08:00 (the inbox item at once); a promotion whose words lack "Effy"
  throws. No call site changed; optional third arg `{ now, entry }` is a test seam only. One SQL definition
  (`channelAllowedSql` over a VALUES list built from the policy) is used by notify and by the drain.
- **Drain**: claims only `not_before <= now()`; a held marketing push is judged again on release (`allowed`; consent withdrawn
  overnight → `skipped`); `pendingStats` ignores held rows and ages from `not_before` (no 22:15 page). FCM message names
  `android.notification.channelId` from the category. **Purge** erases choices and consent with an erased customer.
- **Routes**: `GET/PATCH /customer/v1/notification-preferences` (factory in edge-shared `preferences-handlers.ts`; shared gateway
  185 → **187/300**). `askForOffers` = never answered AND has an order (not `failed`) - the confirmation screen is the gate, so a
  webhook still settling doesn't miss the moment. PATCH all-or-nothing; `400 category_required`, `400 invalid_preferences_change`,
  `409 consent_wording_changed`. Orders service (staff 213 → **218/300**): notification settings GET/PUT (admin+manager, every
  field change logged) + activity, a customer's preferences (read only - NO staff write exists) and consent activity. Activity logs
  `bo-notification-settings` / `bo-customer-consent` (104's guard list updated). Settings PUT is SILENT in change-map.
- **Wording**: `@effy/legal-content` `src/consent/marketing.json` (version `marketing-2026-11`), generated to
  `src/generated/consent.ts` (export `@effy/legal-content/consent`) and the app's `MarketingConsent.kt`, drift-checked by legal:check;
  privacy policy **v2** (Marketing section; v1 superseded). ⚠ **DRAFTS** (research.md R9) - approve or edit before deploy (text only).
- **Customer app**: Account → Notification settings (+ the inbox's settings row now opens it): switches per category/channel,
  Offers/News as a consent switch with a push sub-switch, fixed rows with the reason, a phone-off notice (`rememberTurnOnNotifications`
  ported from the driver app); the offers ask as an `EffySheet` on the checkout receipt only (closing = Not now; the phone permission
  is asked only after a recorded yes); offer/news inbox items open their detail with "See offer" and "Stop offers like this" (+ Undo).
  New route `NotificationSettings` (route count 37 → 38). Android: four channels (orders, points, offers_news, important), old
  `customer_order_updates` deleted, manifest default `orders`, foreground pushes use the message's channel.
- **Customer website**: `/account/notifications/settings` (+ account sidebar, inbox header link), `app/api/notification-preferences`
  proxy (always `surface: web`), the ask as an inline panel on `checkout/complete` (first-load rule holds), stop/undo in the inbox
  dialog. **Driver app**: Account › "What you're told about" (three fixed rows); channels work / announcements / important.
  **Shop console**: Settings › Notifications › "Always in your inbox" (five fixed rows); tour NS **v2** (106 inventory updated).
  **Back-office**: Settings › Checkout › Notification limits (`/settings/notifications`, tour CN, 107 inventory → 53 tours); the
  customer page has a Notifications panel and "Consent history" in More (the page's ONE drawer switches between points and consent).
- **Verified**: shared-types (policy 11), edge-shared 1065 + containers (preferences 27: the rules table, limits, concurrency,
  quiet hours, refusals, history, the ask; notify/inbox suites unchanged), notifications 64 + containers 15 (held/released/
  re-judged, purge erasure), orders + containers (limits, consent log), every service's unit tests and tsc; container suites
  driver 148, fleet 168, commerce 96; shop-web 527 + build; back-office 435 + build; customer-web 736 + build + depcruise; customer
  app 75 classes / 492 tests + Android + iOS compile; driver app 37 classes / 170 tests + Android + iOS compile; mobile, driver,
  timer and token guards; legal:check; gateway capacity 187 / 218. Failures that predate this, none in 111's files: shared-types
  `package-status.guard`, customer `UnitPriceWordsTest`, consignment P6, orders S4, address-note CHECK (local SQL_ASCII), shop
  Availability + catalog imports/products paging (103), shopper-handler (cluster role). The notifications 20,000-delivery timing
  test failed once under load and passed on re-run.
- **Walk**: quickstart §1–§5, §8–§9 now; the marketing sends (consent, cap, quiet hours, stop) are proved by container tests and
  walked in spec 4 with the first real offer (no offer/news type exists yet).
- **Deploy order (operator)**: approve the wording → `make db-up ENV=dev` → `make edge-deploy ENV=dev SERVICE=notifications` (the
  drain must know `not_before` before anything writes one) → `make edge-deploy-all ENV=dev` → shop-web, back-office and customer-web
  pipelines → both apps. No Terraform change.

**110-notification-inboxes** - Notification Inboxes ([spec](specs/110-notification-inboxes/spec.md)). 🚀 **BUILT 2026-11-08; MIGRATED AND
DEPLOYED TO DEV 2026-11-08 (operator-reported), NOT WALKED.** Spec 2 of the notifications programme (backlog C1–C7, A7, F2, F6, F7, F9). Every audience can now
see what it was told: the customer app and website, the driver app and the shop console each have an inbox with a live bell.
- **Migration** `20261109090000_notification_inbox.sql` (additive): `notification.pinned_until` (+ CHECK only an important one is
  pinned), type `driver_runs_today` (24 types), `notification_unseen_idx` (the bell and the app-icon badge read only unseen rows).
- **Server**: `@effy/edge-shared/notifications` `inbox.ts` (list, unseen count, seen, read-all, archive/undo) behind ONE factory
  `makeInboxHandlers(audience)`; five routes per audience in `customer`/`driver`/`shop` (shared gateway 170 → **185/300**). Keyset
  paging on `(created_at, id)`; pinned items come back apart (`pinned[]`, first page only) so a cursor stays exact (1,000 paged,
  none lost or repeated). ⚠ **Cut-offs (`before`) are the ISO STRING with microseconds** - a JS `Date` drops them and the newest
  item shown was left unseen (caught by a container test). `endsLabel` ("Ends Sun") only for offers/news/announcements/important.
- **Live kind `inbox`** (+ Kotlin `LiveKind.INBOX`). ⚠ **Announced AFTER COMMIT by `notify()` itself** through a new
  `afterCommit(tx, fn)` in `lib/db` (`withTransaction` / `transactorFor` run the queue after COMMIT, drop it on ROLLBACK; outside a
  transaction it runs at once) - no notify call site changed. Customer → own channel; driver → own; shop → the SHOP's channel (each
  operator re-reads their own). `announce-inbox.ts` is a named builder in `customer-announce.guard`. Not alarmed (`live_kinds` holds
  10; `live.contract.test.ts` lists it as unwatched with the reason).
- **Writers**: `notifications.guard` allows `UPDATE public.notification` in `read.ts` and `inbox.ts` only (proven by breaking it).
- **Out for delivery** (operator decision 4): `driver/src/work/load.ts`, Effy orders on the loaded drops, scope = order id → once per
  order. **Points expiring** now push + email. **Catch-up notice** (`driver/src/devices/catch-up.ts`, from `POST /driver/v1/devices`):
  a `run_assigned` today whose push ended `no_device` + runs still theirs today → one pinned "You have N runs today", inbox only,
  once per Effy day.
- **Push badge**: the drain's claim counts each recipient's unseen rows → APNs `aps.badge` / Android `notificationCount` (not web).
  Apps clear it on opening the inbox (`rememberClearAppBadge`); the installed console uses the Badging API. iOS waits on the paid
  Apple account.
- **Customer app**: `features/notifications` (repository, `InboxViewModel`, `InboxScreen`, detail `EffySheet`); the header bell in
  every bar shows the count (`LocalInboxCount` from `InboxBadge`); new kit `EffySwipeRow`; a guest's bell goes through sign-in to the
  inbox; the old empty `NotificationsScreen` is deleted. **Driver app**: `features/inbox`, bell on Today, `InboxRoute` (serializer
  registered). **Shop console**: `NotificationBell` in the header (right Drawer, latest 20) and `/notifications` (filters in the
  address, tour NF - words also in 106's Tour Inventory; 19 tours). **Customer website**: bell in the streamed user island (guests
  load none of it), `/account/notifications` (server first page + `LiveRefresh`), `app/api/notifications/*` proxies, account links.
- **Shared**: `notification-inbox.ts` (DTOs, `INBOX_CATEGORIES` + fixtures with Kotlin twins, `groupInboxByDay`,
  `inboxTimeLabel`), `customerWebPathFor` (+ `webPath` in the destinations fixtures). Six Lucide drawables added to the apps.
- **Verified**: shared-types 420, edge-shared 1056, every service's unit tests and tsc; container tests (inbox 13, notify, afterCommit
  4, live routing 3, catch-up 6, load 23, delivery repository 11, points expiry 5, and every service's full suite); shop-web 527 +
  build; customer-web 727 + build + depcruise; customer app 70/71 test classes (the 71st, `UnitPriceWordsTest`, failed before) +
  Android + iOS compile; driver app all tests + Android + iOS compile; mobile, driver, timer, token and delivery-word guards.
  Failures that predate this or come from the local test cluster, none touching 110's files: shared-types
  `package-status.guard` (099), customer `UnitPriceWordsTest`, shared consignment P6 and orders status S4 (em dash vs
  hyphen), catalog imports/products list and shop Availability paging (103), customer address note CHECK (the local
  cluster's SQL_ASCII encoding counts bytes), shopper-handler (cluster-wide role on a re-run).
- **Deploy order (operator)**: `make db-up ENV=dev` → `make edge-deploy ENV=dev SERVICE=notifications` → `make edge-deploy-all ENV=dev`
  → shop-web and customer-web pipelines → both apps. No Terraform change. Then walk `specs/110-notification-inboxes/quickstart.md`.

**109-notification-record** - Notification Record & Destinations ([spec](specs/109-notification-record/spec.md)). 🔨 **BUILT
2026-11-07; STAGES A AND B MIGRATED AND DEPLOYED TO DEV 2026-11-08 (operator-reported), NOT WALKED.** ⚠ Stage B's first `db-up` failed: goose split the migration's `DO $$` block at its first `;` (no `StatementBegin`/`StatementEnd`); nothing applied, fixed, and the whole chain checked with real goose up/down/up before the re-run. Spec 1 of the notifications programme ([docs/notifications-backlog.md](docs/notifications-backlog.md),
Epic A + B1–B6, F1, F3, F4). Every notification is now one lasting record per person, and a tap opens the screen it is about.
- **Migration** `20261107090000_notification_record.sql` (Stage A, additive): `public.notification` (one per person per event: words
  as sent, category, importance, `destination` jsonb, entity, seen/read/archived/expiry, `dedupe_key`) and `public.notification_delivery`
  (one per channel: `pending|sent|no_device|muted|failed|expired`, `priority` 0 immediate / 1 bulk). ⚠ **`notification_request` STAYS
  until Stage B** (task T059): its writers ran in payment and delivery transactions in eight services, so dropping it with the deploy
  still running would fail payments. The worker drains it (`worker/legacy/`, unchanged) and the purge clears it after 30 days.
- ⚠ **ONE WRITER**: `@effy/edge-shared/notifications` `notify()` (new export `./notifications`), in the change's own transaction; a repeat
  writes no notification and no delivery. All ten call sites moved (finalize, order-completion, points ledger + warnings, override,
  consignment, shop fulfilments + attention, catalog review, fleet driver-push; `payments/outbox.ts` deleted).
  `notifications.guard.test.ts` holds who may insert, update and delete each table, and that nothing writes `notification_request`.
- **The catalogue moved** from the worker to `shared/src/notifications/catalogue.ts`: words, category, tag/group and each type's
  destination. The words are stored on the row and the drain sends the row's. `order_ready` now says "Your order is packed / It will be on
  its way to you soon." (no "handoff"; a test fails internal words in customer copy). `order_with_courier` / `order_delivery_changed` now
  open **the order** (the order id travels beside the consignment / move id).
- **Destinations** (`@effy/shared-types` `notification-destinations.ts`, pinned by `notification-destinations.fixtures.json`; Kotlin
  twins `core/push/Destination.kt` in both apps embed a copy the TS test compares): a closed list per audience, parsed leniently
  (unknown → home). Pushes carry `notificationId` + `destination`; `deepLink`, `webPath`, `entityId` are gone (no installed builds).
- **Read route** `POST /{customer|driver|shop}/v1/notifications/{id}/read` (one factory, shared gateway 167 → 170): owner + audience
  or 404, first read time kept. Exempted in `change-map.guard` (no screen shows it until spec 2's inbox) and the driver `open.guard`.
- **Apps**: customer `PushRouter` (every kind, on its tab's root) + `NotificationRepository`; driver `DriverShell` routes on
  `DriverDestination` (run → collection/delivery from Today, else Today = fallback). Signed in: open at once, read in the background.
  ⚠ **Signed out: held in memory only, then the server is asked first** (`verifiedDestinationOf`) - another person on the same phone sees
  nothing. The driver's `App` moves a signed-out tap to `pendingOpen`. The work runs in a coroutine scope, not the effect: the old driver
  effect cleared its key and then awaited `getToday()`, which recomposition cancelled - "open the run" (D4) may never have worked.
  Customer Order details on 404 → Orders + "That order isn't available." (a shell-wide snackbar); a checkout receipt still says
  "confirming" on 404.
- **Shop console**: the service worker builds the path from `destination` (`shopPathFor`); the id travels on the address
  (`?notification=…`), so it survives the sign-in redirect and a new window; `useNotificationNavigation` is now mounted at the root (a
  click on the sign-in page is no longer lost); `useNotificationRead` (app shell) records the read and goes home on 404. A grouped banner
  ("3 new orders") marks nothing read. Order / product pages that 404 go to their list with a toast (`useGoneFallback`).
- **Sending**: `sendEach` (≤500 per call), one transaction per batch (claim `FOR UPDATE OF d SKIP LOCKED` → send → record), immediate
  before bulk, batches until 15 s of the run remain; `NOTIF_BATCH_SIZE` 500. Expired deliveries are abandoned. Metrics
  `NotificationDeliveriesPending`, `NotificationOldestPendingSeconds`, `NotificationExpired`; alarm `notification_backlog_stale` (> 300 s
  for 3 min, missing data = breaching).
- **Purge** (`notifications` stack, `purge`, daily, + a background-function alarm): customers 180 d, staff 90 d, deliveries 30 d,
  legacy rows 30 d, and every notification of a customer whose closure passed `erase_after`. `closeAccount` deletes the customer's
  device tokens in the closure transaction.
- ⚠ **GAP FOUND, NOT FIXED HERE: nothing erases a closed customer account.** `customer_closure_request.erase_after` is stored and read by
  nobody; 109 clears only notifications and devices. Orders, addresses and the profile are not erased after the grace period.
- **Verified**: shared-types (55 destination cases) · edge-shared 1030 · notifications 72 (incl. the 20,000-in-10-runs simulation and
  the priority test) · container tests on local Postgres: notify/markRead 9, delivery repository 6, purge 4, closure 13, points ledger 12,
  planner 75, shop attention 13, driver completion + drops 50, orders arrival 10, catalog review/holds/effy/imports · all nine services
  typecheck and pass their unit suites · shop-web 521 + production build (sw.js) · both apps' host tests (customer: 461 of 462, the
  failure is `UnitPriceWordsTest`, which predates this change), Android debug + iOS simulator framework compile · mobile, driver,
  refresh-timer and delivery-word guards · gateway capacity 170/300. ⚠ Left alone, predate this change: shared-types
  `package-status.guard` (099), shared `consignment.container` P6 (em dash vs hyphen in "With the courier - lost"), catalog
  `imports/list` + `products/list` container tests (fixture sha check, list paging).
- **Not built** (recorded in tasks.md): the customer product fallback (no notification leads to a product yet); `fallback=true` is
  reported by the driver app only.
- **Deploy order (operator)**: `make db-up ENV=dev` → `make edge-deploy ENV=dev SERVICE=notifications` → `make edge-deploy-all ENV=dev`
  → `make apply ENV=dev` (alarms) → shop-web (push) → both apps. Done in dev 2026-11-08.
- **Stage B (T059, built 2026-11-08)**: `20261108090000_drop_notification_request.sql` drops the old outbox and **refuses while a row is
  pending**; `worker/legacy/`, the handler's legacy pass and the purge's legacy branch are deleted; the guard now fails any source that names
  `public.notification_request`. ⚠ **ORDER: `make edge-deploy ENV=dev SERVICE=notifications` FIRST, then `make db-up ENV=dev`** - the
  deployed Stage A worker reads the table every minute and would fail if it vanished first. Verified: shared 1030, notifications 60 unit +
  10 container tests, the migration's refusal, up and down on local Postgres.

**050 follow-up - Mobile push finished (iOS bridge, tap → screen, banner while open).** 🔨 **BUILT 2026-11-07; NOT DEPLOYED OR
WALKED. iOS DELIVERY WAITS ON THE PAID APPLE DEVELOPER ACCOUNT.** No spec: this is 050's recorded follow-up, written down since 050 in
[docs/observability-apple-blockers.md](docs/observability-apple-blockers.md) (now the build record, the Simulator test and the
after-paying checklist). No backend change - the worker and the dev FCM secret were already in place.
- **iOS, both apps**: `FirebaseMessaging` added to each `iosApp.xcodeproj` (hand-edited, `plutil` clean); `AppDelegate.swift` (via
  `@UIApplicationDelegateAdaptor`) hands Apple's token to Firebase, shows a banner while the app is open, reports taps;
  `SwiftPushBridge.swift` ↔ Kotlin `IosPushBridge` / `IosPushTokenProvider` replaces `NoOpPushTokenProvider` on iOS. Firebase's
  swizzling is OFF (`FirebaseAppDelegateProxyEnabled = NO`), so the wiring is explicit. `currentToken()` is bounded at 5s on iOS:
  sign-in awaits it, and with no APNs token Firebase's answer is not guaranteed to be prompt.
- ⚠ **THE PUSH ENTITLEMENT IS WRITTEN BUT NOT ATTACHED** (`iosApp/iosApp/iosApp.entitlements`; the switch is one commented
  `CODE_SIGN_ENTITLEMENTS` line in `Config.xcconfig`): a free (Personal Team) account refuses to sign an app that carries it, so
  attaching it now would stop every iOS build.
- ⚠ **The iOS bundle ids do not match Firebase's** (`…mobile.<app>-mobile$(TEAM_ID)` vs `com.effyshopping.<app>.mobile`); APNs
  delivers by bundle id, so the after-paying checklist sets them to Firebase's.
- **Customer tap → screen (new on both platforms)**: `OpenedNotification` + `pushDestination` read the worker's **deep link**, never the
  entity id - `order_with_courier` / `order_delivery_changed` carry a consignment / override id and a bare `effy://order`, so an id is
  never opened as an order. Order → Orders › that order; bare order → Orders; points → Account › Points; signed out → nothing.
  Android: `PushOpen` in `MainActivity` (create + `onNewIntent`) and a banner while open in `EffyFirebaseMessagingService` (copied from
  the driver app's). iOS: `IosPushOpen` holds a tap until the container exists (a tap can launch the app).
- **Driver**: iOS taps feed the existing `openedNotification` (DriverShell unchanged); the iOS permission screen now asks for
  notifications (`PermissionRequester.ios.kt`); "Notifications are off" works on iOS (`NotificationsSetting.ios.kt` - denied only, not
  "not asked yet").
- **Android, both apps**: the app's own channel ("Order updates" / "Work updates") is created at start and named as FCM's default, with
  the monochrome bell as the default icon, so a notification that arrives while the app is closed no longer lands in "Miscellaneous" with
  a white-square icon. The customer app gained `ic_stat_effy_notify` (the driver's).
- **Simulator samples**: `iosApp/push-samples/*.apns` + `send.sh` (`xcrun simctl push`, bundle id read from the xcconfig).
- **Verified**: both iOS apps build for the Simulator with `xcodebuild` (Swift + Firebase Messaging; ⚠ the driver app needs a named
  Simulator destination - `-sdk iphonesimulator` with a generic destination fails inside aws-sdk-swift's `SmithyCodegenCLI` plugin, not in
  our code), customer `:androidApp:compileDebugKotlin`, both apps' `:shared:compileKotlinIosSimulatorArm64`, driver
  `:androidApp:compileReleaseKotlin`, both apps' `:shared:testAndroidHostTest` (new `PushDestinationTest`, 4 cases),
  `scripts/mobile-guard.sh`, `scripts/driver-guard.sh`, `check-no-refresh-timers.sh`. The driver's debug-only `DesignGalleryActivity.kt` had
  stopped compiling against the app's models (096's bags, `ClassSummary` losing a count, `HubSplit`, the scan collect), which broke
  every driver DEBUG build and so `installDebug`; it was brought up to date. ⚠ Left alone, predates this change: the customer
  `UnitPriceWordsTest.saysEveryFixtureAmountInTheStorefrontsWords` (expected 17 fixtures, found 22).
- **Open**: walk it on an Android emulator (Google Play image) and the iOS Simulator; then the after-paying steps.

**108-information-banners** - Information Banners ([spec](specs/108-information-banners/spec.md)). 🔨 **BUILT 2026-11-06; NOT
MIGRATED, DEPLOYED OR WALKED.** A fifth promotion kind, `banner`, that says something to shoppers and carries no offer: words, pictures,
a skin, where a tap leads (search, the sale page, an aisle, a product), a schedule and display groups, exactly like an offer, and never
money.
- **Migration** `20261106090000_information_banners.sql`: kind `banner`; `trigger`, `value_type` and `applies_to` nullable;
  `link_kind` + `link_category_id` / `link_product_id` (FKs, ON DELETE SET NULL); `promotion_banner_shape_ck` (a banner has none of an
  offer's settings, an offer has all three columns) and `promotion_link_ck`; `promotion_value_chk` / `promotion_applies_to_chk` rewritten
  to pass a banner (⚠ the old value CHECK would have FAILED on a banner's NULL value type, so it could not be left alone). Up/down/up
  tested.
- **Never money**: `loadPromotions(automaticOnly)` says `p.kind <> 'banner'` outright, `toCandidate` throws on a banner, and the
  promotions guard holds both. Codes, chosen customers and figures answer 409 `not_an_offer` (one `assertPromotion`). A container test
  prices a basket with banners present exactly as without (SC-002).
- **Live values** (`@effy/edge-shared/promotions/live-values.ts`, the one parser/filler; the guard fails a service that spells a token):
  `{free_delivery_amount}` (active Effy plan's free-over, via `loadActivePlan`) and `{order_minimum}` (via `loadCartPolicy`), filled at
  read by `candidates.ts`, loaded only when a banner in the read names one. An empty value hides the banner (`hiddenBecause` →
  `live_value_missing`), never a blank. Refused in an offer's words; an unknown `{…}` is refused by name.
- **Contract**: `ShopperPromotionDTO.target` is `BannerTarget | null` (null = a banner whose aisle or product has gone → not tappable).
  The commerce Kotlin contract was regenerated: `PromotionKind.Banner`, and quicktype RENAMED `BannerTargetKind` → `TargetKind` (the app's
  mapper and its test follow). customer-web builds a banner's `href` from its target (`bannerHref`); a banner has no `/promotions/{id}`
  page (storefront answers 404).
- **Admin** (stack `admin-promotions`, staff gateway 212 → 213 / 300): `parseWrite` banner branch (every offer field refused by name,
  headline required, `kind` fixed: 409 `kind_fixed`); `GET /admin/v1/promotions/live-values`; list filter `kind=banner`; detail `link`;
  group detail/preview fill live values.
- **Back-office**: `BannerEditorScreen` (`/promotions/banners/new`; the edit route opens it for a banner) with `LinkPicker` and
  `LiveValueWords` (insert at the cursor, shows what each reads now, warns when the banner would be hidden, hints when a free-delivery
  amount is typed); list action **New information banner**; the detail page hides figures, codes and customers and warns when the
  target has gone. Tours: **BE** added and **PR** v2 (new step), spec 107's inventory 51 → 52.
- **Seed**: `make seed-banners ENV=dev` (`db/seeds/108_banners_dev.sql`): 11 banners in 15 places, every display group (a banner may
  sit in several, with a skin per place), on 095's skins plus nine new ones (green, night, warm sand, sky; each checked with
  `skinProblems` and `layoutFits`, and the seed refuses a skin that does not fit its group). Both live values used. Re-runnable; an
  aisle missing → search, with a NOTICE. ⚠ No surface reads the `cart` group yet (website: hero, side, between, offers, aisles menu;
  app: hero, between), so its two placements are stored but not shown.
- **Defects found on the first dev look (2026-11-06), fixed**: (1) a designed skin said "OFFER" / "View offer" on a banner - the skin
  words' "auto" knew only offers. `buttonWords` / `labelWords` (`@effy/shared-types/promotion-skins.ts`, Kotlin twin `PromoSkinRules`)
  take an optional banner: its own label (none → no label) and a button by target (`BANNER_BUTTON_WORDS`: Shop now, Shop the sale,
  View product, Start searching; a gone target → no button), pinned by `bannerWords` in `promotion-skins.fixtures.json` (copied into
  `PromoSkinFixture.kt`). The web renderer reads `kind`/`label`/`target` off the promotion, so back-office previews follow. (2) The Home
  hero slide sat short over an empty band with the controls at its foot when the side cards were taller: the carousel now fills its cell
  (`PromoCarousel` `h-full`). (3) The aisles menu's list ran under its footer with the full taxonomy: its grid row is now
  `minmax(0,1fr)` so each column scrolls. (4) A between-sections block of banners only is headed "From Effy", not "Offers" (website
  and app). Seed: compact skins beside the hero, Panels between sections, short-headline plain tiles in the aisles menu (13 banners).
  (5) Skins in one row were different heights (each keeps its content height inside a stretched grid cell): the Offers page and the
  between-sections row give a designed skin's `<li>` `flex`, as the side cards already did. The Offers page showing two of three was
  correct behaviour - dev's order minimum is $0, so the `{order_minimum}` banner was hidden (FR-011); the seed no longer uses it.
- **Verified**: edge-shared 1007, admin 179, storefront 165, commerce 249, back-office 431, customer-web 719 tests; promotion container
  tests (banners + uses) on a local Postgres; the app's `CatalogMappersTest` (host); the seed run twice and read through `groupPromotions`.
  ⚠ Pre-existing, not 108: admin `promotions.container.test.ts` "groups" fails locally (`isFull` uses the global pool, `DB_HOST` unset).
- **Operator steps**: `make db-up ENV=dev` → `make edge-deploy ENV=dev SERVICE=admin-promotions`, `SERVICE=storefront`, `SERVICE=commerce`
  → back-office and customer-web (push) → the customer app → `make seed-banners ENV=dev` → the walk in
  [quickstart.md](specs/108-information-banners/quickstart.md).

**Shop Today and Insights redesign 2** (not spec-first, like the other console redesigns; prototypes
`docs/reference-screens/Shop Today Redesign/index.html` and `…/Shop Insights Redesign/index.html`). 🔨 **BUILT 2026-11-05; NOT MIGRATED,
DEPLOYED OR WALKED.** Both pages now follow the back-office Overview: one sentence, what comes next, a ranked list, then the detail.
- **Today**: status sentence (`today/model.ts` `briefOf`, rose ground when orders missed a driver) and the next three things (drivers,
  courier pickups, the usual busiest hour); **Today's Effy drivers**, every collection run today on one clock (bar from its first order to
  the run, split Collected / Ready / Being picked / Not started; courier pickups row; read-out and table view); **Needs you** in three
  tiers (before the next driver · costing you sales · when you have time) with Start picking kept; Being picked now (who); Where today's
  orders are (nine words, Effy driver / Courier); Orders today (from Insights today, hourly chart); Selling today (stock left); Just
  happened (Team activity drawer); Shortcuts. Old `CollectionBand.tsx` and `DayLine.tsx` deleted.
- **Insights**: five pages (Overview, Sales, Products, **Stock** new, Service). Overview: the server's sentence, up to four "what changed"
  lines (new rules: what selling out cost; ready before the driver), pace by close (Today), four chart figures (Items per order new), How
  you're doing, **Worth doing** in three tiers. ⚠ **Operator rule (2026-11-05): no two charts side by side.** Every secondary chart is a card
  (finding, glimpse, footer) that opens **its own page** `/insights/$section/$chart` (range, table view, export, "How it's counted", more
  cards); `features/insights/charts.tsx` is the one registry. Sales: by aisle, average day, rhythm (hover/keyboard read-out), order size,
  who takes them / returning customers. Products: share, place, stock left, 80% line, bought together. Stock: running out (stock ÷ units a
  day over 28 days), sold out with a missed-sales guess, not sold in 30 days, written off. Service: four measure cards, ready for each
  driver, when you're slowest, how long orders take, who picked (**managers only**: the server sends `pickers: null` to staff).
- **APIs** (shop service, shared gateway, no new route): `GET /shop/v1/today` gained `runs`, `courierPickups`, `packages`, `picking`, `late`,
  `outOfStock`(+`More`), `refunds`, `selling`, `catalog`; `attention`/`attentionMore`/`oldestWaitingAt` removed from the wire (the
  attention evaluator still uses `buildAttention`). `GET /shop/v1/insights` gained `itemsPerOrder`, `pace`, `weekdays`, `readyByHour`,
  `aisles`, `orderSizes`, `customers`, `concentration`, `together`, `runs`, `quality.readyBeforeDriver`, `pickers`, `stock` (live read in
  `insights/stock.ts`, held by the rollup-only guard; a failure there is `stock: null`, never the page), buckets' `units`; top products 10
  with `shareOfSales` and `stockLeft`. `ShopPackageRun.paidAt` added in `@effy/edge-shared/delivery`.
- **Migration** `20261105090000_insights_more.sql`: `shop_sales_hour` + `effy_orders`, `courier_orders`, `returning_orders`, `size_spread`;
  new rollups `shop_run_figures` (per run: due / ready, from `round_package` `not_available`), `shop_picker_day`, `shop_product_pair_day`;
  re-queues 60 days so the rollup job fills them. ⚠ Returning customers supersede 058 FR-034's omission of "New customers" (there was no
  data then); counted on the shop's goods only, never named.
- **CSS**: the Overview's `ov-dl`/`ov-tip`/`ov-sw`/`ov-chart`/`ov-layout` moved to `console.css` as `ef-tl`, `ef-tip`, `ef-sw`, `ef-chart`,
  `ef-board-layout` (+ `ef-board` scope for the package colours), used by both consoles; back-office renamed to match.
- **Defects fixed**: Insights' error replaced the whole page (range and tabs now stay; same for Today's head and actions); "Selling but
  out of stock" read Today's 8-item attention list, said "all in stock" when Today failed and ignored the range; every Insights page loaded
  with the Overview's skeleton; Quick actions promised "conversion"; Today's countdown used the browser clock while the date used the
  server's (one clock now); only four jobs showed; later runs showed no ready state.
- **Tours**: T, I, IS, IP, IV rewritten (version 2); IK (Stock) and IC (a chart) added: 18 tours, spec 106 amended.
- **Verified**: shop tsc + 399 unit tests; 62 container tests against a migrated local Postgres (new: today's runs and the board reads,
  returning / sizes / pairs / pickers); shop-web tsc + 517 tests (Today 35, Insights 29 rewritten); back-office tsc + 431 tests; shared 997,
  fleet 170, orders 23; token, timer and shop-wording guards; every page and state in Chrome through a temporary harness (no errors, no
  overflow at 1600 / 390, dark).
- **Operator steps**: `make db-up ENV=dev` (the migration), deploy `SERVICE=shop` (and `SERVICE=fleet`, which reads the shared run code),
  then push for shop-web and back-office (back-office's class rename ships with the shared `console.css`). Walk both pages.

**Back-office Overview redesign** (not spec-first, like the other console redesigns; prototype
`docs/reference-screens/Back-Office Overview Redesign/index.html`, Layout A). 🔨 **BUILT 2026-11-05; NOT DEPLOYED OR WALKED** (no
migration). The page answers three questions in order and stays grey until something is wrong:
- **Status sentence** (`features/overview/model.ts` `briefOf`, pure and tested): "Nobody is on duty…" (the old callout's words, now on a
  rose ground), "One of six windows is behind…", "A quiet start…" or "Nothing needs you right now…", figures as links. A failed read is
  named ("Refunds couldn't be checked just now"), never shown as good news. Then the next three things on the clock (`comingUp`).
- **Day line**: every window (today, or a later day by tab) on one clock with its order-by tick, the collection runs and a Now line; a
  bar split by Delivered / Out / At hub / Not at the hub yet / Problem; booked against the limit; a hover/focus read-out and a table view.
  A window is "behind" only when its end has passed with parcels still on their way (a Problem parcel is Needs attention's, not lateness).
- **Needs attention** in three tiers (Stops work now · Customers are waiting · When you have time); rows at zero fold into an "all clear"
  line; urgent rows show their age and fold out to the orders and drivers behind them. New row: courier parcels late or with a problem.
- **On duty** (problems first, "Running late" added), **Where every package is** (the nine words, All / Effy / Courier), **Orders today**
  (orders, sales, average, delivered on time, each against the same weekday last week; hourly chart with table view), **Courier parcels**,
  **Shops behind** for the next run, **Fleet readiness**, Shortcuts. Below 1360px it folds into one column, Needs attention first.
- **APIs**: `GET /fleet/v1/overview` (new, staff gateway: today's runs done/late/next/later, the shops still preparing for the next run via
  the one run rule `everyShopPackageRuns` in `@effy/edge-shared/delivery`). `GET /orders/v1/summary/today` gained `cancelled`, `sales`,
  `lastWeek`, `hours` (24), `onTime` (judgePromise's rule: arrived by the window's end; today and the 7 days before) and `packages`
  (counts by `packageStatus`, Effy and courier). `VehicleCheckDTO.driverId` added.
- **Defects fixed from the old page**: a failed read said "Nobody is on duty" / "No delivery windows are set up" or left a bone forever;
  a blocked driver was matched by name; Failed deliveries counted one page of 100 instead of `openCount`; two different "waiting" figures;
  "updates live" claimed for feedback and deliverability, which have no live route (the claim is gone); "Undeliverable" overstated the
  deliverability count (now "Email addresses having trouble"). `TodaysWindows.tsx` deleted.
- **Tour**: OV rewritten in `specs/107…/spec.md` and `tours.ts`, version 2 (same seven targets).
- **Verified**: back-office tsc + 431 tests (15 new in `overview/model.test.ts`); fleet/orders/shared tsc + tests; the new SQL run against a
  migrated local Postgres; every state, light/dark, 1440/1024/390 in Chrome through a temporary harness (no overflow, no console errors).
- **Operator steps**: deploy `SERVICE=fleet` and `SERVICE=orders` (the new fields are required on the wire), then back-office. Walk it.

**Back-office settings redesign - One Settings Area** (not spec-first, like the other console redesigns). 🔨 **BUILT 2026-11-03; NOT
DEPLOYED OR WALKED** (no migration). Every page that configures the platform now lives under **`/settings`**, in one annotated layout
(Polaris's settings pattern: title and a sentence on the left, rows on the right). Unsaved changes show on the console's one action bar
(Unsaved changes · Discard · Save), and leaving a page with unsaved changes asks first.
- **Sidebar**: "Setup" and the old Settings sub-group became one **Settings** group: All settings · Delivery (Coverage, Courier delivery,
  Pricing, Delivery windows, Delivery days) · Hub and drivers (Hub and runs, Driver work) · Checkout (Order rules, Points) · Tax and
  invoices (admin) · Team and access (admin).
  - **Email deliverability** moved to People › Customers. It is a queue of failing addresses, not a setting.
  - Promotions is one entry now; its only sub was Codes.
  - ⚠ Fixed a key collision: Orders' "Courier parcels" and Delivery's "Courier delivery" were both `courier`, so the courier settings
    page lit Orders in the sidebar and breadcrumb. The settings leaf is now `courier-delivery`.
- **Addresses**: `/settings`, `/settings/delivery/{coverage,courier,pricing,windows,days}`, `/settings/hub`, `/settings/drivers`,
  `/settings/order-rules`, `/settings/points`, `/settings/tax`, `/settings/team`.
  - The old addresses redirect: `/delivery?tab=…`, `/promotions/order-rules`, `/customers?tab=settings`, `/admin`.
- **Pages**:
  - **All settings**: a new index. Every page is listed by group with one sentence, filtered by role. `SettingsIndexScreen.test.tsx`
    holds it to the sidebar (same pages, addresses and roles).
  - **Delivery days** was split out of the old "Days and runs" page, which mixed five things. It now holds days offered, weekdays with
    no delivery, the ASAP estimate, holding a place and closed dates.
  - **Hub and runs**: hub location, prep buffer, hub turnaround, and collection runs. One save bar covers both APIs: the hub first,
    then the delivery-day record.
  - **Driver work** is new. It holds when rounds open, time at each stop, the two late-work alerts and the vehicle check.
  - **Courier delivery**: sections replace the stacked controls. Switches still save at once.
  - **Order rules** moved from Promotions and now shows "Last changed … by" in the page head.
  - **Points**: its rules are grouped (worth, expiry, customer service, checkout), and only the changed rules are sent.
  - **Tax and invoices** gained a "Needed first" checklist.
  - **Team and access** replaces "Admin and access". Its debug panels ("proves this console reaches the backend", the admin ping)
    are gone; it now lists everyone with a back-office account (name/email, role, status, last seen) beside the role matrix.
- **Shared**: shop-web's `components/console/Settings.tsx` moved to **`@effy/web-kit/patterns` `Settings.tsx`** (both consoles), with
  `SettingsLinkRow`, `SettingsReadOnly`, `SettingsSaveBar` (on `useActionBar`; router-optional leave guard) and `useSettingsDraft`
  (server values with edits on top; `dirty` only while an edit differs).
  - ⚠ The delivery and order-policy mutations now **await** their invalidation, so a page lets go of its draft only once the
    saved values are on screen (no flash of the old value).
- **Server**:
  - `GET /admin/v1/staff`: admin only, from the staff record; staff gateway 210 → 211/300.
  - `fleet` `PUT /fleet/v1/delivery-days` gained optional `planningLeadMin` (5–240) and `perStopAllowanceMin` (1–60). These are the
    two `delivery_settings` columns the planner and `round_opens_at` read, which had no screen until now (defaults 45 / 12).
  - ⚠ The three pages that share the delivery-day record each send it **whole**, with only their own fields changed (`days-input.ts`).
    A test pins that no page resets another's.
- **Tours** (spec 107 amended, 49 → 51 tours):
  - DY, DH and AA were rewritten and their versions raised.
  - DV (Driver work) and ST (Settings) were added.
  - The Welcome tour's step 2 now names the Settings group (version 2).
- **Removed**: `DeliveryScreen`, `DeliveryDaysPanel`, `PointsSettingsPanel`, `AdminAccessScreen`, `ProvingScreen`, `AdminOnlyScreen`
  (with their tests), and the client's admin-ping query.
  - The `/admin/v1/admin-ping` route itself stays deployed and is now unused by any client.
- **Verified**:
  - Typecheck: back-office, shop-web, web-kit, shared-types, edge-admin, edge-fleet.
  - Tests: back-office 416, shop-web 531, web-kit 257, design-system guards, edge-admin 174, edge-fleet 170, edge-shared 997 (incl.
    gateway capacity and list guards).
  - The fleet `slots.container.test.ts` (21) passed on a local Postgres 18, with a new round-trip test for the two fields. The staff
    query was run against the baseline schema.
  - Back-office production build.
  - Screenshots through a temporary harness (deleted): every new page at 1440, dark, phone width, csa view, and the dirty save bar.
- **Open**: operator: commit → `AWS_PROFILE=ef make edge-deploy SERVICE=fleet ENV=dev` and `SERVICE=admin` (either order), THEN
  back-office. Then walk Settings as admin, manager and csa, including Driver work saving and Hub and runs moving the hub.

**107-backoffice-guided-tours - Guided Tours in Back-Office.** 🔨 **BUILT 2026-11-03; NOT DEPLOYED OR WALKED** (no migration).
Spec, plan and tasks: `specs/107-backoffice-guided-tours/`. Back-office gets 106's tours: **49 tours, 273 steps**, covering every page
and each Delivery tab and Points settings. A page's tour starts by itself on first use and can be replayed from Help (?) or ⌘K. Words
are generated from the spec and held to it by `tours.test.ts`.
- **Roles**: 106's `managersOnly` became `roles` on a step and on a whole tour (`@effy/web-kit/tour`), and shop-web was migrated
  (`["shop_manager"]`).
  - The spec marks map to roles: "Admin or manager" → admin, manager; "Admin" → admin; "Customer support" → csa (the read-only
    steps).
  - Tours limited to a role (hub station, imports and an import for admin/manager; Tax and Admin and access for admin) never start,
    and aren't offered or listed, for anyone else.
  - `checkRoleFiltering` checks every role against the spec.
- **Server**: `GET` and `PATCH /admin/v1/me/tours` (admin service, staff gateway 208 → 210/300), `audience = 'admin'` in 106's
  table, kept apart from the person's shop-console record. The `change-map` guard has an exemption with its reason.
- **Back-office wiring**:
  - `TourProvider` and Help in `AppShell`; the `?` key still opens Keyboard shortcuts.
  - ⌘K offers "Tour this page" and "All tours".
  - Analytics `tour_*` events carry the role NAME.
  - `openRecord` opens a record kind's list and follows its first record (15 kinds).
  - `UpdateBanner` stays above a tour.
- **Shared checks**: `@effy/web-kit/tour/testing` provides `checkToursAgainstSpec`, `tourCoverage` and `checkRoleFiltering`, used
  by both consoles' tests. The guard was proven by deleting `hub.scan`.
- **Shared parts gained a `tour` prop**: `Panel`, `RecordNav`, `EditorSection`. ⚠ "On screen" now needs a size (`isPresent`), so
  an empty wrapper is never pointed at.
- **Verified**:
  - Typecheck: web-kit, shop-web, back-office, customer-web, edge-admin, edge-shared, edge-shop, design-system.
  - Tests: web-kit 257, shop-web 531, back-office 407, edge-admin 170, edge-shared 997 (tours store, change-map guard, gateway
    capacity), edge-shop 388.
  - Builds of both consoles; the no-refresh-timers check.
  - ⚠ back-office `lint` (prettier) was already failing on files this slice did not touch; every file it touched is formatted.
    Not looked at in a browser.
- **Open**: operator, after 106's steps: commit → `AWS_PROFILE=ef make edge-deploy SERVICE=admin` → back-office. Then the
  three-role walk in `specs/107-backoffice-guided-tours/quickstart.md`.

**106-guided-tours - Guided Tours in the Shop Console.** 🔨 **BUILT 2026-11-03; NOT MIGRATED, DEPLOYED OR WALKED.**
Spec, plan and tasks: `specs/106-guided-tours/`. ⚠ **A page's tour STARTS BY ITSELF the first time a person uses that page** (operator
decision, 2026-11-03, replacing the first draft's corner invitation): once the page has loaded, after 700ms on screen, and after any menu
the person opened has closed. It starts once per person, on any device. The Welcome tour starts first; finishing it starts the page's tour,
closing it early leaves the page's tour for the next visit. Any tour can be replayed from the header's **Help** (?) or from ⌘K ("Tour this
page", "All tours"), and Help's "Show tours on new pages" switch stops the automatic starts. There are 16 tours with 104 steps. Back-office tours are the next spec, built on the same pieces.
- **The look**: `@effy/design-system/ui` `tour.tsx` (`TourStepView`), built on Radix Popover (`PopoverAnchor virtualRef` points the
  card at any element), a spotlight cut from the shared blurred backdrop, and `FocusScope` from `radix-ui/internal`. ⚠ **Dice UI's Tour
  was recommended and then rejected**: its current source needs `@base-ui/react`, a second primitive family beside Radix. No new package.
- **The behaviour**: `@effy/web-kit/tour` holds the provider and its `AutoStart`, the start rule, steps filtered by role and by what is
  on screen, the Help button, All tours, and the tour-state query with an optimistic, offline-resumable write (`tourStateQueries`).
  `useTourPage` and `useTours` do nothing outside a provider, so screens render in tests unchanged.
- **The words**: `apps/shop-web/src/features/tours/tours.ts` is the ONE list. Generated from the spec's Tour Inventory and held to it
  word for word by `tours.test.ts`. ⚠ **A redesign re-reads its page's tour, and RAISES `version` when the tour is rewritten**, so people
  who saw the old one are offered the new one.
- **Targets are `data-tour` keys.** Shared ones are set in web-kit: `page-title` (`PageHeader`, `RecordHeader`), `page-activity`,
  `nav.<key>`, `header.*`, `list.first-row`, `list.row-select`, `list.col.<id>`, plus a `tour` prop on `MoreActions`, `Facet`,
  `ViewSelect`, `SearchBox`, `RecordSection` and `InspectorSection`. `data-tour-above` keeps the new-order banner and the PWA banners
  bright and clickable mid-tour.
- **Server**: one table, `public.console_tour_state` (one row per person per console), with one reader and writer,
  `@effy/edge-shared/tours` `store.ts` (guarded). `GET` and `PATCH /shop/v1/me/tours` (shop service, shared gateway 165 → 167/300).
  A tour is recorded as offered the moment it starts.
- **Guards**: `tours.guard.test.ts` follows every route to its screen. It fails a page with no tour, a tour no page uses, a step key
  nothing carries, or a page-level key not on that tour's own screen. Proven by deleting `today.print`. It already caught one fault:
  `catalog.filters-button` pointed at nothing.
- **Verified**: typecheck of design-system, web-kit, shared-types, edge-shared, edge-shop, shop-web, back-office and customer-web.
  Tests: shop-web 544, back-office 396, web-kit (17 engine + 6 provider render tests), edge-shop 388, edge-shared tours (24 unit +
  7 against real Postgres) and the live change-map guard. shop-web production build. The only failing test is 099's
  `package-status.guard` (`fulfillment/collection.ts`), which was failing before this work.
- **Open**: (1) operator: commit → `AWS_PROFILE=ef make db-up-one ENV=dev` (`20261103120000_console_tour_state.sql`) →
  `AWS_PROFILE=ef make edge-deploy SERVICE=shop` → shop-web. Out of order is safe: the read fails, so nothing starts by itself, and Help
  still runs every tour. (2) The quickstart walk (`specs/106-guided-tours/quickstart.md`), including T056: stand-ins at 375/768/1280px, a
  toast mid-tour. ⚠ Not looked at in a browser yet.

**Folded sidebar labels (no spec number).** 🔨 **BUILT 2026-11-03; NOT DEPLOYED.** The 96px rail printed "Managemen / t": its label used
`wrap-anywhere`. It now wraps only between words (two lines at most). An entry may give a shorter `railLabel` for the rail; the tooltip
and the open sidebar keep the full name. `railLabelProblems` (`@effy/web-kit/console`, Geist SemiBold 12px widths from the font file,
72px line) runs in both consoles' nav tests, so a name that would be cut fails the build. Shop's "Management" is now **Team** (the
page's own title, Users icon); nothing else in either console was too wide. Deploy: shop-web and back-office (no backend).

**Shop settings redesign: Notifications + Printing (no spec number).** 🔨 **BUILT 2026-11-03; NOT DEPLOYED OR WALKED.** No prototype.
- **One settings layout** (`components/console/Settings.tsx`), full width: ruled sections, the title and a sentence on the left, one bordered
  list on the right (stacked below 1024px). It replaces the single card of prose and selects on both pages.
- **Notifications**: a device row (status badge, "Chrome on macOS", Turn on / Turn off), **Send a test** (shown by our own worker;
  nothing is sent through the server), the **Sound** chime switch with Play (the same store as the header's Sound button), and the alert
  types **grouped Orders / Stock / Refunds / From Effy**, listed (switched off) before the device is on.
- **Server (`shop`)**: each type in `SHOP_NOTIFICATION_TYPES` gained a display `section`. `GET /shop/v1/notification-preferences`
  **without `token`** now answers the unregistered shape (it was 400), so the list shows before sign-up.
- **Printing**: printers are a radio list (print window + each Zebra found; one remembered but missing is marked "Not found now"). The
  Browser Print status is a quiet row with Look again, and setup steps fold out. Label size is three tiles with the paper drawn to
  scale, resolution is a 203/300 toggle, and the **test label is previewed** (`TEST_LABEL`, now exported from `printer.ts`) beside the
  print button. Zebra + A4 says it falls back to the print window.
- **Verified**: tsc, prettier, shop-web tests (520), shop notification tests (23). ⚠ Not looked at in a browser.
- **Open**: deploy `SERVICE=shop` BEFORE shop-web. An older `shop` refuses the tokenless read, so the type list would show its error line.

**Shop Insights redesign (no spec number).** 🔨 **BUILT 2026-11-02; NOT MIGRATED, DEPLOYED OR WALKED.** Prototype, research and sources:
`docs/reference-screens/Today and Insights Redesign/insights.html` (git-ignored).
- **Four pages with their own addresses** (`/insights`, `/sales`, `/products`, `/service`), the range in the search (7 days when absent):
  Overview opens with a written sentence whose figures link to the page behind them, then what changed, revenue against the last period
  and five figures. Today's backlog figures left Insights. Export CSV moved to the More menu.
- **The briefing is written on the server by rules** (`insights/briefing.ts`, not AI): the same numbers give the same words, and each
  line has a threshold (rates under 0.1 pts, climbs under 2 places, a best of one are not said). Mood: strong from +8%, quiet at -8%.
- **New in `ShopInsightsDTO`**: per-bucket `previousRevenue` / `previousOrders` and daily service figures; `previousRank` on products
  (top 8, was 5); `briefing`; `rhythm` (8 weeks by weekday and hour, null under 2 weeks); `cantSupplyProducts`; `quality.readySpread`.
  30 days is now a point a day, not weekly.
- **Migration `20261103090000_insights_detail.sql`**: `shop_sales_hour.ready_spread` and `shop_product_sales_day.unavailable_units`, so
  the rollup-only rule holds. It queues the last 60 days of hours, so the job fills both from source. ⚠ Product rollups now also recompute
  the day before an hour: what could not be supplied is kept on the day it SOLD, and a short pick can land the next morning.
- **Charts** (`LineChart.tsx`, `Rhythm.tsx`, palette validated): one axis, the comparison dashed grey, crosshair, arrow keys and a table
  view. The rhythm is one hue mixed from `--primary-fill`, so it needs no colour of its own. `MotionScope` and `RollingNumber` are now
  shared with Today.
- **Verified**: unit tests; rollups and reads against real Postgres (26 tests); the real pages in Chrome at 1440, 1024 and 390 with sample data.
  Not walked on real data. `package-status.guard` still fails on 099's `collection.ts` only.
- **Open**: `make db-up ENV=dev`, THEN `SERVICE=shop`, then shop-web. ⚠ The new `shop` reads the new columns, so it fails without the migration.

**Shop Today redesign (no spec number).** 🔨 **BUILT 2026-11-02; NOT DEPLOYED OR WALKED.** Prototype, research and sources:
`docs/reference-screens/Today and Insights Redesign/today.html` (git-ignored), version "A + B · Now bar". Insights is prototyped, not built.
- **The page is one line of time** (`features/today/DayLine.tsx`): the last events, a pinned **Now bar** holding the newest,
  then the work: a large next job and three more, then **Later today**. The old panels (Needs attention, Live orders, Next
  collection, Today at a glance) are gone. The page head is the standard row (operator); `CollectionBand.tsx` sits under it.
- **A quiet page looks ahead** (operator: "feels empty"): `ahead` is today's runs still to come plus when orders usually start
  and peak on this weekday; `yesterday` closes the line when today has no events. ⚠ A "usually" needs 2+ days and 8+ orders of the
  last 28 days (`today/rhythm.ts`), read from `shop_sales_hour`. Rows leave on the page's clock: nothing re-reads as time passes.
- **Next up is `buildJobs`** (`model.ts`): orders one by one from the existing Orders list (`tab=new`, oldest first), merged with
  attention: late, then the next run, out of stock, refunds, other orders, low stock. No new route.
- **Backend** (`shop`): `ShopTodayDTO.events` (`readTodayEvents`, at most `TODAY_EVENT_LIMIT`, today on Effy's clock) replaces
  `live`, which is removed. `nextCollection.due.started` is new: `due.picking` means "not ready", so it could not say how many
  are being picked. `ahead` and `yesterday` are new. ⚠ A driver's collection writes no `fulfillment_event`, so hand-overs are read from `package_handover`, grouped by
  `change_id`; arrivals from `package_arrival`. No migration. The privacy tests that read `live` now read the event feed.
- **"Earlier" opens the Team activity drawer**, not a second log (104): the page shows the last few events as live status only.
- **Motion** (`motion`, added to shop-web): `LazyMotion` + `m` with `domMax` from `motion-features.ts`, a separate 26 KB (gzip)
  chunk, under `MotionConfig reducedMotion="user"`. ⚠ `AnimateNumber` is paid (Motion+), so `RollingNumber` uses `useSpring`.
  An event keeps its `layoutId` from the bar to the line. ⚠ The lead job's cell is one grid area (`*:[grid-area:1/1]`): `popLayout`
  threw the next card off the page, and two `AnimatePresence` over one `layoutId` left a ghost.
- **Verified**: unit tests; the event SQL against real Postgres (53 tests with the order and collection suites); the real
  component in Chrome at 1440, 1024 and 390, light and dark, with simulated live updates, measuring the motion frame by frame.
  Not walked against a deployed API. `package-status.guard` still fails on 099's `collection.ts` only.
- **Open**: `make edge-deploy SERVICE=shop ENV=dev`, then push shop-web straight after. The two must go together: old shop-web
  reads `live` and new shop-web reads `events`, so Today errors until both are out.

**Shop order queue redesign (no spec number).** 🔨 **BUILT 2026-11-02; NOT DEPLOYED OR WALKED.** Prototype, research and
sources: `docs/reference-screens/Order Queue Redesign/index.html` (git-ignored). Operator chose ruled columns and the fold-out column.
- **The queue is the page**: `/orders` opens on it; the table is `view=table`. ⚠ The queue ignores filters, so every link
  that filters the list must name the table. Nav: Queue (plain `/orders`), All orders and Awaiting pick (`view=table`).
- **Three working columns** (Awaiting pick, Picking, Ready), ruled, each scrolling itself, with a late count in the heading.
  Tickets share one border (no blue ring, no black border); only the top ticket of a column has a filled button.
- **Left the shop** (`components/LeftShop.tsx`): a strip at the end of the board folds out into a column (`left=open` in the
  address); a phone gets a button and a bottom sheet. Grouped by `statusView`, Problem first, Delivered folded. It replaces
  the Collected today lane.
- **Next collection** moved from a bar above the board to the line under the title (`QueueDescription`), giving the board
  back about 72px; with no collection planned, that line is the page's help text.
- **Export CSV** moved into the page's More menu, with a loading toast because the menu has closed by the time it runs.
- **Backend** (`shop`): list filter `leftShop` (`status = 'collected'`, or `'delivered'` with `state_changed_at` today on
  Effy's clock), sort `moved`, row field `movedAt` = `state_changed_at`. ⚠ That column is written at collection and at
  arrival only, which is why one field gives both times; no migration. ⚠ The old lane used `range: "today"`, which tests the
  day the order was PLACED, so it missed an order placed yesterday and collected today.
- ⚠ **Limits**: the column reads the 100 latest moves, and "Problem" is derived per row, so a problem past the first 100 does
  not reach the dot (the column offers "All N in the table"). A shop never sees a held bag (`bagsHeld: 0`), so it is never a
  Problem here. The late count covers the page a lane read (25, oldest first).
- **Verified**: unit tests; the filter against real Postgres (`repository.container.test.ts`, 20 pass); the real component
  rendered in Chrome at 1440, 1024 and 390, light and dark. Not walked on dev. `package-status.guard` still fails, on 099's
  `collection.ts` only; the queue no longer trips it.
- **Open**: deploy `SERVICE=shop` BEFORE shop-web: an older `shop` ignores `leftShop`, and the column would list every order.

**105-category-driven-variants - Variants Only From Category Attributes.** 🔨 **BUILT 2026-10-30; NOT MIGRATED, DEPLOYED OR
WALKED.** Spec, plan, tasks: [specs/105-category-driven-variants/](specs/105-category-driven-variants/tasks.md).
- **Change**: a product's options are exactly the library attributes its category offers as variant options. The
  platform's own option - **Pack size** (`product_option.kind = 'pack_size'`, values made from the variants' pack sizes)
  - is gone from the schema, `@effy/shared-types` (`OptionKind`, `PACK_SIZE_OPTION_NAME`, `kind` on every option DTO),
  the one writer, the readers, CSV import, back-office review, the storefront and the customer contract (regenerated;
  the app reads no `kind`). A variant's `pack_quantity` / `pack_unit` stay as its **net quantity**, read only for unit
  pricing, and every screen says "Net quantity". The seeded clothing **Size** (`clothing_size`, XXS–4XL) is removed.
- **Editor**: "Add an option" lists only the category's options (each with three of its values); a category with none
  disables "With variants" ("This category has no options to choose between. Ask Effy to add one."); Net quantity is in
  every variant's codes-and-shipping details; the unit-price help counts variants with no quantity. A local draft saved
  with a Pack size option loads with its options dropped (`draft.ts`).
- **Import**: "Pack quantity"/"Pack unit" columns are now "Net quantity"/"Net unit"; an old header is refused naming the
  new one; "Pack size" as an option name is refused like any option the aisle does not offer.
- **Unit pricing for household goods** (operator, 2026-10-30): bases per 10 g, per 10 mL, per metre, per square metre
  and per 100 sheets; net-quantity units m, m² and sheets - migration `20261030120000_unit_pricing_household.sql`. The
  app's `UnitBasis` and its fixture follow (an older build leaves an unknown basis out, it does not fail).
  ⚠ Defect: this was first written into `20261030090000` AFTER dev had applied that file (04:57 UTC), so dev never got it;
  the applied file was restored byte for byte and the change moved to its own migration.
- **Migration** (`20261030090000_category_driven_variants.sql`, one-way): products using Pack size or clothing Size are
  deleted with the cart lines, saved lines and promotion targets that refuse it; a product an order line names is KEPT
  with its lowest-position variant and no options (the rest `removed`, listing summary recomputed, a NOTICE lists them),
  because order history is permanent; pending changes naming either are deleted; then `kind` is dropped and
  `attribute_id` / `allowed_value_id` are NOT NULL; `rebuild_category_derived()`.
- **Verified**: typecheck of every touched package; unit suites of shared-types, web-kit, shop-web, back-office,
  customer-web, edge-shared, shop, catalog, commerce, storefront. Container tests run against a local Postgres 18
  (testcontainers swapped for a local database): edge-shared, storefront, commerce cart, catalog taxonomy and products,
  shop products green. The migration applied to the baseline + 101–103 with seeded Pack-size, clothing-Size and ordered
  products and gave the expected rows. Not 105's: `shared-types` `package-status.guard.test.ts` (099), shop availability
  and catalog products/imports list tests of 103 (27 values on one option breaks the 0–19 position check; a too-deep
  page; an import checksum fixture).
- **Operator, in order**: commit → `AWS_PROFILE=ef make db-up-one ENV=dev` (`20261030090000_category_driven_variants.sql` -
  APPLIED to dev 2026-10-30 04:57 UTC - then `20261030120000_unit_pricing_household.sql`) → deploy `SERVICE=shop`, `SERVICE=catalog`, `SERVICE=storefront`, `SERVICE=commerce`
  → shop-web, back-office, customer-web → walk [quickstart](specs/105-category-driven-variants/quickstart.md). To sell by
  quantity ("500 g / 1 kg") staff add their own option attribute in Categories & attributes and attach it.

**104-activity-log-drawer - Every Activity Log in One Drawer.** 🔨 **BUILT 2026-10-29; NOT DEPLOYED OR WALKED.** Spec, plan,
tasks: [specs/104-activity-log-drawer/](specs/104-activity-log-drawer/tasks.md).
- **See**: twelve logs (back-office: order, shop, driver, vehicle, product, promotion, customer points, points rules,
  email address; shop-web: team, order, product stock) open from the page head - an **Activity** item in its More
  menu, else an **Activity** button - into ONE drawer, half the window wide (a bottom sheet on a phone). It pages
  through everything (keyset, "10,000+"), newest or oldest first, with search, Type, dates and (stock) Size, and
  **Export CSV** of exactly what it shows (refused past 10,000, never cut). State is in the address (`log=1`,
  `log.q`, …); Back closes it. Feedback threads and order notes stay inline: they are conversations, not logs.
- **Backend**: ONE helper, `@effy/edge-shared` `lib/activity.ts`. A log is an *activity source* - raw SQL scoped to one
  record yielding `id, at, kind, action, actor, search_text, facts` - plus its words; `activityResponse` pages, searches
  (the raw facts by ILIKE **and** the actions whose server-side words match), filters and exports it. Words are composed
  on the server so the drawer, search and CSV say the same thing. Names come from `staffNameSql` - no log shows a
  sign-in subject any more. Five new staff routes (208/300), one shared (166/300); no migration.
- **Removed**: every inline log UI and the embedded copies (`AdminOrderDetailDTO.history/deliveryMoves/
  deliveryTypeHistory/courierCollectionHistory`, package and bag `handovers`, consignment `events`,
  `BackOfficeProductDTO.history`, `VehicleDetail.holdings`, `PointsSettingsDTO.history`, deliverability `events`,
  the team-activity module, the staff points-history read). Caps that silently cut logs at 50/100/200 or 14 days are gone.
- **Defects fixed**: (1) shop-web's order log lost every item, note and tag event once the order had an arrival
  (`NOT (to_status LIKE … AND EXISTS …)` is NULL for a NULL status); (2) four back-office logs showed a Cognito subject
  as "who"; (3) refunds were said by their reason key.
- **Verified**: typecheck across all 26 packages; every unit and guard suite; every source run against the real
  migrations on a local Postgres 18 with seeded rows. Container tests were not run (no Docker). Pre-existing, not
  104's: `shared-types` `package-status.guard.test.ts` fails on 099's `collection.ts` / `OrderQueue.tsx`.
- **Operator**: deploy `orders fleet catalog admin admin-promotions shop inventory`, then both consoles; walk the twelve
  drawers. Follow-up: the per-size stock reads still embed an unread first page of movements.

**103-console-data-tables - One Data Table for Every Console List.** 🔨 **MVP (phases 1–3) DEPLOYED TO DEV; THE REST BUILT
2026-10-28, NOT DEPLOYED OR WALKED.** Spec, plan, tasks: [specs/103-console-data-tables/](specs/103-console-data-tables/tasks.md);
the inventory it started from: [docs/research/console-data-tables.md](docs/research/console-data-tables.md).
- **See**: every list in back-office and shop-web is `@effy/web-kit/data-table` - `DataTable` (server-driven:
  search, filters, sort, page and page size in the address; numbered pages with an exact total, or a cursor with
  a capped "10,000+" count) or `StaticTable` (a bounded table on a record page, or a capped staff-made set, sorted
  in the browser). Every list fills the window (header and pager stay, rows scroll), keeps its rows while a new
  page loads, and says empty / no matches / error apart. Column meta (label, priority, phone placement, sort key)
  drives the narrow-width and phone layouts; a column can be hidden and stays hidden.
- **Backend**: ONE list helper, `@effy/edge-shared` `lib/list-query.ts` (`parseListQuery`, whitelisted ORDER BY
  always ending in the id, offset ≤ 10 000, keyset cursors built from Postgres text, `?views=only` counts on the
  same route - **no new routes**). Lists computed in code (availability, courier parcels) read every row, then
  filter, sort and page in TypeScript. `list-query.guard.test.ts` holds every console list route to it, fails a
  spliced `ORDER BY ${…}` and a fixed `LIMIT` of 200+ outside its allow-list.
- **Capped sets (FR-024)**: promotion groups, skins, courier services, fee plans, a shop's team (shop-web and
  back-office) and the attribute library refuse a create past 500 - 409 `limit_reached`, "This list is full (500).
  Remove one before adding another." (`setIsFull` / `SET_FULL_SENTENCE` in `lib/capped-set.ts`; read on the client by
  `setFullText`). The check runs before the insert (under the taxonomy lock for attributes, plain elsewhere).
- **Defects fixed**: (1) orders paging dropped rows tied on `placed` at a page edge (no id tie-break); (2) a keyset
  cursor built from a JS `Date` lost microseconds and skipped rows in the same millisecond (also in points
  history); (3) search, page and filters were lost on reload/Back for orders, drivers, vehicles and feedback;
  (4) silent truncation - courier parcels at 1 000, exceptions at 200, low stock at 500, a size's stock history at
  50; (5) feedback's view counts cost one request per view; (6) found while building: the search debounce never
  fired while anything else re-rendered (`restartRef`), and a keyset page and its back-stack were read from two
  router snapshots and could pair wrongly mid-navigation.
- **Removed**: web-kit's old console `DataTable`, `Pager`, shop-web's `TableFrame`/`Th`/`Td`/`Tr`, the deprecated
  `PagedDTO`. The raw `Table` remains only on boards, editors, reviews and timelines, each named with why in
  `apps/{back-office,shop-web}/src/__tests__/list-screens.guard.test.ts`.
- **Telemetry**: `list_viewed {list, mode}` and `list_filtered {list}` from `useListState`, through the sink each
  app registers at `initTelemetry` (`setListEventSink`) - no search text, no ids.
- ⚠ **Not run here**: every `*.container.test.ts` (no Docker in the session) and the seed script.
  `GET /inventory/v1/low-stock` (shop) is converted but no client reads it today; the shop console's restock view
  is Availability. An address's delivery history still answers the newest 50 events and now says so.
- **Operator steps open**: (1) `make db-up-one ENV=dev` for `20261028090000_console_list_indexes.sql` if not yet
  applied (CONCURRENTLY, no locks); (2) deploy backend before consoles -
  `make edge-deploy-all ENV=dev SERVICES="orders catalog admin admin-promotions fleet inventory-staff inventory shop"`,
  then the back-office and shop-web pipelines straight after (a console older than the backend shows only the
  first page of the lists that changed mode - cosmetic, keep it short); (3) `ENV=dev scripts/seed-list-volumes.sh`,
  then the EXPLAINs in quickstart §4, then `--remove`; (4) the walk, quickstart §5.

**102-backoffice-product-catalogue - Back-Office Product Catalogue.** 🔨 **BUILT 2026-10-27; NOT YET APPLIED, MIGRATED,
DEPLOYED OR WALKED.** Spec, plan, tasks: [specs/102-backoffice-product-catalogue/](specs/102-backoffice-product-catalogue/tasks.md).
Decisions: research R1–R12 and its "Implementation notes".
- **See**: back-office › Catalogue › Products - every shop's products, server-side search (name, SKU any case,
  barcode, Effy code), filters (shop, aisle with its descendants, storage, margin, missing details, low stock), state
  tabs with counts from one expression (`BACKOFFICE_STATE_SQL`), filters in the URL; a product page (Overview · Sizes
  & stock · Details · Aisles · History). csa sees everything and is offered nothing. 50 000 products < 1 s (perf test).
- **Hold**: four columns on `product`; a hold sets `unavailable` (no storefront reader changed) and
  `product_held_not_active_ck` makes "held ⇒ never active" true for every route. The shop's status route refuses any
  change while held, the shared `setVariantState` refuses a size back on (`held`), approving a held product leaves it
  off sale (release then puts it on). Release returns the prior status unless there is no main picture or the shop
  is not active. Shop-web shows "Held by Effy" + reason; push `shop_product_held` / `_released`.
- **Other controls**: margin inline and in bulk, size on/off sale, stock count (inventory-staff), placements; bulk hold
  / release / margin, ≤ 200, each product in its own transaction, refusals listed (FR-028).
- **Effy creates**: `@effy/edge-shared/catalog` `authoring.ts` is now the ONE writer of a new product
  (`insertProduct`; `authoring.guard.test.ts`) - the shop's create parsing moved there unchanged. Effy's product is a
  draft Effy finishes (`content_owner = 'effy'`, margin set, never queued); `completeIfReady` approves it and puts it
  on sale the moment it is complete, then it is the shop's. While Effy owns it every shop write is 409
  `effy_setting_up`; shop-web shows it read-only ("Effy is setting this up"). The shop's product form moved to
  `@effy/web-kit/product-form` (shared with back-office's New product / Finish); `ef-actionbar` moved to `console.css`.
- **Import**: the browser parses .xlsx/.csv (`read-excel-file`, `write-excel-file`, `papaparse`, back-office only);
  `catalog` stores the import and SQS `product-import` drives a route-less worker: check (every row judged by the
  form's own rules + SKU/barcode uniqueness + required details; picture links fetched by `fetchPicture` - https only,
  private addresses refused inside the connection's DNS lookup, 10 MB, sniffed - into private `imports/`, 7-day
  expiry), then create (one transaction per product through `insertProduct`, pictures copied to `products/`). SKU is
  required; the same file twice creates nothing. One `shop_products_imported` push per import.
- **Live**: new kind `products` (back-office + the product's shop; not in the send-failure alarm). Mobile `LiveKind`
  twin updated.
- **Defects caught while building**: `Number("")` read an empty cursor as 0 (now digits only); the IPv4-mapped IPv6
  BlockList rule blocked every IPv4 address (now checked as IPv4); the shop's create path accepts missing required
  details as a draft, so an import let them through (now not ready); a `pnpm add` in one package pruned another's
  links (hoisted linker - `pnpm install`); the effy-owned test created its promises eagerly (unhandled rejections).
- **Gates (2026-10-27)**: typecheck clean in every edge service, shared-types, web-kit, back-office, shop-web.
  Container suites: catalog 104/104, shop 481/481, notifications 70/70; shared passes except 088/096 parcel and bag
  suites that time out (10 s) under the full parallel run and pass alone (14/14). back-office 371, shop-web 478,
  web-kit 170, design-system guards OK, refresh-timer and delivery-word scripts OK. Pre-existing, not 102's:
  `shared-types/package-status.guard.test.ts` (flags shop-web `fulfillment/collection.ts`, `OrderQueue.tsx`) and a
  Prettier warning on back-office `orders/components/PackageRows.tsx`.
- **Operator, in order**: `make apply ENV=dev` (queue, DLQ, alarms, `imports/` lifecycle) → `make db-up ENV=dev`
  (`20261027090000_backoffice_product_catalogue.sql`) → deploy `SERVICE=shop`, `SERVICE=notifications`,
  `SERVICE=catalog`, then back-office and shop-web → walk [quickstart](specs/102-backoffice-product-catalogue/quickstart.md).

**101-category-driven-catalogue - Category-Driven Catalogue.** 🔨 **BUILT 2026-10-26; NOT YET MIGRATED, DEPLOYED OR
WALKED.** Spec, plan, tasks: [specs/101-category-driven-catalogue/](specs/101-category-driven-catalogue/tasks.md).
A clean rebuild (no legacy support, operator's call): product types, their forms and the old schema routes are gone.
- **One tree**: up to five levels, staff-managed (back-office › Categories & attributes: drag or "Move to…", icon from
  `CATEGORY_ICONS`, picture, synonyms, storage/GST/18+ defaults, retire bottom-up). Every product sits in ONE home
  leaf; staff may add up to five extra placements. Seeded: 755 categories, 583 leaves, 25 departments, 90
  attributes, 361 attachments (`db/migrations/20261026094826_catalogue_taxonomy.sql`, generated).
- **One definition of inheritance**: `public.rebuild_category_derived()` → `category_ancestor`, `category_resolved`,
  `category_form` (set / tighten / hide down the tree, never loosen). ONE taxonomy writer
  (`@effy/edge-shared/catalog` `taxonomy.ts`); audit `taxonomy.*`; live kind `taxonomy` to back-office and shops.
- **Facts are columns**: `product.storage`, `gst_status` (NOT NULL), `age_restricted`, defaulted from the leaf. The
  GST "missing" queue and bulk routes are gone (no product can lack one). 18+ is a label on every customer surface.
- **Details**: typed values (`value_base` in base units), per variant where an attribute may differ by size; ONE
  writer `writeProductDetails`; submission and approval refuse `missing_required_details`; a later requirement leaves
  products on sale and lists them (Missing details, both consoles).
- **Options from the library**: Pack size, or an attribute the leaf offers as a variant option; the option's values
  are each variant's filterable detail; the label copy on `product_option_value.value` follows a rename.
- **Shop-web**: Name & category (suggestions from the name, search, column browse, recently used) → Sizes & prices →
  Image → Details (the leaf's form, facts "from category") → Review; moving category warns which details drop.
- **Storefront / customer-web / app**: category facets drill down; filters only where values exist; number ranges
  (`range.<key>=a..b`, converted to base units); details follow the selected size; a filtered tile opens on its
  matching size; aisle pages and the app's Category browse reach all five levels.
- **Gateways**: staff 191 → 187/300 (admin −18 schema routes, catalog +14 taxonomy +2 −2 GST), shared 164 → 165/300.
- **Observability**: EMF `TaxonomyChanged{kind}`, `TaxonomyRebuildMs`, `ProductSubmitRefused{reason}`; alarm
  `catalogue-submit-missing-details` (> 20 in 15 min, `infra/envs/dev/catalogue-alarms.tf`); PostHog `filter_applied`.
- **Defects caught while building**: the taxonomy generator refused a loosening attachment (Non-Alcoholic Drinks);
  per-variant values were cascaded away before they could be reported dropped (captured before the delete); a
  `storefront.ts` ⇄ `variants.ts` type cycle (customer-web depcruise); `updateAttribute` judged a new shape before
  refusing a type change on a used attribute; a key slug lost an accent (`dips-and-p-te` → `dips-and-pate`).
- **Gates (2026-10-26)**: typecheck clean across the workspace; every package's tests pass except two that were
  already failing on a clean tree - `shared-types/package-status.guard.test.ts` (073) - and one 097 back-office test
  (`CoveragePanel.test.tsx`) that passes alone and failed once under the full parallel run. Container suites
  (`CONTAINER_TESTS=1`, every edge service): all pass except one run of driver's 065 manifest test, whose
  `body.includes("4.5")` matches a timestamp like `…:14.512Z` - it passes alone; pre-existing, not 101's. Customer app host tests and `mobile-guard` pass; `allTests` still cannot build its iOS test
  target (comma-named tests, pre-existing). Prettier warns on three files this feature did not touch.
- **Operator steps (in order)**: commit; `terraform apply` (dev: `categories/` media prefix, its renditions queue, the
  new alarm); `make purge-orders ENV=dev`; `psql "$(infra/scripts/db-dsn.sh dev)" -f db/reset/101_purge_catalogue_dev.sql`;
  `make db-up ENV=dev`; `make edge-deploy SERVICE=admin` FIRST (frees `/admin/v1/catalog/*`), then every other
  service (`catalog`, `shop`, `storefront`, `commerce`, `fleet`, `orders`, `driver`, `notifications`,
  `admin-promotions`, `media`, and the rest - all bundle the changed shared library); then shop-web, back-office,
  customer-web; then the customer app build; then `db/reset/101_minimal_catalogue_dev.sql` (replaces the seeded tree
  with Dairy & Eggs › Milk, two attributes and one product; needs an active shop, refuses while orders exist) and walk [quickstart.md](specs/101-category-driven-catalogue/quickstart.md).

**099-shop-floor-signals - Shop Floor Signals: Collection, Pick Order, Availability and Quality.** 🔨 **BUILT
2026-10-24 - SPEC SIGNED OFF BY THE OPERATOR 2026-10-24; NOT YET MIGRATED, DEPLOYED OR WALKED.** The four parts the shop-console redesign drew as "Needs backend".
Spec, plan, tasks: [specs/099-shop-floor-signals/](specs/099-shop-floor-signals/tasks.md).
- **Next collection**: the shop is told the Effy collection run that will take each package and its next run's
  state (`none` · `assigned` · `on_the_way` · `collected`), on Today (`nextCollection`), the queue, the list and an
  order's page (`collection`). ⚠ **The run is the planner's own rule**: `dueRun` moved into
  `@effy/edge-shared` and `shopPackageRuns` (`@effy/edge-shared/delivery`) reads the window **there** and hands the
  shop only run times - `shop/src/fulfillments/no-delivery-window.guard.test.ts` still forbids any shop file from
  reading a window. "On the way" = the round is open (`round_opens_at`) and its driver on duty; the screen flips
  it at the opening minute on its own clock. No driver name, position or other stop. A courier's own pickup from
  the supplier never gets an Effy run; a courier parcel via the hub does (the planner collects it).
- **Live**: the planner pass, manual assign/unassign and driver duty now announce `orders` to the shops on the
  affected collection rounds (`announceCollectionShops`, `@effy/edge-shared/live`).
- **Pick order**: `storageClass` on every shop order line and pick-list line (from `order_item.storage_class`); the
  pick list and the printed sheet run Ambient → Chilled → Frozen.
- **Availability**: `GET /shop/v1/availability` (shared gateway 163 → 164/300) - sizes of live/unavailable
  products, views Needs a look · Out of stock · Low stock · Off sale · Everything, `lastOnSale`. The switch is the
  existing variant state route (one writer). Screen: Catalog › Availability, and the palette's "Take a size off sale".
- **Quality**: five columns on `shop_sales_hour` (`db/migrations/20261024084434_shop_floor_signals.sql`, which marks
  the last 60 days for the rollup job); a portion finishes at its FIRST ready or its can't-supply, a customer
  cancellation never counts. Insights shows Found rate, Can't-supply rate (points) and Average time to ready.
- **Verified**: unit + container tests (collection against real rounds/stops; pick order; availability filters and
  last-on-sale; rollup counts a reopened portion once and drops a withdrawn one); shop-web 538 tests; builds; guards.
- **Operator steps open**: `make db-up ENV=dev`; then `make edge-deploy SERVICE=shop ENV=dev` (after the migration),
  `SERVICE=fleet`, `SERVICE=driver`; shop-web from `dev`; walk [quickstart.md](specs/099-shop-floor-signals/quickstart.md).

**Shop console redesign (2026-10-24, no spec).** shop-web moved to the back-office identity sized for touch, per
`docs/shop-web-redesign-brief.md` and the canvas in `docs/reference-screens/Effy Shop Console Redesign/`. ⚠ Built
straight from the brief at the operator's request - there is no `spec.md`/`plan.md`/`tasks.md` for it, which
constitution Principle I requires before merge; write them (or fold them into a spec) before this merges.
- **One look, shared**: back-office's primitive and pattern styles moved into `@effy/design-system`
  (`backoffice/primitives.css`, `backoffice/patterns.css`) and its pattern components into `@effy/web-kit/patterns`;
  both consoles import them. shop-web adds one layer, `apps/shop-web/src/styles/touch.css` (touch sizes, the queue,
  pick line, tick, stepper, action bar, KPI strip). ⚠ Fixed on the way: "done" statuses read `--brand-muted`, which
  the back-office identity does not declare, so they were blue - now `--success`.
- **New on screen**: Orders › Queue (four lanes), the new-order alert with a repeating chime and the header's Sound
  chip, ⌘K search and commands, the header's Scan dialog, choice-card dialogs (no native selects or `confirm()`),
  the pick list's 44px ticks and product-barcode scan. A shop's "Cancel order" is now "Can't supply it…", and
  "Items from other shops" is no longer shown (brief §6).
- **One console shell, one scale (2026-10-25, operator direction).** Back-office and shop-web now render the SAME
  shell - `StaffShell` in `@effy/web-kit/console` (sidebar with groups/sub-pages/counts/search/environment tag,
  64px header with breadcrumb, account menu; nav model `StaffNavGroup`) - and BOTH wear the shop's touch scale
  (`@effy/design-system/backoffice/touch.css`: 44px controls, 15px body, 40px sidebar rows) and frame styles
  (`backoffice/shell.css`, moved from back-office; `--header-h` 64). `ConsoleShell`, `NavList`, `MobileNavBar`,
  `ConsoleUserMenu` and back-office's own `AppSidebar`/`SiteHeader`/`NavUser` are deleted. ⚠ shop-web lost its
  bottom tab bar (below 768px both use the menu sheet; 768–1023 the 96px labelled rail) and its header subtitle
  line; its always-on "Live" chip is now back-office's quiet pill (shows only when updates are off).

**098-product-variants - Product Variants: Sizes, Flavours, Per-Variant Stock and Unit Pricing.** ✅ **BUILT
2026-10-22 - COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** A product is now its shared details plus one or more **variants**
(up to two options such as Size and Flavour, up to 20 values each, up to 50 variants). Each variant has its own shop
price, "was" price, SKU, barcode, weight, pack size, stock and optional picture; a product sold one way has exactly
one variant and no selector. Spec, plan, tasks: [specs/098-product-variants/](specs/098-product-variants/tasks.md).
- **Data** (`db/migrations/20261026090000_product_variants.sql`, ONE-WAY): `product_option`, `product_option_value`,
  `product_variant`; the product loses its price, codes, weight and stock columns and gains `unit_basis` and a
  listing summary (`list_price_amount`, `list_compare_at_amount`, `price_varies`). Cart lines, saved-for-later
  lines, order lines (+ `variant_label`, `sku`, `gtin` snapshots) and stock movements name a variant through a
  composite FK `(variant_id, product_id)`; a saved item remembers one (`customer_saved_item.variant_id`, SET NULL).
  ⚠ The migration **refuses to run** while any product, order or cart row exists - the purge script comes first.
- **One writer each** (`@effy/edge-shared/catalog`): `applyVariantSet` (options/values/variants; a variant left
  out of a draft is deleted, of a live product REMOVED and kept), `priceVariants` (the product's ONE margin prices
  every variant), `setVariantState` (on/off/remove, immediate; the last active variant cannot go - 409),
  `refreshListing` (the summary; lowest ACTIVE price, never moved by a sale). Stock columns stay with the 054 stock
  writers; `finalize` locks and deducts per variant. `catalog.guard.test.ts` fails a second writer.
- **Approval**: a draft is edited in place; a live product's edits propose the WHOLE option/variant set, applied at
  approval. Taking a size off sale never waits. Back-office review shows every size priced under the margin as
  typed (`ReviewVariants`).
- **Routes renamed one for one**: cart lines and stock are keyed by `{variantId}`; saved items and lists stay keyed
  by product. New: `POST /shop/v1/products/{id}/variants/{variantId}/state`. Saved/list writes accept `variantId`.
  A saved item's `variantId` is **the size "Add to cart" adds** (remembered, else the only one; null = choose).
- **Unit pricing**: `unitPrice` computed by the platform (`unitPriceCents`, whole cents, half up) and only SAID by
  clients; the words and cases are pinned by `unit-price.fixtures.json` (TS + the app's `UnitPriceWordsTest`).
- **Surfaces**: shop-web (Sizes & prices step and editor, Sizes table with immediate on/off/remove, stock per size,
  labels and barcodes on order/pick/label lines); back-office (review sizes, stock per size, order and refund
  labels); customer-web and the customer app at parity ("From", "Choose" on multi-size tiles, the selector with
  sold-out sizes struck through, unit price, labels in cart/checkout/receipt, saved/lists remember the size,
  `ProductGroup` JSON-LD on the web). Driver manifest, receipts email and documents name the size in the line.
- ⚠ **Carts from before 098 are DROPPED** on both clients (web storage key `effy:cart:v3`, app cart schema 2) -
  they named products and the catalogue was started afresh, so a guessed size would be a wrong one.
- ⚠ **026's mobile-guard ban on size pickers was lifted** (`scripts/mobile-guard.sh`): it kept the UI kit's apparel
  picker out; 098's selector is drawn from the product's own options.
- **Defects found while building**: (1) the migration's DROP COLUMN failed on the shop-ops trigger that depended on
  the column - the trigger is dropped and recreated around it; (2) a plain combination unique index refused a size
  re-added after removal, and value FKs on removed variants blocked deleting an option - now a partial unique index
  and SET NULL FKs; (3) validation that ran a query first aborted the caller's transaction on a malformed id - the
  pure rules now run before any query; (4) customer-web's product page kept per-size prices in its MINUTES-long
  content cache - sizes are now part of the live read (`LIVE_FIELDS`, guarded); (5) a BigInt literal in
  `unit-price.ts` failed customer-web's compile target; (6) the app's saved list could not add a single-size
  product with nothing remembered until the DTO's `variantId` meant "the size to add".
- **Verified**: every edge-api unit suite, shop-web 509, back-office 390, customer-web 717 (+ production build,
  every route within the bundle budget), shared-types 217, customer app host tests 440 + iOS compile, design-system
  and mobile guards, gateway capacity. Container suites run green for the 098-touched areas, incl. new
  `catalog/variants.container.test.ts` (writers, pricing, state, two payments for the last unit of one size),
  `shop/products/variant-change.container.test.ts`, cart/promotion/checkout/order-line cases. ⚠ Failing for reasons
  older than 098: shop attention (`shop_role` has no `id`), admin go-live (schema bounded before 085), the orders
  read test's hand-built schema (`round_opens_at`), commerce checkout "079 P9".
- **OPERATOR STEPS (dev only, in order)**: commit; `psql "$DSN" -f db/reset/098_purge_catalogue_dev.sql` (refuses a
  database whose name lacks "dev"); `make db-up ENV=dev`; `psql "$DSN" -f db/seeds/084_storefront_catalogue_dev.sql`
  then `psql "$DSN" -f db/seeds/098_variant_catalogue_dev.sql`; `make edge-deploy ENV=dev SERVICE=…` for
  `storefront`, `commerce`, `shop`, `catalog`, `inventory`, `inventory-staff`, `orders`, `driver`, `fleet`,
  `notifications`, `admin-promotions` - ALL before dev is used; then shop-web, back-office, customer-web; then a new
  customer app build. Walk [quickstart.md](specs/098-product-variants/quickstart.md).
- **AMENDMENT (2026-10-22, after the first dev walk) - Effy codes and a clearer grid (FR-027/028).** Every variant
  now has Effy's own permanent code, `V` + 6 from the package-code alphabet (e.g. `V7K3Q9M`), generated by the
  database (`20261027090000_variant_code.sql`; backfills existing variants) and snapshotted on order lines
  (`order_item.variant_code`). The `V` and length keep it apart from bag codes in scan-to-find. The shop's `sku` is
  now labelled "Your code" (optional); lines read "Effy code · your code" (`shop-web/fulfillment/codes.ts`).
  Searches (storefront, shop products, promotion products) match the code. The variant grid gained column help,
  errors only after a cell is left or on Next/Save, and "Apply first to all" for price and weight. Defect found:
  printed pick lists (Today and the order screen) dropped the size label - fixed. **Operator**: `make db-up
  ENV=dev`, then deploy `commerce`, `shop`, `catalog`, `storefront`, `orders`, `admin-promotions`, then push.
- **AMENDMENT 2 (2026-10-22) - sizes are counted; stock always names its size (FR-029).** A new variant now starts
  **tracked at 0** (`applyVariantSet`), so it cannot be bought until the shop adds stock; migration
  `20261028090000_variants_counted_by_default.sql` converted every existing untracked size the same way (a
  `tracking_enabled` movement each) - ⚠ dev sizes are unbuyable until stocked. Defects found reviewing stock after the
  first walk: (1) the product header's Receive/Add stock wrote to whichever size the Inventory section had selected
  and never said which - dialogs now name the size and the header chooses it; (2) Today's low/out-of-stock rows were
  keyed by product (two sizes collided; Restock opened no size) - now `variantId`, opening `?size=`; (3) stock
  notifications tracked occurrences per PRODUCT, so restocking one size could close another's alert - now per size.
  **Operator**: `make db-up ENV=dev`, deploy `shop`, push; then add stock to the sizes you want to sell.
- **Stock table (2026-10-22).** shop-web's Inventory tab is now ONE table of every size: type a delivery ("Add
  received") or a stocktake ("Set count") against any sizes and Save once (`StockTable`, rules in `stockPlan.ts`). It
  writes through the existing per-size stock routes - no new route - one size after another; a refused size keeps its
  number, saved sizes clear, so re-saving cannot add a delivery twice. Movements and rules stay per size below it.
- ⚠ **DEPLOY GOTCHA (hit 2026-10-22): an HTTP API cannot rename a path variable in one deploy.** CloudFormation
  creates `…/cart/items/{variantId}` before deleting `…/cart/items/{productId}`, and API Gateway refuses two
  variables at one level (409 "conflicting variable on the same hierarchical level"); the `commerce` stack rolled
  back. Fix used: delete the five old `/commerce/v1/cart/{items,saved}/{productId}…` routes with
  `aws apigatewayv2 delete-route`, then redeploy `commerce` (CloudFormation's delete of the gone routes succeeds).
  Inventory's rename changed the literal segment too (`products` → `variants`), so it does not collide.

**096-parcel-labels-scanning - Order Package Labels, Scanning & Printed Documents.** ✅ **BUILT 2026-10-22 - COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked)**. Every physical
bag of an order now has its own permanent code and a professional carrier-style label; every hand-over is per bag and
on record; back-office can scan anything to find it and run a hub station; customers get a delivery note and, once Effy's
tax details are entered, an ATO-style tax invoice. Grounded in [research-08](docs/research/logistics/research-08-labels-scanning-documents.md).
Spec, plan, tasks: [specs/096-parcel-labels-scanning/](specs/096-parcel-labels-scanning/tasks.md).

- **Bags (US1)**: `package_parcel`, one row per bag; bag 1's code IS the package's 089 code (made at payment by
  `createFirstParcels` in `payments/finalize.ts`, backfilled by the migration - ⚠ no trigger: the shop trigger guard bans
  them). One code space (UNIQUE). Shops declare bags per temperature zone; a cold line needs a bag of its zone. ⚠ Once a
  label is printed only the LAST bag may be removed, and bag 1 never. Changes stop when a bag leaves the shop.
- **Labels (US10, US2)**: ONE renderer (`shop-web …/labels/render.ts`, SVG) for preview, browser print and ZPL; fixed
  blocks (service · deliver to · zone band · BAG n OF N · Code 128 of `EFY1:<code>` · QR · contact), self-tightening for
  long addresses, bars on the printer's dot grid, black and white only. ⚠ The recipient's name and address ARE on the
  label (reverses 089); the shop's name, prices, phone, window or day never are. Direct printing to Zebra printers via
  Browser Print; Settings → Printing per computer. Every print recorded (`label_print`) only AFTER it was sent; a portion
  cannot be marked ready until every bag's label is printed (and pack-scanned, where required).
- **Driver (US3)**: collect, hub check-in, load, door and return each account for EVERY bag (`expectedParcels` +
  `accountFor`, 409 `parcels_unaccounted`); one bag missing holds that bag, every bag missing holds the package (093's
  shape). Every read - accepted or refused - is recorded (`label_read`, one writer `recordReads`, with the server's own
  outcome beside the phone's). The app lists and scans bags; the shared scan rule has a Kotlin twin pinned to
  `scan-rule.fixtures.json`.
- **Shop pack scanning (US4)**: each bag scanned as packed; back-office's "Require pack scanning" switch per shop
  (`PUT /fleet/v1/shops/{id}/pack-scanning`, the one writer; audited). Courier hand-overs are recorded per bag.
- **Back-office (US5, US6)**: scan anywhere (a handheld scan on any page opens the bag's order, highlighted; typed codes
  through ⌘K) via `GET /orders/v1/admin/lookup`; the **hub station** (`/hub`, admin/manager - `GET /fleet/v1/hub/expected`,
  `POST /fleet/v1/hub/checkins`): the driver's own rules, the last bag of a run closes it as hub staff's; order detail
  shows each bag with its hand-overs (shop and hub staff said by role); Exceptions name the held bag; a held bag reads
  "Problem" to staff only; the **hand-over report** (`/reports/handovers`): scan/typed/by hand overall, per shop, per
  driver, refused reads, missing bags, ⚠ exceptions per 1,000 hand-overs (an exception = a refused read that is not a
  repeat, or a bag declared missing - the spec did not define one).
- **Delivery note (US7)**: digital only - merged by product NAME across packages (two shops' listings of one thing are
  two rows; keeping them apart would leak the supplier count), no price, no shop; on the order page (web and app) and
  linked from the delivered email; PDF by `pdf-lib` in the Lambda. 409 `not_delivered` until every coming package arrived.
- **GST status (US9)**: `product.gst_status`, ONE writer `setGstStatus` (history in `product_gst_change`, via
  create/direct/review/bulk; `documents.guard.test.ts`). Required to create a product; a live product's change is
  PROPOSED and reviewed (067); back-office "GST missing" tab with bulk set; frozen onto `order_item.gst_status` at checkout;
  while invoices are on, an unclassified product is refused at the intent (409 `product_unavailable`, alarm).
- **Tax invoice (US8)**: issued ONCE on the customer's first request (never on page view - so the optional business name
  and ABN, FR-085, can be given first), from a frozen snapshot; numbered `EFY-INV-000001`; GST = round half-up of taxable
  ÷ 11 over the invoice; fees per `business_tax.fee_treatment`; points listed as a payment; the buyer printed at $1,000+;
  one adjustment note per settled refund. ⚠ **Nothing is issued until the operator enters the legal name, ABN (checksum
  validated) and fee treatment in back-office → Settings → Tax AND every live product is classified** - customers are
  told "not available yet" and `TaxInvoiceRequestedWhileDisabled` alarms. Orders from before 096 get no invoice.
- **Defects found while building**: the user's `git stash` removed every untracked 096 file mid-build - all rebuilt from
  the session (docs replayed from the transcript); the migration's version clashed with 097's (renamed
  `20261024090000`); ⚠ `product_gst_change` referenced `product` without a cascade, so deleting a draft product would
  fail - fixed by a SECOND migration (`20261025090000_gst_change_follows_product.sql`) because the first may already be
  applied; the hub station's nav key collided with Delivery's "hub"; the restored check-in core tripped the storefront
  availability guard (courier service, exempted with a reason).
- **Gateways**: shared 173/300 (58%), staff 198/300 (66%).
- **Verified**: whole-repo typecheck (26 tasks); with containers - edge-shared 1072 (incl. new labels, documents, GST,
  tax-invoice and guard tests), shop 496/497, driver 224/224, fleet 335/335, catalog 46/46, commerce 341/342, orders
  111/121, admin 232/238; shop-web 505, back-office 389, customer-web 711, shared-types 201, web-kit 143; driver app 160
  and customer app host tests (incl. the scan-rule fixture and the documents ViewModel); the delivery-word, refresh-timer,
  legacy-delivery, driver, mobile, emerald/jade and design-token guards.
- ⚠ **PRE-EXISTING failures, not caused by 096** (as recorded under 097): commerce checkout "079 P9" (085's `promise`);
  admin go-live (6) and orders `repository.container` (10) build from migrations before 085; shop `attention`
  "recipients from the platform record".
- **⚠ Open - operator**: (1) commit; (2) `AWS_PROFILE=ef make db-up ENV=dev` - `20261024090000_parcels_scanning_documents.sql`
  and `20261025090000_gst_change_follows_product.sql` (and 097's if not yet applied); (3) straight away
  `make edge-deploy ENV=dev` `SERVICE=commerce` FIRST (bag 1 at payment), then `driver`, `shop`, `fleet`, `orders`,
  `catalog`, `admin` - ⚠ between the migration and these deploys driver hand-overs fail and newly paid orders get no bag 1;
  (4) web consoles and storefront deploy on push; rebuild the driver and customer apps; (5) `AWS_PROFILE=ef make apply
  ENV=dev` for the two new commerce alarms; (6) enter Effy's legal name, ABN and fee treatment (confirm the fee treatment
  and rounding with the accountant), classify every product, then turn invoices on; (7) the walk in
  [quickstart.md](specs/096-parcel-labels-scanning/quickstart.md).

**097-same-day-by-postcode - Delivery Today, Postcode by Postcode.** ✅ **BUILT 2026-10-21 - COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** Each postcode on Effy's list now says whether a window TODAY may be sold there (default: offered). Staff
switch far postcodes off in bulk from Delivery → Coverage; customers there get Standard delivery from the next
delivery day, with no new wording. Spec, plan, tasks: [specs/097-same-day-by-postcode/](specs/097-same-day-by-postcode/tasks.md).

- **The fact**: `delivery_zone_postcode.today_offered boolean NOT NULL DEFAULT true` (migration
  `20261023090000_coverage_today_offered.sql`). ⚠ **Per postcode, never per group** - a group still decides nothing a
  customer sees. ⚠ **Read only through `public.coverage_for_postcode`**, which gained a sixth result column (dropped and
  re-created: its result columns changed); `coverageForPostcode` returns it as `Coverage.todayOffered` (true when not
  listed, where it restricts nothing). `coverage.guard.test.ts` unchanged - no new reader of the list's table.
- ⚠ **THE WHOLE RULE IS ONE ABSENCE: `effyDays(now, lookahead, noWeekdays, noDates, todayOffered)` leaves today OUT**
  for such an address (all five arguments now required - a defaulted flag is how a new caller would sell today
  everywhere). Every path that sells or changes an Effy window builds its days there, so with no other change:
  no `same_day` day in the quote → no Same-day section on web or app (both already render "no today" as no section,
  so installed apps are correct); no "Delivery today" surcharge; "as soon as possible" lands on a later day; a stale
  choice of today is refused at the intent (`date_unavailable`, which re-quotes); back-office move-to-Effy and
  re-time neither list nor accept today (`override.ts` `windowsNow` / `bindEffyWindow`, `window_unavailable`). The two
  staff calendars not about an address (`fleet` dispatch, `fleet` slots) pass `true`.
- **Rejected** (research R3): a new `judgeWindow` verdict - today would still be listed, so the customer would read
  "No windows left today." in a Same-day section; marking today `nonDelivery` - they would read "We don't deliver
  today.", which is false. Both are new customer wording; the absence is none.
- **A held place and a placed order keep what they bought** - the hold is not re-judged, bookings are not touched.
- **Staff**: no new route. `GET …/coverage` gains `todayOffered` per row, `counts.todayNotOffered`, filters
  `today=offered|not_offered` and `minKm` (refused when malformed, never ignored); `PATCH …/coverage/postcodes` takes
  `todayOffered` for up to 500 postcodes, all-or-nothing (404 `not_listed`), one `coverage.postcode.today` audit row
  naming only what changed; `POST` takes `todayOffered` (default true, audited in `after`); the checker returns it
  (null when not listed). Back-office: a Delivery today column, "Farther than" (10/25/50 km) and "Delivery today"
  facets, select-all-shown, an "Offer / Don't offer" bulk control, an "Offer delivery today" box in Add places, a line
  in the checker. Customer service reads it all, changes none.
- **Verified**: whole-repo typecheck (26 packages); edge-shared 1019/1020 with containers (the one failure,
  `parcel-return` "round not finished", is a 10 s timeout under parallel load and passes alone); edge-commerce 333/334
  (new: today absent, ASAP later, stale today refused, held place kept); edge-admin coverage 28/28 (new: bulk switch,
  filters, audit once, all-or-nothing, add, checker); edge-fleet 330/330; override container 14/14 (new: move/re-time
  refuse today); orders delivery-move 4/4; back-office 378/378; shared-types picker 16/16 incl. a new fixture case,
  and the customer app's Kotlin picker test against the same fixture (`testAndroidHostTest`); the delivery-word,
  refresh-timer and token guards.
- ⚠ **PRE-EXISTING failures met while verifying, NOT caused by 097 and not fixed here**: `commerce`
  checkout "079 P9" expects an order's `delivery` without 085's `promise` field; `admin` go-live (6) and `orders`
  `repository.container` (10) build their database from migrations that stop before 085 (`any_time`,
  `delivery_promise` missing).
- **⚠ Open - operator**: (1) `make db-up ENV=dev`; (2) `make edge-deploy` `SERVICE=commerce`, `orders`, `admin`, `fleet`
  (any order, after step 1); back-office deploys on push to `dev`. ⚠ **Switch no postcode off until `commerce` AND
  `orders` are deployed** - an undeployed one keeps selling today everywhere. (3) The walk in
  [quickstart.md](specs/097-same-day-by-postcode/quickstart.md) §3.

**095-promotion-skins - Promotion Skins: Designed by Staff, Chosen per Placement.** ✅ **COMPLETE IN DEV 2026-10-21** -
migrated, deployed and signed off by the operator ([SIGNOFF.md](specs/095-promotion-skins/SIGNOFF.md)). Two defects
found at deploy, both fixed: the admin stack passed CloudFormation's 500 resources (promotion routes → stack
`admin-promotions`), and the website's hero/offers/aisles menu failed (React #441: a server component called a
`"use client"` export - `isDesigned` now lives in `skin-designed.ts`). Spec, plan, tasks: [specs/095-promotion-skins/](specs/095-promotion-skins/tasks.md).

- **A skin is data**: one of six layouts (panel, header card, full picture, picture beside text, tile, strip) plus a
  settings document - background colour or picture with a tint, label, headline, supporting line, button, code chip,
  decorations, corners, spacing, outline, optional dark colours for the app. Declared ONCE in
  `@effy/shared-types/promotion-skins.ts` with `validateSkin`, `skinContrast`, `skinGeometry`, `pickPicture`.
- ⚠ **Any colour, readability enforced on the server** (constitution **v3.6.0**: skins are CONTENT, their colours
  stay inside the skin's frame). The admin service refuses an unreadable skin (422 `skin_unreadable`, naming each
  pair); text over a picture is judged on its tint over pure black AND white, so any picture reads.
- ⚠ **`classic` is a built-in skin meaning "draw this place as before 095".** Today's looks pick colour and icons by
  POSITION (hero green; side cards blue/purple; offers orange/rose/red), which one skin per group cannot reproduce, so
  every group defaults to Classic and nothing changed for shoppers on release. Five starter skins (`starterSettings`)
  are seeded to pick or duplicate. Classic is never updated or removed.
- **Placement**: a group has a `size` and `default_skin_id` (+ optional `default_code_skin_id`, as the Offers page
  draws coded promotions differently); a member may choose `skin_id` and `image_id`. Resolution is in the shared
  group read (`shared/src/promotions/skins.ts`): member → code default → default; picture: chosen → best fit for the
  layout → none. A skin whose layout does not fit the group's size is refused (`skin_does_not_fit`).
- **Pictures**: up to 10 per promotion under the public `promotions/` prefix (presigned upload, size read from the
  stored file, ≥ 320 px), description required, focus point. The existing `media` worker makes the WebP copies.
- ⚠ **One web renderer, two apps**: `@effy/web-kit/promo-skin` (`PromoSkin`) draws skins on customer-web AND in
  back-office's editor and group previews; no Tailwind or token in it (guarded). The app's `PromoSkinView.kt` is held
  to the same numbers by `promotion-skins.fixtures.json` (embedded in `PromoSkinFixture.kt`).
- ⚠ **The app reads a skin leniently** (`decodePromotionGroups`): kotlinx fails a whole response on an unknown enum,
  so the skin is decoded separately and dropped if this build does not know it - the promotion is drawn in the app's
  own look. 094 builds ignore the field.
- **`mega-nav`** (size small): the website's All aisles menu now reads it (public read only), seeded with what the
  menu showed (`home.banners` = home-hero + home-between).
- **Routes**: admin +10 (skins ×6, pictures ×4); group PATCH/PUT extended (094's `promotionIds` keeps each
  member's choices). Admin gained `MEDIA_PUBLIC_BASE_URL`; `media-public.guard.test.ts` allows `admin/src/promotions/images.ts`.
- **Found while building**: regenerating the Kotlin contract swapped two generated names (`BannerDTO.target` is now
  `TargetClass`); `CatalogMappers.kt` maps both. The 094 migration container test now stops before stage C.

**Operator steps** (in order):
1. `AWS_PROFILE=ef make db-up-one ENV=dev` - `20261022090000_promotion_skins.sql`.
2. `make edge-deploy SERVICE=admin ENV=dev`, THEN `SERVICE=admin-promotions` (new stack - the promotion routes split out of `admin`, which hit CloudFormation's 500-resource limit at 533), then `storefront`, then `commerce`.
3. Build back-office and customer-web (Amplify), then the customer app.
4. Walk [specs/095-promotion-skins/quickstart.md](specs/095-promotion-skins/quickstart.md); T026 (release-day
   screenshots identical) is the operator's comparison.

**094-promotions-rebuild - Promotions Rebuilt: a Full Promotion System, Grouped for Display.** ✅ **COMPLETE IN
DEV** - built 2026-10-20; migrated, every service and client deployed, the customer app built, and the
quickstart walked by the operator. Only stage C (removing the old tables) is open. Spec, plan, tasks: [specs/094-promotions-rebuild/](specs/094-promotions-rebuild/tasks.md).

- **The 027/028/029 one-code model is replaced.** A promotion is one of four kinds:
  - **cart**: a percentage with an optional cap, or an amount;
  - **item**: chosen products, categories or brands;
  - **buy X get Y**;
  - **delivery**: free, a percentage or an amount, for Effy delivery, courier or both.

  It is **automatic** or applies with a **code** (one shared code, or batches of single-use codes). It can
  be limited to everyone, a first order, new customers or chosen customers, and by minimum spend or
  quantity, dates, days and hours. It can be capped by total uses, uses per customer and a budget. It
  either **combines** with other promotions or not.
- **State is never stored.** `public.promotion_state()` is the one definition: draft, scheduled, active,
  paused, used up, out of budget, ended or archived.
- **One evaluator.** `@effy/edge-shared/promotions/engine.ts` works out every discount:
  - reductions in the order item → buy X get Y → cart → delivery;
  - rounding down per line, and largest-remainder allocation across lines;
  - when promotions don't combine, the shopper gets the larger discount, then the one ending soonest, then the oldest.

  The cart read, the payment intent, the quote and the back-office preview all call it.
  `promotions.guard.test.ts` fails a second reader, a second writer of `promotion_use`, or any shop read of a promotion.
- ⚠ **Uses are held at the payment intent under a row lock and confirmed at payment.** 027 counted only
  paid orders, so the last use could be sold twice. Payment failure, an expired hold, a newer intent or
  cancellation before fulfilment releases a use. A late payer is still confirmed.
- **An order keeps what it was sold.** `order_promotion` keeps a snapshot of each promotion;
  `order_item.discount_amount` keeps the cents each line lost; `order.delivery_discount_amount` keeps the
  delivery discount. `order.discount_amount` stays the goods total, so its existing readers work unchanged.
- **Refunds.** A part refund returns the line's *paid* share (R8); before this it returned the shelf price.
- **The price the shopper saw is the price charged.** The intent compares `expectedDiscount` and answers 409
  `promotions_changed` with the cart. Clients built before 094 send nothing and are not checked.
- **Display groups** replace the advertise switch, the placements and the artwork editor.
  - The starting groups are `home-hero`, `home-side`, `home-between`, `offers` and `cart`. Advertised codes were copied into them.
  - `GET /storefront/v1/promotion-groups?keys=` is public and listing-cached; `GET /commerce/v1/promotion-groups?keys=` is the signed-in, personal answer.
  - `home.banners` is kept for installed apps and built from the groups.
  - Customer-web and the app read groups. Products show offer badges.
- **Back-office.** Promotions has state tabs with counts, filters, and one editor page for every kind with a
  live summary. Each promotion's page has lifecycle actions, Shown in, Customers, Codes (with CSV export),
  Performance and History. Display groups have their own pages for ordering and a preview of what a
  shopper sees, with why each hidden promotion is hidden.
- **Shops.** The shop money panel keeps the order's discount total. `promoCode` is now always null
  (deprecated - compatibility), and shop-web no longer names the code.
- ⚠ **Triggers were written and then removed.** The shop trigger guard forbids triggers that can abort a
  write. FR-020 (fixed once used), the fixed group key and the headline rule are enforced in the admin
  service inside the write, under the promotion row lock.
- **Verified.** Container tests (Docker) covered:
  - the migration copy and every state;
  - ten concurrent holds on the last use, budget overspend and a single-use code race;
  - cart total = charge = order records, held → confirmed, a paid-share refund, and 409 when a promotion ends;
  - admin lifecycle, frozen fields, stale edits, groups and preview, chosen customers, code batches and performance;
  - storefront groups, the public promotion page and product offer badges.

  Unit suites pass in every service, customer-web (700), back-office promotions and the customer app's host tests.
- **Stage C done.** The old promo tables were dropped by `20261021090000_remove_promo_code.sql` (applied to
  dev). The app does not send `expectedDiscount` yet; it is optional.
- **Operator steps (dev)**, in order:
  1. `make db-up ENV=dev` (or `db-up-one`) for `20261020090000_promotions_rebuild.sql`.
  2. `make edge-deploy SERVICE=admin ENV=dev`.
  3. `storefront` and `commerce`, together.
  4. `orders`, `notifications` and `shop`.
  5. Back-office, customer-web, then the app.
  6. Walk `specs/094-promotions-rebuild/quickstart.md`.

**093-driver-work-sequence - Driver Work in One Order, and Trips That Join Up.** ✅ **BUILT (2026-10-17); COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** Research: [research-07](docs/research/logistics/research-07-driver-task-sequencing.md)
(Onfleet Route Load, Bringg linked tasks, Track-POD load check, Amazon Flex/DSP, Shipsy hub exceptions). Spec,
plan, tasks: [specs/093-driver-work-sequence/](specs/093-driver-work-sequence/tasks.md).

- **The order of work is enforced BY THE SERVER** (`driver/src/work/sequence.ts`, one gate per step, 409 with a
  sentence): check-in after every shop is settled (`stops_outstanding`); nothing on a drop before the van is
  loaded (`run_not_loaded` - loading is now the ONLY writer of `out_for_delivery`, per-drop "Start this drop"
  removed); no load while holding collected-not-checked-in or failed-not-returned parcels
  (`finish_collection_first` / `return_parcels_first`); no collect with deliveries in the van
  (`finish_deliveries_first`). A dispatcher may waive the cross-run gate for ONE run with a reason
  (`round_sequence_waiver`, `POST /fleet/v1/dispatch/rounds/{id}/waive-sequence`). `sequence.guard.test.ts`
  fails a progressing route that skips its gate (proven by removing one).
- ⚠ **A collect settles ONLY the packages it names** (US2). "Absent means collected" let a package added to
  the stop while the driver stood at the counter be recorded as in the van. `packages` is now required; an
  unnamed one stays `assigned`, the stop stays open, the response carries `remaining`, the app re-reads the stop.
- **Trips join up** (US3): the delivery gather returns `collected_by`; `planWave` prefers the collector for
  delivery when they pass every gate, after the keep-an-order-together rule ("collected it, continuing to
  delivery"). ⚠ Correction to research-07 S4: a loaded (in-progress) delivery round was ALREADY never added to.
- **Missing packages are declared, never assumed** (US4): loading takes `notLoaded` (reason; "other" needs a
  note), check-in takes `missing`. Each writes `package_hold`; a load declaration removes the package through
  the one writer `removeAssignment` (empty drop / empty planned run go with it). `heldSql` keeps open and
  `lost` holds out of BOTH gathers; dispatch resolves Found (planned again) or Lost on Exceptions. The app's
  "Mark all loaded" / "Check in without scanning" ask about every unscanned package (`core/scan/AccountSheet.kt`).
- **One worded stage per run** (`runStage` in shared-types, `ROUND_STAGE_LATERAL` in edge-shared): Today, run
  reads, dispatch day and round detail. Today shows **"Load the van"** as the first step (`loadStep`; `active`
  null). Round detail says "Worked out of order" (derived from `completed_at`). Exceptions lists overdue runs
  (`load_overdue_min` 20 / `checkin_overdue_min` 30, on Delivery days); the 5-minute pass announces a crossing.
- **Daily vehicle check** (US6): six items; `vehicle_check_due` / `vehicle_unsafe` eligibility reasons via
  `vehicleCheckStateSql`; `POST /driver/v1/vehicle-check`, `POST /fleet/v1/vehicle-checks/{id}/clear`.
  ⚠ **OFF BY DEFAULT** (`delivery_settings.vehicle_check_required`) - turned on before the app that asks is
  installed, every driver would get no work. Not on the readiness list yet (Exceptions + unassigned reasons only).
- **Found while building:** `one-ordering.guard` was already failing on `dev` (a `.sort(` in `delivery.ts`);
  the 069 delivery-days defaults test had never been given 085's `asapEstimate`; the drop-progress fixture seeds
  delivery packages `picked_up`, so loading reads `('assigned','picked_up')` like the proof path.
- **Verified:** driver 224/224 and fleet 328/328 against real PostgreSQL; shared, back-office 390; app 310 host
  tests, Android + iOS builds; driver-guard, delivery-words, refresh-timer, design-system guards; gateway
  capacity (+1 shared, +3 staff). Held-exclusion and gate guards negative-proven.
- **Operator steps:** `make db-up ENV=dev` (`20261017100000_driver_work_sequence.sql`) → `make edge-deploy
  ENV=dev SERVICE=driver` and `SERVICE=fleet` → back-office → the driver app (⚠ the app and `driver` must ship
  together: the collect body and drop status changed, with no compatibility kept - the app has no installed
  users). Then walk `specs/093-driver-work-sequence/quickstart.md`; turn the vehicle check on when ready.

**092-driver-mobile-redesign - Driver App Redesign.** ✅ **BUILT (2026-10-16). COMPLETE IN DEV (operator-reported 2026-10-23: deployed and walked).**
Driver backlog G1–G3 with E1–E5, F1 and the scanning screens H6–H11. Built from the canvas
`docs/reference-screens/Effy Driver Mobile v2/` (61 artboards). Spec, plan, tasks:
[specs/092-driver-mobile-redesign/](specs/092-driver-mobile-redesign/tasks.md).

- **REV 2 (2026-10-17) - matched to `docs/reference-screens/Effy Driver redesigns/` (PNG + HTML). ⚠ NEEDS
  `make edge-deploy SERVICE=driver ENV=dev`** - the app reads new optional wire fields; an old service
  leaves them empty and the screens fall back (no map, no progress line), nothing breaks.
  - **Navigation:** the tab bar (`DriverTabBar`) shows on the three tab roots only; every inner screen is
    full-screen with "‹ Parent" + centred title. Return-to-hub is its own screen (`ReturnHubRoute`).
  - **Run map (decision D25):** `core/map/RunMapView.kt` draws the schematic map (seeded streets, legs,
    van, pins, legend; animations off under reduced motion and on a past run). Points come from
    `driver/src/work/run-map.ts` only - postcode places + the hub's point; no new data, no device position.
  - **Wire (all optional):** Today `progress` / `map` and richer card refs; run `map`; drop outcomes
    (street, completedAt, proof method, failure reason); returned parcels; History rows with street /
    proof / reason / window, run detail `map` + `window`, drop detail order / packages / window / reason.
  - **Screens restyled:** Today (all states), collection run, shop stop, hub check-in + result, delivery
    run, drop, scanner panels, Delivered / Not delivered / Can't deliver / Left safely, History + past run +
    past delivery, Account, sign in.
  - **Paired Bluetooth scanners (2026-10-17):** every scanning screen listens for a keyboard-style scanner
    (`core/scan/HardwareScanner.kt`) - a label counts the moment `EFY1:` + 6 characters has arrived
    (Enter, Tab or no suffix), recorded as a SCAN, through the same `ScanRule` as the camera. Caps Lock
    and a stray key before the scan are tolerated; a key event with no character (iOS) is mapped from
    the key. The type-a-code sheet no longer mangles a scan typed into it (it kept "EFY15M"). Verified:
    `KeyboardWedgeTest`, iOS UI tests with real key presses, and `adb input` on the Android emulator.
  - **Debug-only design gallery:** `androidApp/src/debug/.../DesignGalleryActivity.kt` renders each screen
    from sample data - `adb shell am start -n com.effyshopping.driver.mobile/.DesignGalleryActivity -e
    screen today` (today, today-delivery, today-return, today-off, collection-run, shop-stop, scan-shop,
    hub, hub-done, delivery-run, drop, delivered, not-delivered, return, history, past-run, account).
    Never in a release build.
  - Verified: Android + iOS builds, host tests, driver service 205/205 (container), the location guard,
    driver / delivery-words / refresh-timer guards. **Not walked on a device against dev.**

- **The driver app wears the storefront identity (constitution v3.5.0)** like the customer app (087): Geist
  bundled, Lucide icons, Effy blue for actions, Effy green only for done, **problems black with an icon -
  never red or orange**, light and dark. `gen-compose-theme.mjs`'s driver target reads `storefront/tokens.css`;
  `EffyStorefrontShape`; driver `EffyRoles`. `scripts/driver-guard.sh`: no colour literal in a screen, no
  red/`colorScheme.error`/warning, no money, no Map/Activity.
- **A driver kit** in `core/presentation/` (app-local): buttons (primary/outline/ghost/problem), pinned action
  bar, rows and bordered groups, status pills (the canvas's eight words), alerts (muted/info/problem),
  connection banners in ONE order (`driverBanners`: offline → waiting → refused → live paused), sheet,
  snackbar, states, skeleton, large-title / inline bars, text field, choice rows, progress, swipe-to-confirm.
  Every overlay is a sheet.
- **Three tabs** - Today · History · Account. ⚠ **Removed**: Map (`features/map`, `EffyMapCanvas`, `MapRoot`),
  the activity feed (`features/activity`, `ActivityRoute`, `SettingsActivitySeen`), the placeholder framework
  (`core/placeholder`, every `PlaceholderData.kt`, its guard test), day stats and the shift timer,
  `AppearanceScreen` (inline in Account), `ShopProblemScreen` (a sheet), `EnRouteScreen`, `ArrivedScreen`.
  The activity route stays on the server for old builds.
- **Two taps per drop** (E2, R5): Scan to deliver → "How did you hand it over?" → proof. ⚠ **Arrival is still
  recorded** - `DeliveryViewModel.deliver` sends `arrived` silently BEFORE the proof (both queued in order
  offline); an arrived drop is not moved again. "Load the van" (090's route) replaces per-drop start.
- **Scanning screens** (`core/scan/ScanPanel.kt`, H6–H11): camera, torch, Type a code, a banner per read, a
  count, every package tickable by hand, and a 3-second auto-complete bar with Undo. A beep/buzz for a package
  that counts, a low tone + long buzz for the hard stop (`ScanTone`, silent mode respected). Wired at the shop
  (S1), hub with per-package sort words (S2), load (S3), door (S4) and return (S5). Each hand-over sends each
  package's method; an unscanned collected package is recorded `manual`.
- **Server (driver, additive)**: `DeliveryDropDTO.customerPhone` - the checkout phone, **open drops of the
  caller's round only** (F1, Call button); `HubCheckinResponse.nextCourierPickupLabel` - the default courier
  service's next pickup in server words; `PackageHandover.packageCode` - a hand-over may name a package by its
  label code (resolved against the hand-over's own packages; a foreign code names nothing).
- **Completing pass (same day)**: Today shows dispatch's change note with "Got it"
  (`TodayDTO.changedNote` - the round's `changed_note`, already read, now sent); History → a run lists its
  stops and how each ended (`HistoryDetailDTO.stops`) - ⚠ **this also fixes a live defect**: a run's detail
  looked its id up as a STOP and was always "not found"; after check-in the screen says when the delivery run
  opens; snackbars for collected / van loaded / parcels checked in; push slides in, pop slides out, tabs fade,
  nothing moves under reduced motion; buttons give to 97% on press; the hub scan lists load-now first.
  Tidy: mobile-kit's `SwipeToConfirm` and `ClassSummaryRow` deleted; E7 `Phase.SAME_DAY_DELIVERY` →
  `Phase.DELIVERY` (the wire keeps `same_day_delivery`).
- **Launch, as the customer app (same day)**: the driver app now takes its icon and splash from
  `@effy/brand`, with ITS OWN MARK - `src/logo-driver.svg`: the same "e.", its full stop a small Effy-blue
  STEERING WHEEL (colourway `driver`: dot #1d4ed8; targets carry `mark: "driver"`). ⚠ The brand tests that
  asserted the driver app was OUT of scope (024 FR-020) and that there is ONE colourway now assert the
  driver app gets the customer app's slots from the driver mark, and nothing else uses it. Android: adaptive icon with the monochrome layer, `Theme.Effy.Splash` (core-splashscreen),
  `installSplashScreen` removed instantly; iOS: `UILaunchScreen` (LaunchLogo on LaunchBackground),
  `INFOPLIST_KEY_UILaunchScreen_Generation = NO`, light/dark/tinted app icons. Then `DriverIntro` - the
  customer app's "e. → effy." intro, copied, with the wheel leading as the full stop (blue → the app's
  blue) and "DRIVER" fading in beneath the finished word - hands over once the session is known; the old `SplashScreen`
  is deleted. ⚠ The launcher name was the developer string "driver-mobile" on BOTH platforms; it is
  "Effy Driver" now (`app_name`, `CFBundleDisplayName`).
- **Not drawn, no data**: "Navigate to the hub" - the platform holds no hub address (`HUB_LABEL` is a
  constant in `driver/service.ts`); it needs a hub record first.
- **Verified**: driver container tests (phone open/settled/blank, courier pickup label, code-named hand-over),
  driver unit + typecheck; driver-mobile host tests (kit words and banner order, Today states, two-tap order
  online and offline, load the van, scan methods on collect/check-in/proof, undo report); `assembleDebug`, iOS
  Kotlin + `xcodebuild`; driver-guard, delivery words, refresh timers, tokens + mobile assets.
- **Operator steps**: `make edge-deploy SERVICE=driver ENV=dev` (needs 088–090's migrations first), then the
  app build. Walk on a device: sign in, go on duty, a collection run by scan and by tick, hub check-in, load the
  van, a drop by scan (photo, left safely, signature), Can't deliver, return to hub, dark mode.

**091-handover-visibility - Scan Versus Manual Visibility.** ✅ **BUILT (2026-10-16). COMPLETE IN DEV (operator-reported 2026-10-23: deployed and walked).** Driver
backlog H12: three read-only views of 090's `package_handover`, each in the service that owns its screen; no
route, no migration. Spec, plan, tasks: [specs/091-handover-visibility/](specs/091-handover-visibility/tasks.md).

- **Order** (`orders`): each package lists its hand-overs oldest first - "Collected · scanned · Ada · time"
  (`AdminOrderPackageDTO.handovers`, back-office `PackageRows`).
- **Round** (`fleet` `readRound`): each stop counts its hand-overs on THAT round - "2 scanned · 1 typed".
- **Shop** (`admin` shop detail): `labelScanning` over the last 30 days - "8 scanned · 2 not scanned (20%)".
- ⚠ Nothing is inferred: no record shows nothing, never "by hand". Nothing reaches a customer, shop or driver.
- **Verified**: orders/fleet/admin container tests for each read; back-office 389. Pre-existing and unrelated:
  admin `go-live.container.test.ts` (6 - its schema lacks 085's `any_time`), orders 9, fleet 1 (as recorded above).
- **Operator steps**: `make edge-deploy SERVICE=orders|fleet|admin ENV=dev` → back-office. Data appears once
  drivers use the scanning screens.

**090-scanning-foundation - Package Scanning: Foundations.** ✅ **BUILT (2026-10-16). COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** Everything under the scanning screens (driver backlog H4, H5 and the platform halves of
H6–H10); the screens follow the redesign. Spec, plan, tasks: [specs/090-scanning-foundation/](specs/090-scanning-foundation/tasks.md).

- **One scan rule** (`core/scan/ScanRule.kt`, pure, offline): Accepted / AlreadyScanned / BelongsElsewhere
  (the hard stop, naming the other shop or "Drop n · Suburb") / NotOnYourWork / NotALabel. `ScanSession`
  holds a step's progress; `ScanContexts` builds each step (shop S1, hub S2, load S3, door S4, return S5).
- **One label reading, two languages**: `PackageToken.kt` is the Kotlin twin of `package-code.ts`; both are
  tested against `packages/shared-types/package-code.fixtures.json` (the app embeds a copy the TS test checks).
- **The camera reader** `PackageScanner` (expect/actual): Android CameraX → ML Kit **bundled**
  `barcode-scanning 17.3.0` (QR + Code 128 only; the one new dependency); iOS AVFoundation metadata output
  written in Kotlin/Native (no Swift bridge). Torch; labels only; `ReadDebouncer` 2 s per code. It draws only
  the camera - no screen uses it yet.
- **Hand-over record** `public.package_handover` (`20261016160000_package_handover.sql`): one row per package
  per hand-over (`collect` / `checkin` / `load` / `deliver` / `return`) with `handover_method` (scan / typed /
  manual); written by `work/handover.ts` inside each hand-over; optional on every request; a retry records once.
  ⚠ The column is NOT `method` - that name belonged to a column 083 dropped, and `schema-drift.guard.test.ts`
  tracks dropped names schema-wide (it failed on the first draft).
- **Hub instruction** per package on the collection run (`hubSort`, `work/hub-sort.ts`): LOAD NOW · window,
  SHELVE · day, COURIER BAY - 082's decision and words. ⚠ `kind` is a STRING on the wire, not an enum: a
  later kind must not fail installed builds' run read (the 088 lesson).
- **Load the van**: `POST /driver/v1/delivery/runs/{runId}/load` - every staged drop out for delivery in one
  action; later drops untouched; gated (072); idempotent by state. Shared gateway +1.
- **Verified**: shared-types 134, shared 944, driver 198 (incl. scan/hand-over/load container tests), fleet
  (all but the pre-existing slots-defaults test), driver-mobile host tests (ScanRule 10, token, debouncer),
  `assembleDebug`, iOS `xcodebuild`; change map, gateway capacity, delivery words, refresh timers, contract stable.
- **Operator steps**: `make db-up ENV=dev` → `make edge-deploy SERVICE=driver ENV=dev`. No app release needed
  until the redesign's screens use the reader; on a device, read a printed 089 label to check the reader.

**089-package-labels - Package Labels.** ✅ **BUILT (2026-10-16). COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).**
Driver backlog H1–H3: the prerequisite for scanning. Spec, plan, tasks: [specs/089-package-labels/](specs/089-package-labels/tasks.md).

- **Every package has a permanent 6-character code** - `shop_fulfillment.package_code`, generated by the
  database default `public.new_package_code()` (alphabet `23456789ABCDEFGHJKMNPQRSTVWXYZ`, no look-alikes),
  UNIQUE, CHECKed, backfilled row by row in `20261016150000_package_code.sql`. Never changed or reused.
- **One token definition** - `packages/shared-types/src/package-code.ts`: `EFY1:<code>`, and a parser that
  ignores anything else (a product's EAN). A test pins the alphabet to the migration.
- **2026-10-17 - the BARCODE is the main element** (operator direction: shops and the hub may use handheld
  scanners, as delivery services do; the driver app's camera reads Code 128 too). First on the label and
  ~full printable width; bar width per layout 0.31 / 0.53 / 0.34 mm (the A4 sheet's was 0.19 mm - too
  fine for a phone). The QR stays, smaller, beside the code. Rendered and decoded (Code 128 →
  `EFY1:5MQKVF`) on all three layouts; `labels.test.ts` pins order and width. Ships with the next
  shop-web deploy.
- **Labels in the shop console** - "Print label" on the order detail, three layouts (62 mm roll, 4×6 in,
  A4 21-up), remembered per browser. QR via `qrcode-generator@2.0.4` (the one new dependency), Code 128 B
  by our own pinned encoder (`labels/code128.ts`). ⚠ **EFFY / COURIER only - no window, day or estimate**
  (spec Clarifications: a shop is told who takes a package away and nothing else, 079); never a shop name,
  customer name, street or price (tested on every layout). Cold mark from the order-line snapshot (065).
- **Where the code shows**: shop order detail (summary bar), back-office order packages, and additively on
  the driver's collection run/stop and delivery run/drop (`packageCode` / `packageCodes`; installed builds
  ignore them).
- **Verified**: shared-types 132, shop-web 467, back-office 385, shared 943, driver 188, shop (all but the
  attention staff-roles test, a `column "id"` failure in shop_role seeding this feature does not touch),
  orders (all but the 9 pre-existing `delivery_promise` failures in its hand-written schema, which also gained
  `package_code`), driver-mobile host tests + `assembleDebug`; delivery-word guards; contract stable.
- **Operator steps**: `make db-up ENV=dev` (backfills every package) → `make edge-deploy SERVICE=shop`,
  `SERVICE=orders`, `SERVICE=driver` (ENV=dev) → shop-web and back-office. No driver app build needed.
  Walk: [quickstart.md](specs/089-package-labels/quickstart.md) - including scanning a printed QR with a phone.

**088-failed-parcel-return - Return Failed Parcels to the Hub.** ✅ **BUILT (2026-10-16). COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** Driver backlog A4. A parcel on a failed drop stays in the driver's custody until it is
checked back in at the hub; the round finishes only then; a returned parcel waits for staff to choose its
next step. Spec, plan, tasks: [specs/088-failed-parcel-return/](specs/088-failed-parcel-return/tasks.md).
Built with the driver backlog's sprints 1–2 (A1–A3, B1–B3, C1–C6, D1–D2, D4–D5, F2–F3 - see
[docs/driver-app-backlog.md](docs/driver-app-backlog.md)), deployed by the operator on 2026-10-16.

- **One writer**: `recordParcelReturn` in `@effy/edge-shared/delivery` (`parcel-return.ts`), called by the
  driver (`POST /driver/v1/delivery/runs/{runId}/return`, shared gateway) and by staff on a driver's
  behalf (`POST /fleet/v1/dispatch/rounds/{roundId}/return`, staff gateway, mutate, audited
  `dispatch.parcels_returned`). Idempotent on `changeId`; nothing to return answers `returned: 0`.
- **"To return" is derived** (`TO_RETURN_SQL`): a delivery `round_package` still `assigned` on a `skipped`
  stop. The return writes `state = 'returned'` + a `parcel_return` row (migration
  `20261016140000_parcel_return.sql`). The delivery completion rule (A1's) moved beside it:
  `completeDeliveryRoundIfFinished` - no stop open AND nothing to return.
- ⚠ **Two live defects fixed, the EFY-GNYQ58 shape again**: `CUSTODY_BY_DRIVER` and the exceptions list's
  `package_location` both read `picked_up`, a state no delivery package is ever in - so a failed parcel in
  a van was in nobody's custody (the go-off-duty check never fired) and back-office said "at hub".
- **Held for staff** (spec FR-010, operator default): the delivery gather skips a `returned` parcel whose
  failure is unresolved. `moveToCourier` / `moveToEffy` / `changeEffyWindow` resolve the order's open
  failures as they act, and refuse while a parcel is still in the van (`with_driver_after_failure`).
  Dispatch `reassign` / `unassign` refuse such a round (409 `parcels_to_return`).
- **Status**: returned + unresolved → **At hub**, "Returned after a failed delivery - needs a next step";
  not yet returned → **Problem** naming the driver (as before). The customer's words are unchanged.
- **Driver wire is additive** - `toReturn` on `TodayDTO` and `DeliveryRunDTO`, NEVER a new
  `TodayItemRef.kind` (installed builds decode it as a closed enum and would fail the whole Today). The
  app shows a "Return to hub" block (one swipe, queued offline) on Today when it is the only work left
  and at the foot of the run; the sign-out warning names the parcels.
- **Back-office**: Exceptions shows "With {driver} - to return" / "Returned {time}" and a "Record return"
  action; Dispatch shows failed parcels with drivers / awaiting a decision.
- **Verified**: shared 939, driver 187, fleet (all but the pre-existing 069 slots-defaults test),
  back-office 384, driver-mobile host tests + `assembleDebug` + iOS compile; guards (live change map,
  gateway capacity, SQL literals, delivery words, refresh timers). ⚠ Pre-existing and unrelated:
  `orders/src/orders/repository.container.test.ts` builds a hand-written schema without 085's
  `delivery_promise` and fails 9 tests.
- **Operator steps**: `make db-up ENV=dev` (the 088 migration) → `make edge-deploy SERVICE=fleet ENV=dev`
  and `SERVICE=driver` → back-office → the driver app. The previous app build keeps working (it ignores
  `toReturn`; staff can record its returns). Walk: [quickstart.md](specs/088-failed-parcel-return/quickstart.md).

**087-customer-mobile-redesign - Customer Mobile Redesign.** ✅ **BUILT (2026-10-14). COMPLETE (operator-reported 2026-10-23: walked).** The customer mobile app takes the storefront identity the website adopted in 084, iOS-first, from
the design canvas (https://claude.ai/artifact/WSJRR99YaDrAU6LJaChbQv; boards committed to
`docs/reference-screens/Effy Customer Mobile/`). Spec, plan, tasks: [specs/087-customer-mobile-redesign/](specs/087-customer-mobile-redesign/tasks.md).
**No backend, migration, Terraform or deploy step.**

- **Theme**: `gen-compose-theme.mjs` gained a per-target source; the customer app is generated from
  `storefront/tokens.css`. ⚠ First built LIGHT ONLY; on 2026-10-15 the operator asked for light AND dark,
  so the file gained a `.dark` block read only by the mobile generator (constitution **v3.4.0**; the
  website stays light), `check-storefront-tokens.mjs` holds both blocks to AA, and Account → Appearance
  (Match my phone / Light / Dark) is back. The launch intro hands over to whichever appearance is on; Geist 400–700 + Geist Mono bundled (OFL), Lucide icons generated by
  `gen-lucide-drawables.mjs` (ISC). The payment element is themed on both platforms from the same
  file (the iOS bridge set no appearance before). Android status/nav bar icons are forced dark;
  iOS `UIUserInterfaceStyle = Light`.
- **Kit**: `StorefrontKit.kt` (1,978 lines) was replaced by focused files in `core/presentation/`
  keeping every public name, so untouched screens took the new look. New: `EffySheet` (pinned footer
  above the keyboard, in-sheet discard), `EffyConfirmSheet`, `EffyLargeTitleBar` (collapses on
  scroll), `EffyPinnedBar`, `ProductTile` "+" → stepper, `EffyStatusPill`, `EffyCard`,
  `EffySnackbarHost`, shared-element plumbing, `EffyStorefrontMotion`.
- **Navigation**: FIVE tabs - Cart became a tab (`ScreenInventoryTest` changed deliberately; the guard
  fails `push(CustomerNavKey.Cart)`). Re-tapping the active tab returns it to its root. mobile-kit's
  `ResponsiveNavigation` gained ONE optional `bottomBar` slot (default null; shop/driver unchanged).
- **Motion**: iOS push/pop 350ms on the iOS curve with the page below drifting 30%; the iOS edge swipe
  drives `predictivePopTransitionSpec` (CMP's back-gesture recognizer); tab switches cross-fade;
  tile → product shared picture; all honour reduce motion. Back is swallowed while a payment confirms.
- **No dialogs**: all 13 dialog/menu sites are sheets; `mobile-guard.sh` now ENFORCES no dialog / menu,
  no raw Material control the kit replaces, no colour literal in a screen, only `hello@` as an address,
  no package words in cart/checkout. `check-no-storefront-red.sh` scans the customer Kotlin too.
- **Defects fixed**: the receipt printed `Order ${receipt.orderNumber}` literally (four escaped
  templates; `ReceiptTextTest`); Points and Payment methods had no Back; Help showed an unapproved
  support address and its "Email us" did nothing; the cart told shoppers how many packages
  (suppliers) filled the order; signed-in shoppers were told they'd sign in at checkout; the Google
  button did nothing (hidden now: `AppConfig.googleSignInEnabled = false` while federation is
  parked); order details said "Thank you" every time; receipt lines showed a grey box though the
  picture was on the wire; refund amounts had no currency; stale FAQ answers described the retired
  package split; aisle icons all fell back after 084's re-seed (now the website's word rules).
- **Data**: the Orders list maps `stage`, `arrivalEstimates`, `deliveredAt`, `thumbnails`, `placedAt`,
  `fullyRefunded` (already served since 084/086); aisles show sub-aisle chips (`parentKey`); recent
  searches are kept on the device (cleared on sign-out). The notifications LIST is deferred (Q1) -
  the page is an honest empty state with a link to system settings.
- **Tests changed deliberately**: `ScreenInventoryTest` (five tabs), `CategoryIconsTest` (084 aisles),
  `AccountCentreTest` (device setting no longer the appearance); deleted with their subjects:
  `AppearanceModeTest`, `NotificationFixturesTest`, `TrackOrderDisclosureTest` (the screen was never
  routed). New: `KitSizingTest`, `TabNavigationTest`, `ReceiptTextTest`, `OrderSummaryRowTest`,
  `RecentSearchesTest`, `SubAislesTest`, `GoogleSignInGateTest`. 420 unit tests pass; iOS and Android
  compile; shop and driver compile unchanged.
- **Board-gap pass (2026-10-15, operator-directed)**: Checkout as numbered cards (address with
  "Change" → sheet; "Today" badge; Standard tile = title + the business's estimate only; days two to a
  row; two-part Leave/Meet control; points note; Order summary with thumbnails, free-delivery bar and
  "To pay by card"; lock "Pay now"). ⚠ **No step indicator** (Delivery · Payment · Done) - the operator
  declined it. Order details / Confirmed: stage pill, progress tracker (server stage only), Receipt card
  with Paid + "Send again", "Report a problem" card, pinned "Buy again" (with "View cart") and "Track
  this order". Help is ONE page (the three old routes all open it). Saved summary + sort chips; Delete
  account cards, retention table, pinned "Keep my account"; sign-in from checkout says the cart is
  saved; Cart points notice + "On sale now" rail; Orders "Track order"/"View order"; address-book
  intro; "Mobile number"; "Copy code"; legal "Updated" dates. ⚠ Checkout's points/card split is an
  ESTIMATE (cents, whole points) - Payment still shows the intent's exact figures. Not done: the
  board's out-of-stock line notice (no per-item status on the wire).
- ⚠ **OPEN - found, not fixed (outside 087)**: the GENERATED legal documents (`features/legal/generated/
  LegalContent.kt`, from 045's source) name `support@effyshopping.com` ~40 times - an address that is
  not one of the approved mailboxes. Excluded from the guard; needs a legal-content change.
- ⚠ **OPERATOR STEPS**: walk `specs/087-customer-mobile-redesign/quickstart.md` on an iPhone (incl. SE)
  and an Android phone - boards side by side, large text, reduce motion, edge swipe - and sign off.

**086-catalogue-image-delivery - Catalogue Pictures That Load Once.** ✅ **BUILT (2026-10-14). COMPLETE IN DEV (operator-reported 2026-10-23: applied, migrated, deployed and walked).** Backlog PERF-02 + PERF-03. Every shopper picture (product,
aisle, promotion) has ONE permanent address on a CDN that browsers keep for a year, and is delivered as a
WebP copy at about the size it is drawn. Spec, plan, tasks: [specs/086-catalogue-image-delivery/](specs/086-catalogue-image-delivery/tasks.md).

- ⚠ **THE BUCKET STAYS PRIVATE, AND THE CDN READS ONLY THE PUBLIC SET.** CloudFront at `media.<zone>`
  (`infra/envs/dev/media.tf`) reaches `effy-<env>-product-media` through Origin Access Control; the
  bucket policy grants `s3:GetObject` on `products/`, `promotions/`, `renditions/` ONLY, and NO
  `ListBucket` - so a missing key and a refused one both answer 403. Labels (`courier-label/`) and
  proof (`proof/`) stay presigned-only. ⚠ The set is stated twice - `PUBLIC_MEDIA_PREFIXES`
  (`@effy/edge-shared` `media-public.ts`) and `local.public_media_prefixes` - and
  `media-public.guard.test.ts` reads `media.tf` to hold them equal and to keep proof and labels out.
- ⚠ **ONE BUILDER OF A PUBLIC ADDRESS**: `publicImageUrl` (null outside the set, throws when
  `MEDIA_PUBLIC_BASE_URL` is unset). Only `storefront` and `commerce` call it (guarded), and neither may
  call `presignRead` / `imageUrlOrNull` (guarded). ⚠ `imageUrlOrNull` is now the PRIVATE reader -
  `orders` reads LABELS through it; never "fix" it into a public one. Both shopper services lost
  `S3_MEDIA_BUCKET` and their S3 permission.
- **Copies are made at upload, not on request.** Uploads under `products/` / `promotions/` notify an SQS
  queue (DLQ after 3); the new route-less **`media`** service (`apis/edge-api/media`, no gateway - the
  `live` precedent) makes WebP q78 copies at 160/320/640/1280 below the source width **plus the source's
  own width when ≤ 1280** (a mid-size picture is never an enlarged smaller copy), under
  `renditions/<key without extension>/w<width>.webp` (never notified - no loop). Animated pictures get
  none (served whole). It records what exists in **`public.media_rendition`** (its ONE writer); readers
  join it through `renditionWidthsSql`. `sharp` 0.34.5 is an esbuild external installed for linux-arm64
  at package time.
- **Wire, additive**: `imageUrl` keeps its type - now the CDN address of the original - and
  `imageWidths` is added to cards, gallery, categories, banners, promotions, cart, saved and order lines
  (`thumbnailWidths` on the order list). ⚠ **Sent only when copies exist**, so a picture with none is
  byte-identical to before (the app's strict wire fixtures). Clients derive a copy's address with
  `renditionUrl` (`@effy/shared-types` `media.ts`, pinned by `media.fixtures.json`; the worker's
  `renditionKey` is tested against the same fixtures). Installed apps ignore the field (FR-007).
- **customer-web**: every catalogue picture is `CatalogImage` - a plain `<picture>` with a WebP `<source>`
  over the original `<img>`. ⚠ **`next/image` is gone from customer-web**, and with it ~4.6 KB on every
  guest route (`/search` 173.8 → 169.2 KB) and the `**.amazonaws.com` remote pattern.
- **Alarms**: DLQ ≥ 1; render errors; **any** `RenditionFailed` (FR-020); CloudFront 5xx/4xx rate -
  ⚠ in **us-east-1**, with a second alerts topic there (CloudFront metrics exist only there) subscribed
  to the same `var.alert_email`.
- **Verified here**: every edge-api suite and typecheck; the new guards; the migration applied with every
  other migration to a scratch Postgres 18 and its CHECKs probed; the changed storefront, commerce and
  worker SQL run against that schema; the worker on real generated pictures (sizes, alpha, EXIF,
  animation, corrupt); customer-web tests (677), production build and bundle budget; `terraform validate`;
  `trivy` (nothing new).
- ⚠ **NOT VERIFIED**: no `*.container.test.ts` ran (no Docker); nothing applied, deployed or seen in a
  browser; the `sharp` packaging has never run on Lambda; whether CloudFront stamps the year-long
  `Cache-Control` on a 403 (quickstart §1 checks; research R3 has the fix).
- **Operator steps, in order** (quickstart.md): (0) Lighthouse baseline (PERF-20); (1) `make apply
  ENV=dev`, confirm the us-east-1 subscription email, curl checks incl. a real label and proof key → 403;
  (2) `make db-up ENV=dev`; (3) deploy `media`, upload one picture, check its row and `w320.webp`, run
  `renditionBackfill` (twice); (4) deploy `storefront` and `commerce`; (5) deploy customer-web; (6) walk.

**085-flexible-standard-delivery - Flexible Standard Delivery.** ✅ **BUILT (2026-10-13). COMPLETE IN DEV (operator-reported 2026-10-23: migrated, deployed and walked).** Standard delivery lets a customer choose a **day with no time**
(the default), **"No particular day"** (as soon as possible), or - behind "Need a specific time?" - a
window. Same-day delivery is unchanged. One choice per order, nothing pre-selected. Spec, plan, tasks and
the walk: [specs/085-flexible-standard-delivery/](specs/085-flexible-standard-delivery/tasks.md).

- ⚠ **THE WHOLE FEATURE IS ONE WINDOW, AND IT IS NOT A SWITCH.** An order with no time is an order in THE
  **Any time** delivery window (`delivery_slot.any_time`). The migration creates it (hours spanning the
  existing windows, no limit); exactly one, always active; no API sets the flag or turns it off - staff
  edit its hours and limit only. The operator rejected an earlier build in which staff had to create it. Capacity, the hold, the cutoff,
  the collection run, the round and when it opens are a window's own rules, unchanged - `judgeWindow`,
  `engine.ts`, `collectionRunFor`, the planner and `round_opens_at` were not edited. Its capacity IS the
  day's limit for untimed orders.
- **"As soon as possible"** = at the intent, the first day of the calendar whose Any time window is open
  (`resolveAsap`), today included. The customer is told the business's estimate
  (`delivery_settings.asap_estimate`, default "usually within 2–3 days", reworded but never emptied) and
  never the day; only staff move it afterwards.
  ⚠ It reaches TODAY only while a collection run can still reach the hub before the Any time window
  STARTS. The migration starts it at the earliest existing window's start, so ASAP usually lands on the
  next delivery day until staff give the Any time window a later start.
- **The fee**: an untimed order pays `baseFee` - no window surcharge, and no "Delivery today" surcharge
  even when ASAP lands today. One line in `quote.ts`; the fee sum is untouched.
- **What was sold** is `order.delivery_promise` (`window` | `day` | `asap`) + `asap_estimate`; NULL before 085
  reads as `window`. Two writers (checkout, `override.ts`), guarded. The customer DTO strips the window's
  hours for `day` and every arrival for `asap` (`soldArrivals` in `commerce/src/orders/service.ts`); the
  receipt email does the same.
- **Wire, additive**: quote `days[].anyTime` (never today's) and `effyWindows.asap`; intent
  `deliveryPromise: "asap"` (a day-only choice is the existing `deliveryWindow` naming the Any time slot);
  order `delivery.promise` / `asapEstimate`. An installed app that ignores them still buys windows.
- **Staff**: the Any time window's hours and limit (Windows panel - badged, no off switch) and the estimate's
  wording (Delivery days panel, `fleet`); Orders shows and
  filters by what was sold; **Change day or time…** on an Effy order → new staff route
  `POST /orders/v1/orders/{orderId}/delivery-window` → `changeEffyWindow` (same rule and lock as
  `moveToEffy`, whose binding block it shares; recorded in `admin.audit_log`, since `delivery_override`
  needs a type change). `moveToEffy` lists and accepts the Any time window.
- **Drivers and dispatch**: labels only, written by the server ("Sat 10 Oct · Any time") - no driver-app
  update. Untimed parcels ride their own round for the Any time window.
- **On from the migration, no flag**: there is nothing to enable. A day asks for a time only when its
  untimed room is taken; "No particular day" is hidden only while no day has room. Go-live's "windows
  defined" and the `none_defined` alarm still mean TIMED windows.
- **The picker (customer web)**: ONE row of tiles that never moves - first **"Standard"** with the
  business's timeframe under it (the as-soon-as-possible choice, named the way most shops name it;
  `DELIVERY_WINDOW_WORDS.asapTitle`), then the three days. A chosen day's "Any time during the day" and
  its optional "Need a specific time?" sit below the row. ⚠ **"Standard" is selected by default**, once
  per destination (`CheckoutFlow.tsx`) - the operator's direction, replacing "nothing is chosen"; a
  refused choice still leaves nothing chosen. ⚠ The customer APP has the new word but neither the
  one-row layout nor the default yet.
- **Also in this change (customer web, ahead of the feature)**: the checkout step no longer overflows on
  phones (the page grid had no column template below `lg`), and the Back / Continue buttons stack there.
- **Verified here**: unit suites and typechecks of every touched service, shared-types (both fixtures and
  their Kotlin copies), customer-web (666), back-office (383), the customer app's host tests, and the
  wording / legacy / refresh-timer / gateway-capacity / change-map guards.
- ⚠ **NOT VERIFIED**: no `*.container.test.ts` ran (no Docker in the session) - including the new
  `changeEffyWindow` and one-Any-time-window cases; the migration has never been applied; nothing was seen
  in a browser or on a device; the customer app's iOS target was not compiled.
- ⚠ **KNOWN GAPS**: a staff re-timing tells the customer through the order page only (no push or email -
  081's moves have none either). Re-timing an order into the window it already holds counts its own
  booking against the limit. ASAP can be a cheaper way to get an order today than a same-day window
  (accepted in the spec).
- **Operator steps, in order**: (1) `CONTAINER_TESTS=1` suites for `shared`, `fleet`, `commerce`, `orders`;
  (2) `make db-up ENV=dev` - TWO migrations: `20261013120000_flexible_standard_delivery` (applied to dev
  2026-10-13) and `20261013130000_any_time_window_always` (creates the window; proved on a scratch
  Postgres, not yet applied to dev); (3) deploy `commerce`
  and `notifications`, then `fleet`, `driver`, `orders`, `admin`; (4) deploy customer-web and
  back-office; (5) ship the customer app; (6) optionally set the Any time window's hours and limit in
  back-office; (7) walk `quickstart.md`.

**084-customer-storefront-redesign - Customer Storefront Redesign.** 🚧 **BUILT; `storefront` AND `commerce`
DEPLOYED TO DEV AND THE CATALOGUE SEED RUN (operator-reported, 2026-10-12). NOT WALKED, NOT SIGNED OFF.**
The customer web storefront rebuilt to the "Effy Storefront Redesign" reference
(`docs/reference-screens/Effy Storefront Redesign/`, indexed in
[specs/084-customer-storefront-redesign/screen-index.md](specs/084-customer-storefront-redesign/screen-index.md));
task state and every departure from the reference:
[tasks.md](specs/084-customer-storefront-redesign/tasks.md). Customer web only - the consoles and the
mobile apps keep their identity.

- **Its own identity, in one file**: `packages/design-system/src/storefront/tokens.css` (zinc greys, blue
  for actions, green for brand, black for destructive, light only, Geist). The storefront imports it
  INSTEAD of `tokens.css`. The card fields take theirs from it too (`stripe/storefront-appearance.ts`,
  generated).
- ⚠ **THE STOREFRONT'S SESSION WAS RE-IMPLEMENTED.** Three `HttpOnly` cookies set only by its own server
  (`POST /api/session`), ONE read (`getSession`), ONE refresher (`proxy.ts`, now on every page and
  `/api`), sign-out revokes the refresh token. No Amplify on the server. **Why**: the adapter's token
  check gave the pool's key download 1.5s and silently treated a slow one as "signed out" - measured
  failing six times in six from the operator's machine.
- ⚠ **A CATEGORY NOW MEANS ITSELF AND EVERYTHING UNDER IT** (`storefront/src/lib/category-tree.ts`): search,
  facets, home rails and category counts. Before, an aisle link matched only products filed in that
  exact category and top-level aisles opened onto empty pages. The mobile app's aisle pages change the
  same way.
- **New route**: `GET /storefront/v1/suggestions` (shared gateway, 160/300) - phrases and products from the
  catalogue itself, never from other shoppers' searches. **Extended**: `GET /commerce/v1/orders` rows gain
  optional `stage`, `arrivalEstimates`, `deliveredAt`, `refundedTotal`, `fullyRefunded`, `thumbnails`,
  each derived by the receipt's own functions.
- **Dev seed**: `db/seeds/084_storefront_catalogue_dev.sql` - eleven aisles, three levels, 86 products with
  no pictures in an existing shop; retires dev's old `food` / `grocery` top levels.
- **Defects found while building**: (1) 084 dropped the Tailwind `@source` for the shared UI package, so
  the sign-in code boxes rendered collapsed; (2) password sign-in ignored Cognito's answer and navigated
  a still-signed-out customer away; (3) the search page named a category from the facet counts, so an
  aisle with nothing filed directly in it was titled "All products".
- ⚠ **NOT DONE**: the payment step is restyled only - it is still the split card fields, not the Payment
  Element the handoff describes (a money-path change). No "Emails from Effy" switches, no mobile-number
  verification (texted codes are held), no newsletter "unsubscribed" page, no receipt download.
- ⚠ **THE LOGO IS NOW THE PLATFORM'S (operator, 2026-10-13).** The "effy." wordmark and its "e." icon
  (white letter, green square, near-black tile) replaced the bag mark on every surface `packages/brand`
  generates for: the three web apps' favicons and PWA icons, and the customer and shop mobile launcher
  icons and splash (ground now `#09090b`). ONE colourway - the three per-surface colourways are gone, so
  the customer, shop and back-office icons are identical. Two authored vectors (`src/wordmark.svg`,
  `src/logo.svg`); the logo as files (light / dark - white word, same green / icon) is generated into
  `packages/brand/svg/`. The consoles' sidebar tile is the icon (`/icon.svg`), not a letter.
  ⚠ Android's `splash_background` (four `colors.xml`) is hand-maintained and must equal `SPLASH_GROUND`.
  **Not verified on a device**: the mobile icons and splash were regenerated and pass the package's
  checks; neither app was built or run.
- ⚠ **NOT VERIFIED**: signed-in pages were checked on previews with sample data, not with a real account;
  e2e was not run and its specs still describe the old structure; `next build` and the bundle budget
  were not re-run (five guest routes were over budget at last measure).
- **Operator steps (dev)**: done - `make edge-deploy SERVICE=storefront`, `SERVICE=commerce`, the seed.
  Still open: walk screen-index.md; decide the icon question; the WAF rule on the customer pool
  (100 requests / 5 min / IP) against the storefront's egress, since the server now refreshes sessions.

**083-delivery-model-cutover - Delivery Model Cutover.** ✅ **BOTH STAGES MIGRATED AND DEPLOYED TO DEV (operator-reported,
2026-10-10), MARKED COMPLETE BY THE OPERATOR. ⚠ Walks V1–V10 were not recorded.** Ninth and last slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E9). Sign-off notes:
[specs/083-delivery-model-cutover/SIGNOFF.md](specs/083-delivery-model-cutover/SIGNOFF.md). Runbook:
[docs/runbooks/delivery-model-v2-cutover.md](docs/runbooks/delivery-model-v2-cutover.md). What the old model was:
[docs/archive/delivery-model-v1.md](docs/archive/delivery-model-v1.md).

- **Stage 1 - the switch.** Back-office → Delivery → **Go-live**: a readiness checklist, the moment (now or
  scheduled; change, cancel, turn back off with a reason), who set it, and the old orders still open.
  ⚠ ONE writer of the switch (`admin/src/delivery/go-live.repository.ts`, admins only, audited); ONE
  "ready" (`goLiveReadiness`), asked by the page, the setter and a 5-minute sweep that clears a scheduled
  switch the platform is no longer ready for; ONE "old order still open" (`LEGACY_OPEN_ORDER_SQL`).
- **Stage 2 - the removal.** One checkout: a serviced address answers Effy windows or a courier. The
  method choice, the slot and day pickers, the same-day bridge, the per-package fee, the carrier lead time
  and the standard look-ahead are gone, in code and in the schema.
- ⚠ **THE REMOVAL MIGRATION REFUSES** while an old-kind order is open, or on a database that took orders
  and was never switched over - and runs on one with no orders (a new environment). **Not reversible.**
- ⚠ **`delivery_model_v2_at` ANSWERS TRUE FOR GOOD; no service asks it.** After the removal the go-live
  route refuses every change (409 `removed`).
- ⚠ **THE QUOTE LOST FIELDS, SO THE CUSTOMER WEB AND APP GO OUT WITH `commerce`.** A build from before
  cannot read the new quote; checkout stops at delivery, uncharged. Shop and driver wire fields were
  KEPT (`same_day_delivery`, `sameDayCount`, `standardCount`, `deliveryMethod`) - there is no app-update
  mechanism.
- ⚠ **`same_day` / `standard` ARE NOT LEGACY**: for an Effy order they are the customer's words (a window
  today / on a later day). `scripts/check-no-legacy-delivery.sh` fails the old path's identifiers only.
- ⚠ **The schema-drift guard is name-scoped**, and 083 dropped two names that stay live on another table
  (`delivery_fee_amount`, `method`). They are exempted by name in `LIVE_ON_ANOTHER_TABLE`, each saying
  what else holds the dropped side. Add to it only with that.
- **Defect found**: stage 1's `readiness.ts` lacked an availability exemption and turned `storefront`'s
  guard red; I had not run that suite. Fixed (a comment).
- **Not done**: four operator guides carry an "out of date" notice instead of a rewrite; the dead
  `courier_pending` values remain in the types. See SIGNOFF.
- **Operator steps (dev), stage 2:** `make edge-deploy` for `commerce`, `orders`, `fleet`, `admin` **then**
  `make db-up`; web builds on the same push; a customer app release. On dev the migration refuses unless
  the switch is on and no old order is open (or the orders are purged). Walks V7–V10 in
  [quickstart.md](specs/083-delivery-model-cutover/quickstart.md).

**082-driver-operations-realignment - Driver Operations Realignment.** ✅ **SIGNED OFF BY THE OPERATOR (2026-10-09) -
DEPLOYED TO DEV. ⚠ Walks V1–V7 were not recorded. No migration.** Eighth slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E8) - the last
thing 078's model switch waited for. Sign-off notes:
[specs/082-driver-operations-realignment/SIGNOFF.md](specs/082-driver-operations-realignment/SIGNOFF.md).

- **What it is.** Driver work follows who delivers, not a method: the delivery gather asks
  `package_delivered_by = 'effy'` (a later-day window is stored `standard` and had been getting NO
  round), and plans each window's round **on the window's day**. A parcel is collected on the **latest run
  that makes its window** (`collectionRunFor`). Permissions are (function, area). Hub check-in shows
  **Effy delivery (by day and window)** and **Courier**. Dispatch gets a day view.
- ⚠ **Nothing reads `driver_zone_capability.method`** (`driver-method.guard.test.ts`); no rows were
  rewritten; the column goes at E9. A postcode in no group is cleared by any clearance for the function.
- ⚠ **The driver wire is additive** - `effyGroups`, `deliveredBy`, `windowLabel`; `same_day_delivery`,
  `sameDayCount` and `standardCount` stay until E9 so the previous app keeps working.
- ⚠ **Drivers and dispatch never read "same-day" / "standard"** - `scripts/check-driver-delivery-words.sh`.
- **Known gap**: the orders list's "needs a driver" still lists a parcel ready at its supplier before it
  is due on a run (dispatch's list is right). See SIGNOFF.
- **Operator steps (dev):** `make edge-deploy` for `fleet`, `driver`, `orders`; back-office build on push;
  a driver app release. No migration, no `apply`. **Leave the model switch NULL.** Walks V1–V7 in
  [quickstart.md](specs/082-driver-operations-realignment/quickstart.md).

**081-courier-override-compensation - Back-Office Courier Override & Compensation.** ✅ **SIGNED OFF BY THE OPERATOR (2026-10-09) -
MIGRATED AND DEPLOYED TO DEV. ⚠ Walks V1–V7 were not recorded; rides 078's switch.** Seventh slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E7).
Sign-off notes: [specs/081-courier-override-compensation/SIGNOFF.md](specs/081-courier-override-compensation/SIGNOFF.md).
Runbook: [docs/runbooks/courier-override.md](docs/runbooks/courier-override.md).

- **What it is.** Admins/managers move a paid Effy order to courier in an emergency (**Send by courier…**),
  choosing how the customer is made whole - points for the difference (default), free delivery as points
  or to the card, the difference to the card (last resort), or nothing with a note - and back
  (**Deliver by Effy…**) before the courier has it. The customer is told by push and email; the order
  page lists every move for every role.
- ⚠ **One transaction, one writer** - `@effy/edge-shared/delivery` `override.ts`; `delivery_override` is
  append-only and written nowhere else (`override.guard.test.ts`). It writes through the one writers:
  `changeDeliveryType` (079), `setCourierRouting` (080), `removeAssignment` (073, moved to
  `delivery/driver-work.ts`), `points.credit` (074, `quiet`), `recordRefundIn` + `submitRecorded` (055).
- ⚠ **Only orders with a delivery type move** (pre-model orders are refused); **out for delivery blocks it**.
- ⚠ **The customer is never charged more**; the difference clamps at zero and Effy bears a dearer courier.
- **Deviations**: see SIGNOFF (seven, including one route for both directions and a quiet points credit).
- **Operator steps (dev):** `make db-up ENV=dev`; `make edge-deploy` for `notifications` (first), `orders`,
  `fleet`, `commerce`; `make apply ENV=dev` (daily moves alarm); web builds on push; customer mobile build.
  **Leave the model switch NULL.** Walks V1–V7 in
  [quickstart.md](specs/081-courier-override-compensation/quickstart.md).

**080-courier-fulfilment - Courier Fulfilment: via the hub or pickup from the supplier.** ✅ **SIGNED OFF BY THE OPERATOR (2026-10-09) -
MIGRATED AND DEPLOYED TO DEV. ⚠ Walks V1–V6 were not recorded; rides 078's switch.** Sixth slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E6).
Sign-off notes: [specs/080-courier-fulfilment/SIGNOFF.md](specs/080-courier-fulfilment/SIGNOFF.md).
Runbook: [docs/runbooks/courier-handover.md](docs/runbooks/courier-handover.md).

- **What it is.** Courier services (operator-entered, one default - its timeframe is what checkout
  tells, and the order keeps it); a platform default + per-order switch for how parcels reach the
  courier (**via the hub** or **pickup from the supplier**); a **consignment** per parcel handed over
  (service, reference, tracking link, label, progress); a Courier tab in back-office; a supplier
  "Handed over to courier" on shop-web and shop-mobile; "Courier" at the driver's hub check-in; one
  tracking link (or "by email") for the customer, plus a push and an email per parcel.
- ⚠ **One writer** - `@effy/edge-shared/delivery` `consignment.ts` writes consignments, their events,
  `carrier_handoff` and the mode; "delivered" writes 053's `package_arrival` through it. The consignment
  sits BESIDE the handoff and arrival rather than replacing them, so status and completion are unchanged.
- ⚠ **A supplier-pickup parcel is excluded from the collection gather** through one SQL fragment; the
  shop console and the planner cannot disagree about whose it is to hand over.
- ⚠ **Nothing is seeded.** Courier delivery cannot be switched on until an active default service exists.
- **Deviations** (recorded in the backlog and SIGNOFF): a mode switch to supplier is refused while a
  driver is assigned (unassign first); "Courier problem" is an OPEN problem only - overdue with the
  courier is "Late" on the Courier tab; the customer notification opens the orders list (its entity is
  the consignment).
- **Defects found while building:**
  - ⚠ customer-mobile stopped compiling after the contract regeneration - quicktype renamed `Kind` →
    `TargetKind` once a second `kind` enum appeared. Compile the customer app after every
    `make cm-contract-gen`.
  - The handover first queued a PUSH only (`appendNotification`); the per-parcel EMAIL the order page
    promises was missing. Push + email now.
  - The shop pick-list wire never sent 079's `deliveredBy`.
  - Still open from 079: `recipientsForShop` (shop attention) names columns that do not exist.
- **Operator steps (dev):** `make db-up ENV=dev`, then `make edge-deploy` for `notifications` (first),
  `admin`, `orders`, `shop`, `fleet`, `driver`, `commerce`, `storefront`; `make apply ENV=dev` (alarms);
  web builds on push; the three mobile builds. Add a courier service before switching courier on.
  **Leave the model switch NULL.** Walks V1–V6 in
  [quickstart.md](specs/080-courier-fulfilment/quickstart.md).

**079-effy-vs-courier-checkout - Checkout & Orders: Delivered by Effy vs Courier delivery.** ⚠ **BUILT, MIGRATED AND
DEPLOYED TO DEV (2026-10-09, operator-reported). NOT WALKED, NOT SIGNED OFF - and it rides 078's switch,
so nothing a customer sees changes until the cutover.** Fifth slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E5).
Sign-off notes: [specs/079-effy-vs-courier-checkout/SIGNOFF.md](specs/079-effy-vs-courier-checkout/SIGNOFF.md).

- **What it is.** Every order has ONE delivery type, decided from the address: **Delivered by Effy**
  (078's window picker, Effy's fee) or **Courier delivery** (no picker, the business's estimate said as
  an estimate, the courier fee). The order records its type, why, the estimate as sold, and an
  append-only history. Customers read one wording everywhere; shops read "Effy driver" / "Courier";
  back-office filters by type and sees the history.
- **Courier is promised only where it can be sold.** The condition moved INTO `coverage_for_postcode`
  (model on + courier on + fee table + estimate). `COURIER_ORDERING_AVAILABLE` is deleted. Courier can be
  armed before the cutover and stays dormant.
- **Deviations from the backlog** (recorded there): no backfill (`order.delivery_type` NULL = legacy, read
  through `public.package_delivered_by`); a courier package is stored `standard`/no window; the same-day
  bridge, the compatibility `feeAmount` and the "N of your M" sentence moved to **E9** (today's live
  checkout reads them); the receipt email and the web receipt pill keep their existing Effy wording so
  nothing visible changes on release.
- ⚠ **Shops' wording DOES change on release**, switch or no switch: every shop screen says "Effy driver"
  / "Courier". The shop app also stops printing a constant "standard" it had been showing as the service
  level.
- **Defects found while building, outside the feature:**
  - ⚠ **`recordArrival` / `recordHandoff` raced** (`orders`): the row lock and the "already recorded?"
    read were one statement, so a second caller that waited saw the updated package beside a stale join
    and was REFUSED instead of replayed. 078 had seen the test "flake under load". Fixed: lock first,
    then read.
  - ⚠ **`shop/src/attention/repository.ts` `recipientsForShop` names columns that do not exist**
    (`shop_staff_role.shop_staff_id` / `shop_role_id`, `shop_role.id` / `name`; the schema has
    `staff_id` / `role_key` and `shop_role.key`). Its container test has been red since before 078.
    **NOT fixed here** - it changes who is sent shop notifications, and is the operator's call.
  - `orders/service.ts` counted an Effy later-day package as "awaiting handover" on the order page (it
    had missed 078's rule) - fixed by the one function.
  - `shop/orders` paging test expected oldest-first after the default became newest-first (2026-09-19)
    - test fixed.
- **Operator steps (dev):** `make db-up ENV=dev` (one additive migration - safe first), then
  `make edge-deploy` for `notifications`, `commerce`, `storefront`, `orders`, `shop`, `admin`; web builds
  on push; customer and shop mobile builds. **Leave the model switch NULL.** Walks V1–V11 in
  [quickstart.md](specs/079-effy-vs-courier-checkout/quickstart.md).

**078-effy-delivery-windows - Effy Delivery Windows: today and the next delivery days.** ✅ **SIGNED OFF BY THE
OPERATOR (2026-10-09) - MIGRATED AND DEPLOYED TO DEV. ⚠ Walks V1–V10 were not recorded - AND IT IS
STILL SWITCHED OFF.** Fourth
slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E4).
Sign-off: [specs/078-effy-delivery-windows/SIGNOFF.md](specs/078-effy-delivery-windows/SIGNOFF.md).
- **What it is**: the customer picks ONE window for the order - today's under "Same-day delivery"
  (cutoff not passed, room left, a collection run can still reach the hub), or one on the next three
  delivery days under "Standard delivery" (room that day; non-delivery days skipped and not counted).
  Each window has its own room on each day. Back-office sees how full each window is, day by day, and
  sets how many days are offered.
- ⚠ **OPERATOR DECISIONS (2026-10-08)**: the customer words **"Same-day delivery" / "Standard
  delivery" stay** - "standard" changes meaning to *Effy, on a later day, in a window* (supersedes the
  backlog's "the old names disappear"); and it is **built off, switched on at the cutover**.
- ⚠ **THE SWITCH IS `delivery_settings.delivery_model_v2_from`, AND NOTHING SETS IT.** One SQL
  function reads it (`delivery_model_v2_at`), one TypeScript function calls that (`deliveryModelV2At`),
  and only the quote calls that - `windows.guard.test.ts`. E9 adds the setter behind its checklist.
  ⚠ Until E8 the planner gathers `same_day` only: a later-day order would get no driver round.
- ⚠ **RELEASING IT CHANGES NOTHING A CUSTOMER IS OFFERED.** With the switch off the quote is byte for
  byte the 077 quote (`effyWindows` is ABSENT, not null - the three existing byte-for-byte wire tests
  pass unchanged) and a `deliveryWindow` sent anyway is ignored.
- ⚠ **ONE CUSTOMER-VISIBLE CHANGE SHIPS REGARDLESS OF THE SWITCH**: an order's arrivals are said once
  per DISTINCT promise (`distinctArrivals`). Before, the order page listed one arrival per supplier
  package and the receipt said "Multiple deliveries" for any multi-supplier order - telling the
  customer how many suppliers filled it. An order split across today and a later day still shows two.
- ⚠ **CAPACITY NEEDED NO SCHEMA CHANGE** - `delivery_slot_booking` / `delivery_slot_load` have been
  per `(slot, date)` since 069; every CALLER asked about today. The one migration adds the switch,
  `effy_lookahead_days`, the function, and relaxes `order_package_delivery_window_ck` (a window on
  either method). Additive; safe before the deploy.
- ⚠ **A `standard` PACKAGE WITH A WINDOW IS EFFY'S.** Carrier handover refuses it (`not_carrier`); the
  handover list, the orders list's "needs handover" badge and filter, the back-office order action
  and the on-time check all read the window. E5's `order.delivery_type` turns the convention into a column.
- ⚠ **ONE WINDOW RULE** - `judgeWindow(now, date, …)`; 069's `judgeSlot` is it for today. ⚠ The new
  path does NOT ask the per-shop same-day bridge: one window for the whole order, never a split.
- **Routes**: none added (shared 158, staff 146 - unchanged). Quote gains `effyWindows`; intent
  `deliveryWindow` and refusal `no_windows_available`; fleet `GET delivery-slots` gains `days[]` and
  per-slot `load[]`; `delivery-days` gains `effyLookaheadDays`. No new live kind. One alarm
  (`EffyWindowsNoneDefined`, emitted on the quote READ - a shopper shown "no windows" never reaches the intent).
- **Defects I made and the checks that caught them**: (1) `effyWindows: null` on the off path broke
  three byte-for-byte wire tests - they were right; the field is now absent; (2) my first cutoff proof
  did not prove the cutoff (the collection test closed the same windows) - found by breaking it, fixed
  with a window only the cutoff can close; (3) a wrong insert into `shop_sameday_exception` hidden by a
  `.catch` meant the "never splits" test proved nothing until the fixture was fixed and the proof
  broken once; (4) the analysis found the back-office order screen and I then found the orders LIST
  both still called a windowed package "needs handover".
- ⚠ **NOT MINE, STILL RED**: two `shop` container tests fail with and without this feature -
  `attention/repository` (`column "id" does not exist`) and `orders/repository` (paging order).
- **Still open**: confirm `make apply ENV=dev` (one alarm), the back-office + customer-web builds and a
  customer mobile build. Walks V1–V4 with the switch off; V5–V10 only with it turned on by hand in dev
  and **turned off again**.

**077-delivery-fee-engine-v2 - Delivery Fee Engine v2.** ✅ **MIGRATED AND DEPLOYED TO DEV
(2026-10-08, reported by the operator). ⚠ NOT WALKED BY A PERSON - V1–V17 remain.** Third slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic E3).
Sign-off: [specs/077-delivery-fee-engine-v2/SIGNOFF.md](specs/077-delivery-fee-engine-v2/SIGNOFF.md).
- **What it is**: ONE delivery fee per ORDER - base + distance band + weight band + window surcharge,
  rounded up, clamped; $0 at the free-delivery amount (surcharge included); a small-order fee below its
  amount, outside the maximum. A courier fee table (kind `courier`). Back-office → Delivery → **Pricing**
  (plans, editor, activation, simulator) replaces "Fee plans"; every order since 077 shows "How the
  delivery fee was built". Customers see named lines before paying; the receipt and email show them too.
- ⚠ **ONE FEE PER ORDER, NEVER PER SHOP** (operator, 2026-10-08): Effy collects to the hub, so the order
  comes from one place. `order_package_delivery.delivery_fee_amount` and `shop_fulfillment`'s are
  written NULL from 077 (dropped at E9). Multi-shop baskets got cheaper.
- ⚠ **SAME-DAY IS A FIXED SURCHARGE, NOT A MULTIPLIER** - `delivery_fee_plan.today_premium_amount`.
  The migration ASKS for it (`EFFY_TODAY_PREMIUM`, via `-- +goose ENVSUB ON`) and raises without it;
  it also raises if the active plan's `standard_factor` ≠ 1 (a per-band copy could not reproduce it).
- ⚠ **TWO MIGRATIONS AND A NEW MAKE TARGET.** `…_delivery_fee_engine_v2` is additive (the running
  checkout still reads tier prices); `…_drop_delivery_rings` drops the tiers AFTER the deploy.
  `make db-up-one` applies one migration - **never `make db-up` for the first step.**
- ⚠ **ONE SUM** - `effyFee` / `courierFee` in `shared/src/delivery/engine.ts`. `fee.guard.test.ts`
  P22 fails any other file that adds fee parts; P21 fails any reader of a tier or a multiplier; P20
  fails a customer DTO with a distance/band/weight/plan or a shop DTO with delivery money.
- ⚠ **CHARGED = SHOWN**: the intent takes `shownDeliveryAmount`; a different total is 409
  `delivery_fee_changed` with a fresh quote, nothing written. Old clients send none and are priced as
  before. ⚠ `packages[].options[].feeAmount` is COMPATIBILITY ONLY (never sums below the charge for a
  pre-077 app); E5 removes it.
- ⚠ **The order stores its breakdown** (`"order".delivery_fee_breakdown` jsonb). A customer or shop route
  may select `->'lines'` only; the rest (plan, km, grams) is staff-only.
- ⚠ **ACTIVATION IS ONE SQL FUNCTION** (`delivery_plan_activate`: advisory lock, gaps, deactivate THEN
  activate - a single swapping UPDATE trips the partial unique index on row order). Gaps come from
  `delivery_plan_gaps`; VALUE errors are 422 fields from the service. A retired plan is never
  re-activated; an activated one is never edited (service, row lock).
- **Defects I made and the checks that caught them**: (1) an immutability TRIGGER on the plan tables -
  `shop/src/db/triggers.guard.test.ts` (058 R6: triggers only mark analytics buckets) refused it; moved
  to the service; (2) the dev seed broke twice (tiers; and 076's SET NULL left postcodes behind so a
  second run hit a duplicate) - found by running it twice through real goose; (3) a simulator
  expectation of a $5 surcharge line where the $4 minimum meant the window added $4 - the engine was
  right; (4) back-office live-routes test needed `pricing`.
- **Routes**: `admin` +2 (PUT plan, POST simulate), −1 (rings) → staff 146 / 300. No new customer
  route: serviceability gained `offer`, the quote `standardFee` / per-slot `fee` + `surchargeAmount` /
  `freeDeliveryRemainingAmount`, the intent `shownDeliveryAmount` / `deliveryFee`, the order `deliveryFee`.
  Shop order DTO lost `deliveryFee`. Live kind `pricing` (ops).
- ⚠ **Found while deploying - `coverage/` in a `.gitignore` hid SOURCE**: the back-office Amplify build
  failed (`Cannot find module './coverage/CoveragePanel'`) because `apps/back-office/.gitignore` had
  ignored 076's `src/features/delivery/coverage/` since 076; `apis/edge-api/fleet/.gitignore` hid
  `fleet/src/coverage/` the same way. Both now `/coverage/`. ⚠ Name a source folder `coverage` and an
  unanchored ignore rule will hide it - `git status --ignored` shows it.
- **Still open**: walks V1–V17; customer-mobile build. Open product call: should shops see the
  customer's order total at all?

**076-effy-delivery-coverage - Effy Delivery Coverage.** ✅ **MIGRATED AND DEPLOYED TO DEV,
CHECKED LIVE BY MACHINE (2026-10-08). ⚠ NOT WALKED BY A PERSON - V1–V12 remain.** Second slice of the delivery model v2
programme ([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md),
epic E2). Sign-off: [specs/076-effy-delivery-coverage/SIGNOFF.md](specs/076-effy-delivery-coverage/SIGNOFF.md).
- **What it is**: one flat list of postcodes Effy delivers to, and one answer per address -
  *Delivered by Effy* / *Courier delivery* / cannot deliver. Back-office → Delivery → **Coverage**
  replaces the Zones and Rings tabs. Customers see who delivers beside each saved address.
- ⚠ **THE TABLES WERE EVOLVED IN PLACE, NOT COPIED.** `delivery_zone_postcode` IS the list (it already
  held each postcode once); `delivery_zone` IS an optional group. The backlog sketched new
  `effy_coverage_*` tables; a copy would have been a second answer to "does Effy deliver here?" while
  the live checkout, fee and planner still read the old one. Names change at E9.
- ⚠ **ONE FUNCTION DECIDES** - `public.coverage_for_postcode` (kind + a staff-only reason), read through
  `coverageForPostcode`. Never stored against an address; the address book calls it inside the row read.
  `coverage.guard.test.ts` (P12) lists the five files that may touch the list's table at all.
- ⚠ **`ON DELETE CASCADE` → `SET NULL`.** Until 076, deleting a zone deleted every postcode in it.
  Removing a group now retires the row (`status = 'disabled'`, kept for round history and clearances)
  and ungroups its postcodes. `status` no longer decides coverage anywhere.
- ⚠ **THREE FROZEN BRIDGES** in `zoneForPostcode`, each a `COALESCE`, each deleted by a later epic:
  fee tier = the pre-076 group's `ring_id`, else `coverage_ring_for_km(distance)` (**E3**); same-day =
  the pre-076 group's flag, else true (**E5**); driver clearances keyed on the group (**E8**).
  Nobody's fee or same-day offer moved at release - proofs P1 and P7, written before the code.
- ⚠ **AN UNGROUPED POSTCODE IS DELIVERABLE ONLY BY AN EVERY-ZONE DRIVER** until E8. The console shows
  "N drivers can deliver here" per group and asks (409 `no_driver_covers`, confirm to proceed) before
  leaving postcodes with none. A later change on the Drivers screen can still cause it.
- ⚠ **COURIER DELIVERY CANNOT BE SWITCHED ON**: `COURIER_ORDERING_AVAILABLE = false` in
  `@effy/edge-shared/delivery`; the admin route refuses, the storefront maps a courier answer to none,
  and the quote throws `CourierNotPurchasableError`. **E5 flips the constant.**
- ⚠ **ONE REFUSAL SENTENCE** - `COVERAGE_REFUSAL_SENTENCE` ("Sorry, we can't deliver to this address.")
  in `packages/shared-types/src/delivery.ts`; code `address_not_covered`, **422** (was a 400 with its
  own words). The app's `CoverageWords.kt` is a mirror held by `coverage-words.test.ts`.
- **Distance lives in SQL** (`haversine_km`, `coverage_computed_distance_km`): stored per postcode as
  `computed` | `manual`. A hub move recalculates the computed ones **in the settings transaction**,
  flags the manual ones, and returns the counts. `admin/src/delivery/suggest.ts` is deleted.
- ⚠ **THE MIGRATION STOPS RATHER THAN GUESS**: a listed postcode with no locatable place and no zone
  distance raises, naming it. It also **removes postcodes of DISABLED zones** (not served today) and
  prints them. ⚠ `sameday_eligible` now defaults to **true**.
- **Defects I made and the checks that caught them**: (1) the script that removed eleven function
  blocks from `admin/serverless.yml` also deleted its whole `resources:` section - four alarms -
  caught by `background-alarms.contract.test.ts`; (2) the hub-move test could not fail (its only
  hand-entered distance had no location to recalculate from) - found by breaking it; (3) a fleet
  fixture had to name `distance_km`, which `no-location.guard.test.ts` forbids in that service -
  fixed with `LISTED_POSTCODE_FIXTURE_SQL` in the shared test support rather than by weakening the guard.
- **Routes**: `admin` −11 +12 (staff gateway 145 / 300). No customer route added: `serviceability`,
  the address routes and the quote each gained a `coverage` field. Serviceability's public cache went
  from a day to **5 minutes**. Live kind `coverage`, ops channel; `admin` may now publish.
- **Still open (operator)**: `make db-up` (read the NOTICE lines), deploy `storefront`, `commerce`,
  `customer`, then `admin` with the back-office build close behind (the old Zones tab calls removed
  routes); `make apply` for the live kind; customer-web and customer-mobile builds; walks V1–V12.
  ⚠ Between the migration and the `admin` deploy, the OLD console's "Add postcode" fails (it sends no
  distance) - do not edit zones in that window.

**075-staff-gateway - A Second Front Door for Back-Office.** ✅ **MOVED IN DEV AND CLEANED UP
(2026-10-08).** Shared gateway 158 / 300 (53%), staff 144 / 300 (48%), read from the live environment.
Walks W1 and W4–W7 are the operator's and not yet reported. Sign-off:
[specs/075-staff-gateway/SIGNOFF.md](specs/075-staff-gateway/SIGNOFF.md).
- **Why**: an HTTP API holds at most 300 routes and **300 integrations - a limit the provider does not
  raise** - and the framework creates one integration per function. 074's deploy was refused at
  300 / 300 and completed only by merging two routes. Nothing had been counting.
- **What it is**: back-office gets its own gateway (`staff-api.<zone>`). `admin`, `fleet`, `orders`,
  `catalog` and a new `inventory-staff` stack attach to it; customers, shops and drivers stay on the
  shared one. Shared drops to 158 (53%), staff holds 144 (48%). Constitution **v3.2.0**.
- ⚠ **`inventory` is TWO stacks from ONE directory** (`serverless.yml`, `serverless.staff.yml`) - a
  stack attaches to one gateway. Deployed as `SERVICE=inventory` / `SERVICE=inventory-staff`. Anything
  that needs "every stack" uses `listStacks()` (`shared/src/lib/serverless-stacks.ts`); two guards
  that read `<dir>/serverless.yml` were corrected.
- ⚠ **The audience boundary is now per gateway**: the staff gateway has exactly one authorizer, the
  shared one none for back-office (after the move). Held by `gateway-placement.contract.test.ts` -
  a new stack must be added to its placement table or the test fails.
- **How it was moved without an outage** (history - the machinery is removed): a
  `staff_gateway_cutover` variable stepped `prepare → forward → website → complete`, with five
  temporary `ANY /<prefix>/{proxy+}` routes on the shared gateway forwarding to the staff one, so
  stacks moved one at a time while the website kept its old address. `catalog` went first to free
  room for them (product review was the one planned gap); `inventory-staff` before `inventory`; the
  authorizer removal last. Record: `specs/075-staff-gateway/quickstart.md`.
- **Fullness is measured three ways**: `gateway-capacity.contract.test.ts` (the tree), `make
  gateway-usage ENV=dev` (deployed), hourly `gatewayUsage` in `admin` → `Effy/Platform
  GatewayUsagePercent`, alarms at 75% (plan) and 90% (stop adding). Rule and options:
  [docs/api/path-assignment.md](docs/api/path-assignment.md). ⚠ Never merge routes to fit.
- **Found while building**: `make dns-verify` probed `/admin/healthz` on the shared gateway and would
  have gone on passing on two matching 404s; it now probes a service that lives on each gateway.
- **Still open (operator)**: one `make plan ENV=dev` after the clean-up (must show no changes); walks
  W1, W4–W7 (back-office unchanged, live updates, cross-audience 401s, one refund and one
  cancellation, the usage metric and an alarm).

**074-customer-points - Customer Points (store credit).** 🚧 **CODE-COMPLETE AND MACHINE-VERIFIED. NOT
DEPLOYED, NOT COMMITTED, NOT WALKED (2026-10-08).** First slice of the delivery model v2 programme
([docs/prd/2026-10-delivery-model-v2-backlog.md](docs/prd/2026-10-delivery-model-v2-backlog.md), epic
E1); spec 080 (courier override compensation) is its first automatic creditor. Sign-off:
[specs/074-customer-points/SIGNOFF.md](specs/074-customer-points/SIGNOFF.md).
- **What it is**: a points balance per customer that staff credit, the customer spends at checkout,
  refunds return, and time expires. One point = one cent, 12 months, both business settings.
- ⚠ **THE BALANCE IS NEVER STORED.** `points_entry` + `points_allocation` are append-only; the balance
  is `public.points_usable` and nothing else computes it. `@effy/edge-shared/points` is the ONLY writer
  (`points-append-only.guard.test.ts`); the shopper role has UPDATE/DELETE revoked on both tables.
- ⚠ **POINTS ARE A WAY OF PAYING, NOT A DISCOUNT.** `order.grand_total_amount` is unchanged;
  `payment.amount` is now the **CARD** amount (total − points). Anything that read `payment.amount` as
  "what the order cost" must add `order.points_value_amount` - the refund ceiling was the one place,
  and it does.
- **Checkout**: points are HELD at the intent call (`points_hold`, 069's slot pattern) and SPENT inside
  `finalizeSucceeded`. A late payer whose hold lapsed spends what is left; the gap is recorded on the
  order (`points_shortfall_amount`) and alarmed. A points-only order makes no provider call
  (`payment.provider = 'points'`). A card remainder under A$0.50 is refused.
- **Refunds**: split by CUMULATIVE proportion (`splitRefund`), so partial refunds end at exactly the
  points spent and the card paid. Only the card part reaches the provider; points return when the
  card part is accepted, once, whichever of submission / webhook / reconciler gets there first.
- ⚠ **A SHOP COULD HAVE LEARNED AN ORDER WAS PAID WITH POINTS** - the shared refund result gained the
  split and the shop-manager route returned it whole. Found by writing the isolation test; fixed with
  `withoutPaymentSplit`, pinned by `shop/src/points-isolation.contract.test.ts`.
- ⚠ **A POINTS-ONLY CHECKOUT COULD LEAVE A PAYABLE CARD INTENT BEHIND.** The gateway gained
  `cancelPaymentIntent`; checkout cancels the earlier intent, and if it was already paid settles that
  and refuses the points payment.
- ⚠ **A WEBHOOK CAN SETTLE A REFUND BEFORE `markSubmitted` RUNS**, skipping where points came back.
  `settleByProviderId` now returns them too (idempotent per refund).
- ⚠ **THE 071 CUSTOMER-UPDATE GUARD WAS WIDENED ON PURPOSE**: a new live kind `points`, and a fourth
  allowed builder (`points/announce.ts`). No points rule involves a shop, so the guard's reason holds.
  `live_kinds` in `infra/envs/dev/live.tf` gained `points` (the contract test caught the omission).
- ⚠ **THE SHARED GATEWAY IS FULL (300/300 ROUTES, 300/300 INTEGRATIONS).** The first dev deploy of
  `customer` was refused by AWS at 299 + 2. The two customer points routes were merged into one
  (`GET /customer/v1/points` returns balance + a history page). **No route can be added to this
  gateway now**; the route limit is adjustable, the integration limit is not. The operator agreed
  (2026-10-08) to a second gateway - that work precedes 075.
- **New back-office screen**: Customers (search by order number or email - deliberately no browsable
  register), with credit / remove / history / settings.
- **Not built, recorded**: customer push deep links (the app routes no push tap at all); a points line
  in the refund email (nothing sends `order-refunded`); forfeiture's caller (the erasure worker does
  not exist - candidates register item 3).
- **Verified**: typecheck clean; shared 638, commerce 295, customer 220, orders 95 (all with real
  databases), back-office 297, customer-web 613, three mobile apps + an iOS compile; 8 proofs broken
  once and caught. The two shop failures recorded under 073 are unchanged.
- ⚠ **Testcontainers' Ryuk hung on this machine** after a killed run; the suites were run with
  `TESTCONTAINERS_RYUK_DISABLED=true` and the containers removed by hand. Restart Docker Desktop.
- **⚠ Open**: `make db-up`; deploy `notifications` FIRST, then `commerce` + `orders` + `shop`
  **together**, then `customer`; `terraform apply` (live kind, 4 alarms); web pipelines; mobile build.
  Legal review of the points terms (promotions-terms v2). Walk V1–V7.

**073-order-dispatch-control - Simple Order Status & Driver Assignment in Orders.** 🚧 **CODE-COMPLETE
AND MACHINE-VERIFIED. NOT DEPLOYED, NOT COMMITTED, NOT WALKED (2026-10-07).** Simplified mid-plan on
operator direction ("simpler is better"). Sign-off:
[specs/073-order-dispatch-control/SIGNOFF.md](specs/073-order-dispatch-control/SIGNOFF.md).
- ⚠ **THE DEFECT: STATUS WAS GUESSED FROM THE SHOP'S STATUS ALONE.** Checked against live dev data - the
  records were right. Back-office said "At hub" (standard) / "Out for delivery" (same-day) the moment a
  driver picked a package up; hub check-in changed nothing anywhere; the shop console stopped at
  "Collected"; hub check-in told no shop. Now ONE derived status in nine words
  (`@effy/edge-shared` `packageStatus`, `@effy/shared-types` `STATUS_WORD`), read by orders and shop,
  shown by one `PackageStatusPill`; four app-local label maps deleted; `package-status.guard.test.ts`
  keeps them out. Hub check-in, drop started/failed and not-collected now announce to the shops.
- **Who has it**: Driver column + "Needs a driver" filter; each package shows Collect / Deliver lines
  with a one-line "how" (`round_package.assigned_note`, written once - by the planner in plain words,
  or "Assigned by Ann").
- **Manual**: "Assign to…" (also the way to move) and "Unassign", with drivers grouped Fine / Concern
  (not cleared for the area, may run late - a person may accept) / Can't take it (refused by the
  server). Built on the planner's own gather, rule and `commitWave` - no second placement path. Every
  action ends with a one-line toast.
- **Removed**: the round lock (since 072 the planner never moves assigned work), the planning-passes
  list, the Dispatch nav item (now Orders → Assignments; old links redirect), the word "wave".
- **Verified**: typecheck clean; edge-shared 586, fleet 288, driver 177, back-office 294, shop-web 450,
  shared-types 71 - all with real-database tests; 8 negative proofs + the guard each broken once.
  **Three failures pre-date 073** and fail without its changes: orders `recordArrival` concurrency
  (intermittent), shop "pages with a total order", shop attention "resolves recipients" (`column "id"
  does not exist`).
- **⚠ Open**: `make db-up` (additive); deploy `fleet`, `orders`, `shop`, `driver` (any order); back-office
  and shop-web. `driver_round.locked_by_sub` is now unused - drop it in a later migration. Walk V1 first.

**072-immediate-driver-assignment - Immediate Driver Work Assignment.** 🚧 **CODE-COMPLETE AND
MACHINE-VERIFIED across the migration, both edge services, the driver app, the console and the
infrastructure. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON (2026-10-07).** Sign-off:
[specs/072-immediate-driver-assignment/SIGNOFF.md](specs/072-immediate-driver-assignment/SIGNOFF.md).
- **What changed**: every 5-minute pass now assigns every package a driver can take, however far off
  its run or window. First come, first served - nothing rebalances. A round OPENS at its run time (or
  window start) less `planning_lead_min`; before then it is readable in full and every progressing
  driver route answers **409 `round_not_open`** (`driver/src/work/open.ts`, guarded by
  `open.guard.test.ts`). The opening time is **derived, never stored** - `public.round_opens_at` is the
  only definition. Packages accumulate in one not-yet-begun round per driver per run/window.
- ⚠ **063 FR-035 WAS NEVER BUILT.** Going off duty returned no work to the pool; tasks T105/T125 were
  ticked. Harmless while rounds lived 45 minutes; fatal with early assignment. Now the first step of
  every pass (`planner/release.ts`): uncollected work of off-duty / stood-down drivers, and unbegun
  rounds whose run was deleted, go back. Collected goods and locked rounds are never touched.
- ⚠ **THE GATHER WEIGHED A LINE ONCE PER PRODUCT ATTRIBUTE.** It joined every attribute value to find
  `storage`, so a product with five attributes counted five times toward the capacity gate. Unseen
  because no fixture had order lines. Now a lateral per line.
- ⚠ **A DELIVERED PACKAGE WAS RE-GATHERED FOR DELIVERY** - its collection row stays `picked_up` and its
  delivery row is `delivered`, not `assigned`, so the `NOT EXISTS` passed. Masked by the planning
  window; the gather now requires `sf.status = 'collected'`.
- ⚠ **REASSIGN CHECKED A FICTIONAL ROUND** - hard-coded no refrigeration, 8 h, 12 min/stop, first zone
  only. A dispatcher could put chilled goods in a van that cannot carry them. Now the round's real
  needs, per zone.
- ⚠ **`nextRunInstant` FIRST USED `now + 24h` FOR TOMORROW** - on the 23-hour DST day that skips a whole
  day. Found by its own DST fixture; uses the next local date. The deleted `nextPlanningTime` had the
  same shape.
- **Alarms**: `DispatchWaveAssignedNothing` and the persistent-unassigned alarm would fire every night
  under continuous assignment; replaced by `DispatchUnassignedPastOpening` (unassigned work whose round
  has already opened). Unassigned reasons are now one standing row per package per stage, written only
  on change; a `dispatch_wave` row only for a pass that assigned something.
- **Verified**: `pnpm -r typecheck` clean · edge-shared **503** · edge-fleet **276** (incl. 52 container) ·
  edge-driver **174** (incl. container) · back-office **294** · driver-mobile `testAndroidHostTest`
  **71** + iOS main/test compile · `check-no-refresh-timers` OK · `terraform validate`/`fmt`. **Every
  container proof C1–C16 plus the guard and the two found defects was broken once and failed.**
- **⚠ Open**: ⚠ **deploy `driver` BEFORE `fleet`** (the reverse of 063) - the lock must exist before work
  is handed out early. `make db-up` first (additive, safe for the old fleet). `make apply` for the
  alarm swap. ⚠ **W7 (off duty before opening) is the most important walk.** Nobody has looked at any
  screen. Three-stop limit per collection round at the default 45-minute lead is unchanged - raise
  `planning_lead_min` if rounds need more.

**071-live-updates - Live Updates Without Polling.** ⚠ **BUILT FOR ALL SIX APPS; ONLY THE FIRST
SLICE IS DEPLOYED AND PROVED (2026-10-05).** 51/53 tasks - what remains is the operator's second
round of deploys and the walk. Sign-off, deploy order and what is still unmeasured:
[specs/071-live-updates/SIGNOFF.md](specs/071-live-updates/SIGNOFF.md). Which change tells whom:
[contracts/change-map.md](specs/071-live-updates/contracts/change-map.md).

No screen refreshes its data on a timer any more. The backend function that commits a change
publishes "this KIND of thing changed" to a managed channel (AWS AppSync Events - constitution
v3.1.0 permits it); each open app re-reads through its existing routes. Independent of push.
- ⚠ **AN UPDATE IS ONE WORD** - `{"k":"orders"}`. No id, no status, no amount. A duplicate, late or
  reordered update cannot show anything wrong, and there is nothing in it to leak.
- ⚠ **THE CHANNEL NEVER RE-CHECKS AN OPEN SUBSCRIPTION**, and a connection can live a day. So the
  channel name carries a ten-minute epoch and every app re-subscribes - through the authorizer -
  each epoch. Worst case a removed person hears for 12 minutes. This is the feature's one piece of
  real complexity, and it exists only because the service has no "disconnect this person" call.
- ⚠ **A CUSTOMER HEARS ONLY WHEN THEIR OWN PAGE WOULD CHANGE.** The page shows the LEAST advanced
  package, so on an order split across two shops the customer gets exactly the updates a one-shop
  order gives - the count and timing cannot reveal the split. Only three shared functions may build
  a customer's update; a guard test holds that.
- **One authorizer function** (`apis/edge-api/live`) for all four pools: verifies the token against
  the pool its issuer names, then checks the channel against the platform record. Customers are
  checked against their own token subject with no database read.
- **Three guards**: every state-changing route announces or is exempted with a reason
  (`change-map.guard.test.ts` - proved by removing one announcement: nine routes failed); names
  agree across TypeScript, YAML and Terraform (`live.contract.test.ts` - on its first run it caught
  a service granted the publish permission before it published anything); no refresh timer in the
  six apps (`scripts/check-no-refresh-timers.sh`, in CI).
- **Defects found while building.** (1) A fixed "re-read at most every 2 s" costs six reads for a
  ten-change burst and failed the spec's own bound; replaced with read-at-once, then one more after
  a second of quiet. (2) The guard's first version followed imports through `commerce`'s wiring
  module, so every cart route "reached" the refund service and the check was vacuous for the whole
  service. (3) customer-web's production build failed on `useState(() => Date.now())` in a
  prerendered client component - every unit test had passed. (4) The plan named OkHttp for the
  Android socket; the version catalog records that it clashes with the auth SDK's. CIO instead.
  (5) A server-side throttle on pick progress was planned and dropped: a frozen function cannot
  send "the last one, after a pause".
- **Cost**: under 0.05 USD a month now. About 4.8 USD at fifty shops (65 operations an order) -
  inside the 5 USD bound with little room; a 4 USD budget notifies the existing alerts topic.
- ⚠ **Not proved on a device**: that the CIO and Darwin engines send both WebSocket subprotocols.
  The mobile client passes against a fake socket on Android and compiles for iOS; nothing more.

**070-retire-core-api - One Backend: Retire the Always-On Shopper Service.** ✅ **THE MIGRATION IS
DONE (2026-10-05): the new services are live in dev, the clients are released, the old backend's
infrastructure is DESTROYED and its source is DELETED.** 96/102 tasks. ⚠ **NOT YET WALKED BY A
PERSON** - the fifteen-journey walk and the measurement harness are what remain. What the old
backend was, and how to recover its code: [docs/archive/core-api.md](docs/archive/core-api.md). Sign-off
and the operator's next steps: [specs/070-retire-core-api/SIGNOFF.md](specs/070-retire-core-api/SIGNOFF.md).
Route map and every deliberate behaviour change:
[contracts/api-migration.md](specs/070-retire-core-api/contracts/api-migration.md).

Every route the Go backend served (52) now has a home in the serverless backend, so the container
service, load balancer and image registry can be destroyed. Operator decisions, settled first: **one
cut-over with no fallback** (pre-launch - bugs are fixed forward); build and deploy first, destroy
after the apps are switched; the shop console's **live stream is dropped**, not rebuilt.
- **Two new services.** `storefront` (public catalogue, 8 routes) and `commerce` (cart, saved items
  and lists, promo, checkout, payment, the provider webhook, a shopper's orders, cancellation,
  refund requests - 40 routes and one schedule). Staff refunds went to the services that already
  owned those audiences: `orders` (back-office) and `shop` (shop manager).
- ⚠ **MONEY LOGIC LIVES ONCE: `@effy/edge-shared/payments`.** Payment finalisation, refunds,
  cancellation, the provider port. Three services call it; none re-implements it. It is NOT
  re-exported from the library's main entry, so only functions that import it bundle the provider SDK.
- ⚠ **SHOPPER SERVICES CONNECT AS `effy_shopper`, A ROLE WITH `CONNECTION LIMIT 40`.** Function
  concurrency is uncapped and the database takes ~85 connections. At the limit the DATABASE refuses
  (SQLSTATE 53300) and the route answers a retryable 503; staff, shop and driver services use a
  different role and are untouched. ⚠ No password in the migration: `make db-shopper-role` sets it.
- ⚠ **THE WEBHOOK COULD LOSE EVENTS, AND NOW CANNOT.** The old handler recorded "seen" first and
  processed second, so a transient failure left the event marked and the provider's retry was thrown
  away as a duplicate. The insert into `stripe_event` is now the FIRST statement of the SAME
  transaction as the handling. Invalid signature → 400; handling failure → rollback and 5xx.
- ⚠ **REFUNDS LEFT UNCERTAIN ARE RESOLVED.** A submission the provider never answered stayed
  `submitting` for ever. `refundReconcile` (every 5 min) asks the provider whether it exists, records
  it if so, and otherwise sends it under the key stored on the row - never a new one.
- ⚠ **PROMO CODES WORK.** Both clients called `POST`/`DELETE /v1/cart/promo`; no such route existed.
- ⚠ **FOUR DEFECTS THE OLD BACKEND HAD, FOUND BY THE REAL-DATABASE TESTS.** (1) An empty cart
  reached the provider as a zero amount → 500. (2) Two shoppers paying at once for the last unit:
  stock stopped at zero but NEITHER order was flagged short - the shelf was read before it was
  locked. (3) **Two refunds issued at the same instant could each pass the ceiling**: a refund is
  recorded, committed, and only then sent, and in that window it was not counted. Only the provider
  refusing the second stood in the way. It now counts while in flight (60 s). ⚠ The test for it
  failed ONE RUN IN FOUR before the fix - it was nearly dismissed as flaky. (4) A stalled refund
  retried after the order was refunded another way would have exceeded what was paid.
- ⚠ **THE LIVE STREAM IS GONE, AND SO IS ITS PROMISE.** `GET /v1/shop/live`, `useShopLive`,
  `web-kit`'s stream reader and `shop_ops_poke` (migration `20261005075916`) are removed. Today
  re-reads every 30 s; 058's under-ten-seconds target is withdrawn and recorded in its sign-off.
  ⚠ Every 058 trigger is KEPT - three are now empty hooks - because the triggers are the list of
  changes a shop's screens depend on, which is what any replacement will need.
- ⚠ **THE "135 ms" PREMISE WAS A LAPTOP MEASUREMENT.** Principle III's two-path split rested on a
  latency figure taken from a workstation to Sydney, never in-region. Constitution **v3.0.0**
  replaces it with *Single Serverless Backend*; a plan may not introduce always-on compute.
- ⚠ **PROMETHEUS + GRAFANA WERE DOCUMENTED FOR MONTHS AND NEVER BUILT.** Four alerting files in
  `infra/observability/alerts/` were loaded by nothing. They are replaced by seven CloudWatch alarms
  in `infra/envs/dev/commerce-alarms.tf`, and `alarms.contract.test.ts` fails if an alarm watches a
  metric name or dimension value the code does not emit. ⚠ Money metrics all go to ONE namespace
  (`Effy/Commerce`) whichever service emitted them - an alarm per service would watch one of three.
- ⚠ **MIRRORED RULES ARE NOW ONE RULE.** The customer's progress word (`stageFor`), the refund
  ceiling's status set and the collection deadline were each written twice, in two languages, kept
  honest by tests that read the other side's source. Each now has one implementation.
- ⚠ **WIRE CONTRACTS HAVE ONE COPY.** The mobile app's contract tests each had a Go twin holding a
  hand-duplicated fixture. The backend tests now READ the literal out of the Kotlin file
  (`@effy/edge-shared/testing`) and compare it with the real mapper's output.
- **New guards.** `schema-drift.guard.test.ts` (no service names a dropped column - proven by
  re-introducing 051's `display_name` bug), `functions.guard.test.ts` (every signed-in commerce
  route resolves the platform's own customer record; every function answers overload), the
  append-only guard re-pointed with a "one writer" assertion, the trigger guard now forbids notifying.
- **Operator tools** moved to `apis/edge-api/ops` (TypeScript, run through the same `make` targets).
- **Deferred, on purpose:** the order-placed record is still written and not delivered; abandoned
  unpaid orders are still not swept (their window holds lapse on their own).
- ⚠ **STILL OPEN**: the verification walk (fifteen journeys, every surface) and the measurement
  harness (`scripts/verify-070/README.md`) - including ONE PAID TEST ORDER THROUGH THE NEW WEBHOOK
  ENDPOINT, which had not been seen when the old backend was destroyed; `make db-up` for
  `drop_shop_ops_poke` if not yet applied; the bill before and after. Bugs are fixed forward - there
  is no backend to fall back to.
- ⚠ **THE TEARDOWN APPLY LEFT A STALE STATE LOCK.** It destroyed the service, load balancer and DNS,
  then stopped at the image registry (which refuses deletion while it holds images) without
  releasing the lock. `terraform force-unlock`, empty the registry, apply again. `-lock=false` was
  not the answer: nothing was holding the lock, and skipping it would have hidden that.
- ⚠ **RULE FILES NOW SAY IT IN ONE SENTENCE**: every API is written in `apis/edge-api`
  (constitution **v3.0.1**, `CLAUDE.md`, `AGENTS.md`). The two files that used to hold a pattern to
  copy from the Go service are gone; `docs/archive/core-api.md` is reference, not a template.
- ⚠ **PRE-EXISTING, NOT FIXED:** two `shop` real-database tests fail with or without 070; and
  `scripts/check-no-telemetry-pii.sh` exits 1 on the notifications worker's `email` channel name.

**069 amendment (2026-10-07) - a same-day slot has no capacity limit by default.** On operator
direction (spec FR-008a). `delivery_slot.capacity` is now nullable and **NULL means no limit**: the
slot never fills and is closed only by its cutoff and the collection schedule. Back-office › Delivery
› Time slots asks with a checkbox ("Limit how many deliveries this slot takes"), unticked by
default; the number field appears only while it is ticked, and unticking it on an edit removes a
limit (sent as `null`; an absent key in a PATCH keeps the old value). Existing slots keep
the number they have. Touches the migration `20261007044315`, `@effy/edge-shared` (`judgeSlot`,
`finalize`), `fleet` slots, `@effy/shared-types` and back-office. ⚠ **Deploy order: migration first**
(`make db-up ENV=dev`), then `fleet`, `commerce` and `orders` (`finalize` is shared money code), then
back-office - the old `fleet` refuses a slot with no capacity, and the old column refuses NULL.
⚠ Not run: the real-database tests (no Docker in the session that wrote this).

**069-delivery-slots-dates - Delivery Time Slots & Standard Delivery Date.** 🚧 **81/82 tasks -
CODE-COMPLETE AND MACHINE-VERIFIED across the migration, the hot path, four cold-path services, both
customer surfaces, back-office and the driver app. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A
PERSON.** Sign-off: [specs/069-delivery-slots-dates/SIGNOFF.md](specs/069-delivery-slots-dates/SIGNOFF.md).
Client feedback R4b + R4c ([docs/prd/2026-10-client-feedback-prd.md](docs/prd/2026-10-client-feedback-prd.md)).

A shopper choosing same-day picks a time slot; a shopper choosing standard picks a day. Slots have a
cutoff and a capacity back-office sets. Settled with the operator first: a chosen standard day is
honoured **through the carrier** (049's model stands), and **the fee does not vary by slot or day**.
- ⚠ **NOTHING WROTE A DELIVERY PROMISE BEFORE THIS.** `promised_from` / `promised_to` had eleven
  readers and no writer since 047, so every order said "We'll confirm your delivery date". The PRD
  and the first spec both described a "date range the platform computes" that did not exist. 069 is
  the first writer, into the columns the readers were built for.
- ⚠ **"RE-CHECK AT PAYMENT" HAS TO BE A HOLD.** The client confirms payment with the provider
  directly; the intent call is the last server moment before the charge. It checks the slot and
  holds a place (10 min, configurable) under the slot's **row lock**, BEFORE the payment intent
  exists. Finalize confirms. A lapsed hold is not swept - it stops counting.
- ⚠ **THE LATE PAYER IS HONOURED AND FLAGGED, never moved or refunded.** Payment after the hold
  lapsed into a slot that has since filled keeps its window with `over_capacity = true`.
- ⚠ **THE STANDARD FALLBACK IS NO LONGER A SAFETY NET.** Before 069 a same-day request that could not
  be met was quietly priced as standard. That is now a refusal (`409` + `code` + a fresh quote):
  `slot_required`, `slot_unavailable`, `date_unavailable`. The one fallback left is a package the
  quote never offered same-day on.
- ⚠ **FINALIZE NO LONGER COPIES `promised_to` INTO THE SHOP'S READY-BY.** It was harmless only while
  nothing wrote `promised_to`. Left in, an order for next Thursday would tell the shop it is not due
  until Thursday - but a standard package waits at the HUB. Proven by restoring the line.
- ⚠ **"A BOOKING COUNTS" IS ONE VIEW**, `delivery_slot_load`, read by checkout (Go) and the console
  (TypeScript). ⚠ **NO GO↔TYPESCRIPT RULE DUPLICATE** this time: Go turns a slot's wall-clock times
  into instants once, at booking, and everything downstream reads the stored instants.
- ⚠ **ONE WORDING FOR "WHEN IT ARRIVES".** `formatArrival` in `shared-types` is called by the web
  panel and the receipt email; both apps carry a Kotlin twin tested against the same fixture, and a
  TypeScript test fails if an app's embedded copy of that fixture drifts. It uses no `Intl` to
  produce text - ICU's "5 pm" differs between runtimes.
- ⚠ **SAME-DAY IS OFFERED WHEN ANY DELIVERY CAN GO TODAY**, not every. customer-web and
  customer-mobile both gated on "every package", so a basket with one excepted shop could not be
  placed same-day though the server has resolved per package since 047. Such an order now asks for
  one slot and one day.
- ⚠ **THE PLANNER PLANS ONE DELIVERY WAVE PER WINDOW**, `planning_lead_min` before it opens, to the
  window's END. A window already closed falls back to end of day so the package is still sent.
  ⚠ The dispatcher's round detail now uses `orderRoundStops`; it had its own order.
- ⚠ **`effy-edge-admin` IS STILL FULL**: slot and delivery-day routes live in `edge-api/fleet` (171
  of 500 resources before), the handover list in `edge-api/orders`. The screens are tabs in the
  existing Delivery console.
- ⚠ **THE OVER-CAPACITY ALERT IS WRITTEN AND NOT LOADED** (`infra/observability/alerts/069-…`), like
  054's and 055's. **It pages nobody.** The slot's row says "N over capacity".
- **Verified**: typecheck **21/21** · shared-types **57** (was 34) · edge-fleet **236** (196) ·
  edge-orders **78** (56) · edge-driver **137** (132) · edge-notifications **63** (45) · customer-web
  **593** (536) · back-office **278** (245) · customer-mobile **380** (352) + iOS compile ·
  driver-mobile **62** (54) + iOS compile · Go clean, checkout/refunds/orders green with containers ·
  bundle gate within budget · **eight things proven by breaking them**, including the row lock (20
  concurrent customers, capacity 3).
- **⚠ Open (1)**: the operator's deploy and walks. ⚠ **`edge-deploy SERVICE=fleet` and CREATE SLOTS
  BEFORE `core-deploy`** - same-day needs an open slot from the moment the hot path deploys. Then
  `orders`, `driver`, `notifications`, the two web apps and the two apps. No Terraform changed.
  ⚠ An older mobile build choosing same-day gets a generic checkout error. ⚠ Hub turnaround (60 min)
  and carrier lead time (1 day) are guesses, labelled as such in the console. Registers:
  [customer](docs/audiences/customer-capabilities.md) §069 ·
  [driver](docs/audiences/driver-capabilities.md) §069 ·
  [admin](docs/audiences/admin-capabilities.md) §069. Guides:
  [delivery](docs/delivery-console-guide.md), [orders](docs/order-console-guide.md).

**068-customer-lists - Customer Lists.** 🚧 **58/61 tasks - CODE-COMPLETE AND MACHINE-VERIFIED across
the migration, the hot path and both customer surfaces. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A
PERSON.** Sign-off: [specs/068-customer-lists/SIGNOFF.md](specs/068-customer-lists/SIGNOFF.md). Client
feedback R3 ([docs/prd/2026-10-client-feedback-prd.md](docs/prd/2026-10-client-feedback-prd.md)).
⚠ Built on an UNCONFIRMED reading of the request: lists a customer names, not product categories.

A shopper names their own lists ("Weekly Items"), puts saved products in any number of them, and adds
one list to the cart in one action. The old saved list is the default list, "Saved". **Retires 033
FR-066.**
- ⚠ **`customer_saved_item` KEPT EVERY COLUMN AND CHANGED MEANING**: it is now "a product saved in ANY
  list". Lists are two new tables beside it. That left the heart's membership read, the 200 cap and
  the remembered price untouched. ⚠ **INVARIANT: a saved row exists iff the product has a list
  entry.** A composite FK gives one direction; `sweepOrphansSQL`, in the same transaction as any
  removal, gives the other. No trigger.
- ⚠ **THE HEART'S UN-SAVE IS REFUSED BY THE SERVER (`409 in_named_lists`)** for a product in a named
  list. Not a client rule: every installed mobile build sends `DELETE /v1/saved/{id}` without knowing
  lists exist. It gets the refusal and its own revert restores the heart.
- ⚠ **THE WEB MIRROR'S STORAGE VERSION MUST NOT BE BUMPED.** `effy:saved:v1` discards on a version
  mismatch and is a guest's ONLY copy of what they saved. `namedIds` is optional inside v1.
- ⚠ **A REFUSAL'S REASON IS THE LAST SEGMENT OF THE PROBLEM `type`.** Two list refusals share `400`.
  Web: `DomainError.type` → `reason` in the proxy body (both additive). Mobile:
  `ensureListSuccess`, because `toAppException` maps EVERY `409` to "wrong password mode".
- ⚠ **ONE `listSQL` FOR EVERY LIST.** It carries the verdict `CASE`; a copy for named lists would be
  a second place for the next availability term to be forgotten.
- ⚠ **NAME UNIQUENESS LIVES ONLY IN `customer_list_name_uq`.** The service inserts and maps the
  violation; a check-then-insert would race and a Go case-fold would drift from Postgres `lower()`.
- ⚠ **`/` HAD 0.3 KB OF GUEST BUDGET, NOT THE 2.1–5.5 KB `bundle-budget.mjs` SAYS.** The chooser is
  reached only through `import()`. `/` is at 173.8 of 174 now.
- ⚠ **PRE-EXISTING, FOUND AND FIXED**: the saved-items container tests were **red at HEAD** (seed
  inserted into the withdrawn `delivery_pricing_rule`); they now load the real migration. And web
  add-all rendered a list of product ids as a count.
- ⚠ **MINE, CAUGHT ONLY BY `next build`**: `/saved/[listId]` awaited `params` outside Suspense.
- **Verified**: typecheck 21/21 · saveditems **95** with containers · customer-web **536**, build +
  bundle gate pass · customer-mobile **352** Android host, iOS test target compiles · three negative
  proofs.
- **⚠ Open**: `make db-up` → `core-image-push && core-deploy` → **the two repair statements and the
  zero-orphans check** (the old core-api writes list-less saved rows in between) → customer-web →
  walks, incl. the previous mobile build's heart. The e2e a11y suite was not extended. The client
  has not confirmed the reading or answered the starter-lists question.

**067-product-approval-margin - Product Approval & Effy Margin.** 🚧 **68/70 tasks - CODE-COMPLETE
AND MACHINE-VERIFIED across the migration, the hot path, four cold-path services (one new), the
back-office console, shop-web and shop-mobile. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.**
Sign-off: [specs/067-product-approval-margin/SIGNOFF.md](specs/067-product-approval-margin/SIGNOFF.md).
Client feedback R1 + R2 ([docs/prd/2026-10-client-feedback-prd.md](docs/prd/2026-10-client-feedback-prd.md)).

A shop no longer publishes. Effy approves a new product - setting its margin - before it goes on
sale, and approves every later change to its details. Stock is never reviewed.
- ⚠ **`price_amount` STAYS THE CUSTOMER PRICE.** It is read in ~14 hot-path places; renaming its
  meaning would have changed every one. The new column is `shop_price_amount`, **nullable**: NULL
  means "same as `price_amount`", and every reader takes `COALESCE(shop_price_amount, price_amount)`.
  `NOT NULL` would have broken every writer that predates it.
- ⚠ **"ON SALE NEEDS AN APPROVAL" IS A CHECK ON THE TABLE** (`status <> 'active' OR approved_at IS
  NOT NULL`). A never-approved product stays `draft` with a `review_state`; there is no new status,
  so the availability rule (054) and every storefront read are untouched.
- ⚠ **A PENDING CHANGE LIVES IN ITS OWN ROW** (`product_change`, one per product, plus
  `product_change_media`). The live product is not touched until approval, so "customers keep seeing
  the approved version" is true by construction, and a send-back has nothing to undo.
- ⚠ **A NEW COLD-PATH SERVICE, `apis/edge-api/catalog`** (routes `/catalog/v1/…`, back-office
  authorizer). Every decision is ONE transaction under a row lock, checked against the version the
  reviewer saw - compared as `updated_at::text`, never a JS Date (056's lesson).
- ⚠ **ONE MARGIN CALCULATION** (`edge-shared/lib/margin.ts`, whole cents, half-up). The console's
  preview mirrors it; the server's figure is the one that sells.
- ⚠ **THE SHOP NEVER SEES THE MARGIN AS A FIGURE.** It sees its own price and the customer price. A
  guard fails naming any `edge-shop` file that references the margin columns.
- ⚠ **AN ORDER LINE KEEPS BOTH PRICES.** Shop Insights and the shop's order lines are at the shop's
  price; order-level money on the shop order console stays what the customer paid (057 A3).
- ⚠ **THE ONE BLIND SPOT: an unwatched queue stops shops selling, silently.** `edge-catalog` emits
  the age of the oldest waiting item every 15 minutes; the alarm treats MISSING data as breaching.
- ⚠ **THE EDITORS OPEN ON THE SHOP'S LATEST VERSION, NOT THE LIVE PRODUCT** (`workingDetail`). The
  attribute editor re-sends the whole set, so seeding it from the live product would have silently
  reverted yesterday's proposal.
- **Deploy order matters**: `db-up` → `notifications` → `shop` **immediately** (the old shop
  service's Publish hits the new CHECK and 500s) → `catalog` → `make apply` (the alarm, after the
  emitter exists) → `core-deploy` → consoles.
- **Verified**: typecheck **21/21** · edge-shared **159** · edge-catalog **43** · edge-shop **460**
  with containers (+ the 2 already red) · edge-inventory **62** · back-office **245** · shop-web
  **456** · shop-mobile **115** Android host, iOS main and test compile · Go checkout container
  suite green · `tokens:check` unchanged · six negative proofs, all caught.
- **⚠ Open (2, operator)**: the deploy and the walks. ⚠ **W1 first** - after `db-up` the catalogue
  must look identical. Not done: shop-mobile cannot edit a product (its Edit button has been a
  no-op since 016); nothing notifies back-office staff of a submission; the 24 h alarm threshold is
  a default nobody at Effy chose. Registers:
  [shop](docs/audiences/shop-capabilities.md) §067 · [admin](docs/audiences/admin-capabilities.md) §067.

**066-delivery-instructions - Customer Delivery Instructions.** 🚧 **49/51 tasks - CODE-COMPLETE
AND MACHINE-VERIFIED across the hot path, three cold-path services, both customer surfaces,
back-office and the driver app. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.** Sign-off:
[specs/066-delivery-instructions/SIGNOFF.md](specs/066-delivery-instructions/SIGNOFF.md). Client
feedback R4a ([docs/prd/2026-10-client-feedback-prd.md](docs/prd/2026-10-client-feedback-prd.md)).

A shopper tells the driver how to deliver: "Leave at the door" / "Meet at the door" and/or a note of
up to 250 characters, optionally saved as an address's default.
- ⚠ **COLUMNS ON THE ORDER, NOT KEYS IN `delivery_address`.** That jsonb snapshot is read by fifteen
  files in seven services, including the SHOP console and the RECEIPT EMAIL - both forbidden from
  showing instructions. A guard in `edge-shared` fails naming any shop or notification file that
  references them.
- ⚠ **ONE RULE, PINNED ACROSS TWO LANGUAGES.** `normaliseDeliveryInstructions` lives in
  `shared-types`; the Go hot path carries a mirror; both test suites read the SAME fixture file. The
  limit is counted in code points (an emoji is one), matching PostgreSQL's `char_length` CHECK.
- ⚠ **THE HOT PATH NEVER READS AN ADDRESS'S SAVED DEFAULT.** An order stores what its own request
  carried; prefilling is the client's job. So an address edit cannot reach a placed order - by
  construction, and a source guard keeps it that way.
- ⚠ **THE DRIVER FIELD WAS ALWAYS NULL.** `DeliveryDropDTO.instructions` existed since 049 and three
  screens rendered it; 066 is the first thing to fill it.
- ⚠ **MY OWN DEFECT, CAUGHT BY A TEST**: customer-mobile's JSON omits nulls and the address PATCH
  reads an omitted field as "leave alone", so a cleared default sent as `null` would have silently
  KEPT it. It goes out as `{}`.
- **Verified**: typecheck 20/20 · customer-web **489** (bundle byte-identical on 16 routes) ·
  edge-customer **217** · edge-driver **132** · edge-orders **57** · back-office **233** ·
  customer-mobile **331** + driver-mobile **54** Android host, both iOS test targets compile · five
  negative proofs, all caught.
- ⚠ **Open**: `db-up` → `core-deploy` (**before** pushing customer-web, or instructions are dropped
  silently) → `edge-deploy SERVICE=customer|orders|driver` → push → app releases → walks W1–W13 and
  the two live checks (251-character `curl`; sentinel-note log sweep). The telemetry event emits
  nothing. ⚠ `make storefront-locks` is red **at HEAD**, unrelated to this slice.

**065-driver-item-manifest - Driver Item Manifest & Temperature Classes.** 🚧 **41/43 tasks -
CODE-COMPLETE AND MACHINE-VERIFIED. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.** Sign-off:
[specs/065-driver-item-manifest/SIGNOFF.md](specs/065-driver-item-manifest/SIGNOFF.md). Client
feedback R5 ([docs/prd/2026-10-client-feedback-prd.md](docs/prd/2026-10-client-feedback-prd.md)).

Drivers see every item in each package, marked Frozen / Chilled / Normal, at pickup and at the door.
- **The class is a SNAPSHOT on the order line** (`order_item.storage_class`, written by checkout),
  not a read of the live catalogue - a shop's later edit must not rewrite what a driver is told
  about goods already packed. ⚠ NULL = sold before 065, shown as "Class not recorded", **never
  Normal**, and deliberately not backfilled.
- ⚠ **TWO PRE-EXISTING DEFECTS FIXED**: every package at a shop stop carried the stop's whole item
  list (three packages of 2, 5 and 1 each read "8 items"), and a drop always reported **one**
  package however many it held.
- ⚠ **The storage attribute's values are back-office DATA.** Copying `value_text` straight onto the
  order line would let an admin-added fourth value fail the CHECK and stop a shopper paying;
  anything not exactly `frozen`/`chilled` is written `ambient`.
- ⚠ **A drop's packages are labelled by POSITION only** - a package is one shop's portion.
- **Verified**: typecheck 20/20 · edge-driver **128** with containers (+24) · 4 Go container tests
  against every migration · driver-mobile **49** Android host tests + iOS test compile · four
  negative proofs, all caught.
- ⚠ **Open**: `db-up` → `core-deploy` → `edge-deploy SERVICE=driver` (**never before `db-up`**) →
  app release → walks W1–W10. `driver_manifest_opened` is declared, not emitted. ⚠ Two `edge-shop`
  container tests are red **without** this slice (attention recipients; order paging).

**063-driver-work-assignment - Driver Work Assignment & Wave Planning.** 🚧 **155/183 tasks -
CODE-COMPLETE AND MACHINE-VERIFIED across the migration, both edge services, the console and the
infrastructure. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.** Sign-off:
[specs/063-driver-work-assignment/SIGNOFF.md](specs/063-driver-work-assignment/SIGNOFF.md).

**Slice C of the logistics rebuild** - the engine between 061's fleet and 062's clearances.
- ⚠ **THE DEFECT: nothing on the platform assigned work to any driver.** The old work model was torn
  down deliberately (2026-09-20) and nothing replaced it, so a shop could pick, pack and mark ready
  every order it had and **no driver was ever told**. Now: ahead of each configured collection run the
  planner gathers ready packages, applies hard gates, balances by load and pushes a round; the driver
  collects, checks in at the hub, and same-day work goes back out.
- ⚠ **THE TEARDOWN REMOVED SIXTEEN ROUTES AND NOTHING FAILED.** The driver app calls **21** routes; the
  backend served **6**. Its client code and the `driver.ts` contract were fully intact - five HTTP
  repositories, all wired into ViewModels - so nothing compiled wrong and no test failed. Found by
  reading the app. `route-inventory.guard.test.ts` now reads the routes the Kotlin actually calls and
  fails naming any the service does not declare; Slice D's three proof routes are explicit deferrals.
- ⚠ **THE FLAGGED CUTOFF DECISION IS SETTLED**: a **deliberate Go↔TypeScript duplicate pinned by a
  cross-language contract test with DST fixtures**. Calling `core-api` was rejected because wave
  planning would then depend on the hot path being up, and **a missed wave is silent**. Both halves
  proven by breaking each in turn. ⚠ 054 spent a slice deleting a rule written in 14 places; this
  writes one in two on purpose, and is justified only while those fixtures agree.
- ⚠ **SIX COLUMN NAMES THAT TYPECHECKED PERFECTLY**, found only by running every query against real
  PostgreSQL: refrigeration is the `storage` **attribute** in `value_text` (not a column);
  `order.delivery_address` is a **jsonb snapshot** (not an FK); `delivery_zone.postcode` is a mapping
  table; `is_active` is `status`; `customer_address.postcode` is `postal_code`; `fulfillment_event`
  has `event_type` with a closed CHECK. 056 recorded two of these exact shapes.
- ⚠ **AN FK THAT WAS WRONG IN PRINCIPLE.** `round_stop.customer_address_id` pointed at
  `customer_address`, but orders **snapshot** the address as jsonb (019 R13) precisely so a customer
  editing their address book cannot corrupt a placed order. The stop now references the order.
- ⚠ **`driver-contract:check` WAS ALREADY RED AT HEAD** - `1b386d8` added `expectedEndAt` and never
  regenerated the Kotlin, which also still carried `LocationRequest { lat, lng }`, a DTO D22 removed.
- ⚠ **TWELVE NEGATIVE PROOFS, AND FOUR FOUND SOMETHING.** NP7 targeted a line nothing reads (exposing
  dead code); **NP8's guard did not catch its own proof** (it matched `stops.sort(`, the break sorted
  `keyed`); **NP9's C14 did not exist**, then asserted against its own copy of the query; **NP11's C17
  did not exist** - T073 had been marked complete without being written. ⚠ **Two were tests already
  CLAIMED AS DONE.**
- ⚠ **CAPACITY IS WEIGHT-ONLY.** Vehicles record `payload_kg`, `load_volume_litres` and
  `crate_capacity`; the catalogue describes no product volume. A stated limitation, not an oversight -
  inventing a per-product volume would be a gate that looks enforced and is arithmetic over a guess.
- ⚠ **THREE THINGS REFUSED RATHER THAN FABRICATED**: delivery `instructions` (the contract carries the
  field and **nothing stores it**), `proofCaptured`/proof (Slice D), activity read receipts (the feed
  is derived, so there is nothing to mark).
- **Verified**: `pnpm -r typecheck` **20/20** · edge-fleet **172** (was 121) · edge-driver **29**
  (was 10, with **zero** container tests) · edge-shared **121** (was 75) · back-office **214** ·
  **21 container tests against the REAL migrations** (loaded from `db/migrations`, not transcribed -
  which surfaced ten fixture errors at once). **UNMODIFIED**: edge-orders **16**, edge-customer
  **170**, edge-notifications **43**, edge-inventory **59**, customer-web **463**, shop-web **440**.
  Go clean · `tokens:check` **unchanged** · `terraform validate`/`fmt`.
- **⚠ Open (28)**: ⚠ **`edge-deploy SERVICE=fleet` BEFORE `SERVICE=driver`** - `driver` serves work
  `fleet` creates, and the reverse gives a driver an empty day indistinguishable from "no work today";
  `make db-up` (additive, safe before the deploy); `make apply` for two alarms; the dispatcher's
  reassign/lock **UI controls** (service layer and container proofs done, screens read-only). ⚠ **W5 is
  the most important walk** - a zone nobody covers must appear as unassigned *with a reason*. ⚠
  **Nobody has looked at any screen**: 039 shipped four live defects with a fully green suite. Parity
  register: [docs/audiences/driver-capabilities.md](docs/audiences/driver-capabilities.md) §063.

**059-shop-web-pwa - Shop Console as an Installable, Notifying Production App.** 🚧 **109/128 tasks
- CODE-COMPLETE AND MACHINE-VERIFIED across the migration, both edge services, the console and the
infrastructure. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON, AND NO NOTIFICATION HAS EVER
BEEN DELIVERED.** Sign-off: [specs/059-shop-web-pwa/SIGNOFF.md](specs/059-shop-web-pwa/SIGNOFF.md);
research deliverable: [specs/059-shop-web-pwa/research.md](specs/059-shop-web-pwa/research.md).

Makes `apps/shop-web` installable, makes it notify when a new order or an attention condition
arrives, and makes the console survive a shop-floor network dropout.
- ⚠ **THE DEFECT: the platform has decided to tell shops about new orders since 050, and told nobody.**
  `core-api/checkout/store.go:621` enqueues one `shop_new_order` intent **per active staff member of
  every fulfilling shop, on every paid order**; the worker resolves those to `device_token` rows; and
  `device_token.platform` was `CHECK (… IN ('android','ios'))` - while the shop audience works in a
  **web console**. Every intent since 050 was written, attempted and recorded `skipped`. **One line of
  the migration is the fix.** ⚠ **No backfill**: those rows are a record of a real defect, not a queue
  to replay - resending would notify operators about orders picked weeks ago.
- ⚠ **`POST /shop/v1/devices` ALREADY EXISTED.** Research found US1 needed no new producer and no new
  endpoint. The slice is one enum widening, one sender branch, and the client half.
- ⚠ **FCM WEB PUSH, NOT STANDALONE VAPID - and the rejected option is recorded with its reasoning.**
  Most 2026 guidance recommends `web-push` + VAPID, and for greenfield it is right: vendor-neutral,
  zero client SDK. Rejected because this is not greenfield - the existing outbox already carries
  retry, idempotency and **dead-token pruning** that a parallel sender would have to re-earn, and FCM
  is a **locked** technology (swapping it needs a constitution amendment).
- ⚠ **`awaiting_pick` BECOMES TRUE BY THE PASSAGE OF TIME**, which is the single fact that decided the
  architecture: there is no INSERT to hang a trigger on, so 058's trigger pattern and 054's per-write
  pattern both miss the most time-critical of the four conditions. A **scheduled evaluator** is the
  only shape that works. New table `public.shop_attention_state`; ⚠ **a row is DELETED when its
  condition clears**, and that delete is what makes "notifies again on recurrence" a consequence of
  the design rather than a rule somebody must remember.
- ⚠ **THE READER AUDIT FOUND A FOURTH READER THE PLAN'S RESEARCH MISSED** - `packages/shared-types/src/device.ts`,
  **dormant** (exported, imported by nothing), whose comment read *"Web push is out of scope this
  slice"*. Found by grep, not by a failing build, which is exactly how it would have sat contradicting
  the live contract forever. 053 and 056 each shipped a defect through an enum widening; 057 records
  the pattern a third time.
- ⚠ **AND A WAY FOR ONE UNKNOWN ROW TO KILL THE WHOLE DRAIN.** `worker/repository.ts` casts
  `PendingRow.type` with nothing checking it, so a row written by a newer producer would throw on
  `.title` and take **every audience's** notifications down - 053's "unconfigured FCM halted the whole
  drain" by another road. ⚠ **My first fix was wrong and was reversed**: making `copyFor` return
  `undefined` pushed an impossible case onto every call site and cost the "suites pass unmodified"
  proof. The lie is the **cast**; the boundary is where it had to stop.
- ⚠ **`manifest.webmanifest` WOULD HAVE BEEN ANSWERED WITH HTML AND A 200.** The Amplify SPA rewrite's
  extension allow-list (`amplify-consoles.tf`) did not contain `webmanifest`, so the console would
  simply not be installable - no error in the page, the build, any test or any log - and on iPadOS,
  where the Push API exists **only** for a home-screen app, that would have taken notifications with
  it. Proven against the live regex (NP1).
- ⚠ **THE BUILT SERVICE WORKER WOULD HAVE BEEN AN ES MODULE** while `pwa.ts` registers it as classic.
  It works today **by accident** (the bundle happens to emit no top-level import); a dependency change
  would break registration **only in a real browser**. Pinned to `iife`. 024's VectorDrawable and
  058's `WriteTimeout` shape - valid, compiling, tested, wrong only where it runs.
- ⚠ **ONE SERVICE WORKER, ENFORCED BY A TEST.** The Firebase SDK registers its own
  `firebase-messaging-sw.js` unless `getToken` is handed a registration; beside Workbox that is the
  documented **continuous-reload loop**. Two guards: one call site for `register`, and every
  `getToken` passes `serviceWorkerRegistration`.
- ⚠ **DATA-ONLY TO WEB, AND THE SERVICE WORKER ALWAYS SHOWS SOMETHING.** A `notification` block makes
  the SDK render a second banner; and **iOS revokes permission from a worker that receives a push and
  displays nothing**, so the fallback path is a platform rule, not defensive padding.
- ⚠ **TWO COALESCING MECHANISMS, DELIBERATELY OPPOSITE.** Attention coalesces at the **producer** (one
  intent per kind per run - a stock count can drop forty products at once); orders coalesce in the
  **service worker** by `tag` (batching them would delay the first, which is what SC-001 measures).
- ⚠ **`pnpm -r test` WAS GREEN WHILE `typecheck` FAILED** - vitest does not run `tsc`. 029 recorded it;
  it recurred here and was caught only by running the full typecheck separately.
- ⚠ **A `platform` DIMENSION ON THE EXISTING SEND METRIC WOULD HAVE BLINDED THE ALARM** (a dimensioned
  metric is a different metric in CloudWatch). Emitted as its own EMF record instead; 054 recorded the
  same shape.
- **Verified**: `pnpm -r typecheck` **20/20** · shop-web **429** (was 335) · edge-shop **357** (was
  314) · edge-notifications **43** · edge-shared **75** · build emits `sw.js` (iife) + the manifest ·
  `tokens:check` **UNCHANGED** · `brand-check` 62 assets · `check-no-emerald`/`check-no-jade` ·
  `terraform validate`/`fmt`. **UNMODIFIED**: back-office **191**, customer-web **463**, edge-customer
  **170**, edge-driver **10**, edge-admin **191**, `drain.test.ts` **12**, and `edge-shop/src/today/`
  **untouched entirely**. **TWELVE negative proofs, each executed by breaking the thing** - ⚠ NP7
  (dedupe keyed on the product id) and NP8 (nullable `subject_key`) are the two that leave a green
  suite and a feature that looks like it works; both are caught by multiple tests.
- **⚠ Open (19, all operator)**: ⚠ **the four Firebase values in `dev.tfvars`** (`terraform plan`
  REFUSES without them, deliberately - without the VAPID key the console boots, permission is granted,
  the toggle turns on and the tablet never rings, with nothing thrown); `make db-up ENV=dev`; ⚠
  **`edge-deploy SERVICE=notifications` BEFORE `SERVICE=shop`** - the consumer must learn the new types
  before the producer writes them; `make apply ENV=dev`; push to `dev`. ⚠ **Docker was down all
  session, so the 40 container tests have NEVER RUN** - 058 was the last slice for which that was true
  and its container tests then found three defects a green suite had missed. ⚠ **§3b of the
  [quickstart](specs/059-shop-web-pwa/quickstart.md) is the first moment anything here is proven**;
  **§6 - the capability walk - is what the brief actually asked for.** Parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §059.

**058-shop-today-insights - Shop Console: Today & Insights.** 🚧 **DEPLOYED TO DEV (first migration,
both backends, the console) and the screens answer. ⚠ A SECOND MIGRATION IS PENDING, NOT COMMITTED,
NOT DEPLOYED. NOT WALKED BY A PERSON.** ⚠ **Docker was down while this was written, so the container
tests ran only AFTERWARDS - and they found three defects the whole green suite had missed** (below).
Spec/artifacts:
[specs/058-shop-today-insights/](specs/058-shop-today-insights/); research deliverable:
[docs/insights-architecture.md](docs/insights-architecture.md).

Replaces 057's dashboard with **Today** (what needs doing right now) and adds **Insights** (how the
shop is performing) - the shop audience's first sight of its own revenue over time.
- ⚠ **RESEARCH FIRST, AS THE BRIEF DEMANDED** - `docs/insights-architecture.md` (24 cited sources)
  compares how Shopify/Stripe/Saleor/Medusa serve these two workloads, webhook-reliability practice,
  and **monthly cost at 10k and 500k orders/month**. It concludes: rollup tables in Postgres, **no edge
  runtime and no CDN cache** (every operator and the database are in Sydney; the payload is private
  per shop - Vercel's own docs now say run functions next to the data), and **SSE + Postgres
  LISTEN/NOTIFY** for live updates. **≈$0/month at 10k, ≈$13–14 at 500k**, against **$25–110** for
  every hosted realtime option - each of which *still* needs the same database listener.
- ⚠ **THE PLATFORM'S FIRST DATABASE TRIGGERS**, and the justification is narrow: **six services on two
  backends** write the tables these screens derive from. A poke or a dirty-mark written in application
  code must be remembered by every one of them, forever, and missing one is **silent** - 054's
  `availability`-in-14-places lesson. A trigger fires inside the writing transaction and cannot be
  forgotten. `triggers.guard.test.ts` enumerates every trigger function in `public` and **fails naming
  it** if one does anything beyond `pg_notify` + an `ON CONFLICT DO NOTHING` insert (proven by breaking
  it). ⚠ The `shop_ops` channel is **NOT the event backbone** (Principle VI) - a shop id, no envelope,
  no consumer may read business meaning from it.
- ⚠ **`core-api` GAINED A SECOND SHOP-POOL ROUTE** - `GET /v1/shop/live`, a recorded Principle III
  exception: API Gateway's HTTP API caps an integration at **30 s**, so the cold path cannot hold a
  stream, and Fargate is the platform's only long-running process. It carries **no data at all** (every
  frame is `data: {}`), so no shop READ moved to the hot path. ⚠ 057's comment claiming the refund was
  "the whole of the shop's reach into core-api" **was corrected in the same change** - a count in a
  comment is true only while someone maintains it.
- ⚠ **A LIVE-ONLY DEFECT CAUGHT BY READING THE CONFIG, NOT THE TESTS**: `http.Server.WriteTimeout` is
  **30 s** for this service and applies to a response's whole lifetime - so every stream would have died
  at 30 seconds while `httptest` (which sets no timeouts) passed every test. Cleared per-request with
  `http.NewResponseController`. This is 024's VectorDrawable shape: valid, compiling, tested, wrong only
  where it runs.
- ⚠ **TWO REAL BUGS IN THE CALENDAR ARITHMETIC, caught by the DST tests.** Rebuilding an instant from
  wall-clock fields is **ambiguous** on the day daylight saving ends (02:30 happens twice), and the first
  draft silently **skipped an entire trading hour**; and `nextLocalHour` "snapped" through the same
  ambiguity. A 25-hour day now yields **25 buckets** (02 twice) and a 23-hour day **23**, proven against
  real zone rules - plus Adelaide's **+9:30**, where local hours begin at :30 UTC and a UTC-hour bucket
  could never express them.
- ⚠ **REFUNDS ARE DATED WHEN ISSUED, NOT WHEN SOLD** - Shopify's own practice, and **the spec was
  amended** (FR-032) rather than the code bent: a reported past day then never changes because of
  something that happened later. Recomputation is **from source, never incremental**: 055 says a
  submitted refund can be rejected **thirty days later**, so a figure must be able to move backwards.
- ⚠ **THREE CONTROLS REFUSED, THREE CELLS REPLACED** - not styling. `New order` (a shop cannot create
  one), `Discount code` (codes are platform-wide and would discount other shops' items),
  `Message a customer` (a shop never gets the customer's email - 023 FR-018; the design's
  `orders@effy.shop` does not exist). `Conversion rate` / `New customers` / `Returns open` became
  **Can't supply · Cancelled · Ready for pickup**. ⚠ The refusals guard uses **word-bounded phrases over
  comment-stripped source** and was proven with the exact shape that defeated 057's first attempt
  (`✉Message a customer`, no delimiter).
- ⚠ **FR-006 IS STRUCTURAL, NOT A CONVENTION**: the Needs attention row, its unit figure, the badge, the
  sidebar badge and **both** Insights fulfilment cells render from ONE field of ONE cached query; the
  glance strip's money cells read the **same cache entry Insights reads**. Proven by breaking it.
- ⚠ **Insights may never touch raw orders** (FR-026) - `rollup-only.guard.test.ts` reads the repository
  and fails naming the file; the rollup job is the one place allowed to. Proven by injecting a join.
- **Principle II, three promotions**: 055's refund-proposal rule and 054's low-stock predicate moved to
  `@effy/edge-shared`; the pick-list renderer and the orders CSV export were extracted so Today and the
  order console cannot diverge. ⚠ **edge-orders' 16 tests pass UNMODIFIED** - the proof the first
  promotion changed nothing.
- ⚠ **THE CONTAINER TESTS FOUND A HOLE IN THE TRIGGER PATH - a second migration,
  `20260915171139_insights_mark_on_order_item.sql`.** The order triggers watch `AFTER UPDATE OF status`,
  which is the production path (019 creates an order `pending_payment` and pays it by UPDATE) - but a
  line ADDED to an order that is already paid (a correction, a re-fan-out) changes a shop's figures and
  marked nothing dirty. A third trigger on `public.order_item` INSERT closes it, with an idempotent
  backfill. ⚠ It also exposed that the FIXTURE was wrong in the same way - it inserted orders already
  `paid`, so the trigger never fired and the suite would have passed over an empty rollup.
- ⚠ **AND A PRODUCTION DEFECT IN THE PRODUCT ROLLUP THAT ONLY THE SECOND RECOMPUTE SHOWS.**
  `RECOMPUTE_PRODUCTS` deleted the day's rows in a **data-modifying CTE** on its own INSERT. PostgreSQL
  runs a WITH's sub-statements concurrently on one snapshot, so the INSERT's unique index still sees the
  rows the DELETE is removing: every **second** recompute of a day died on `shop_product_sales_day_pkey`
  - which is every correction, every reconciliation and every reversed refund, i.e. **exactly the
  idempotency the whole design rests on**. Split into two statements; proven by putting the CTE back.
- ⚠ **A THIRD, IN A TEST'S OWN CLOCK**: the top-products fixture derived its dates with
  `toISOString()` (UTC) while `local_date` is the **shop's** Melbourne date. Green in some timezones and
  red in others - it failed on a machine in `Asia/Colombo` at 17:17 UTC, when Melbourne had already
  turned over. The fixture now asks the shop's zone, like the service does.
- **Verified**: `pnpm -r typecheck` **19/19** · shop-web **335** (37 files) · edge-shop **314** ·
  web-kit **63** · edge-orders **16 UNMODIFIED** · edge-inventory **59** · Go build/vet/gofmt clean ·
  **12 new Go tests** (hub, handler, listener) · `terraform validate`/`fmt`. **Seven negative proofs**,
  each executed by breaking the thing. ✅ **WITH DOCKER UP**: edge-shop **364/364 across 29 files**
  incl. **40 container tests against the real migrations** (triggers, rollups, Today, orders), Go
  `shoplive` green (101.7 s), and **`orders/` 12/12 UNMODIFIED** - the proof the new trigger broke
  nothing that already worked.
- **⚠ Open (operator)**: ⚠ **commit the second migration + `make db-up ENV=dev`** (schema only - the
  running rollup job picks up the newly-marked buckets, so no code deploy); ⚠ **`make edge-deploy
  SERVICE=shop ENV=dev`** carries the product-rollup fix, which is a **code** change and does need one;
  then the [quickstart](specs/058-shop-today-insights/quickstart.md) walks W1–W13 - **W8** (a late refund
  lands in today's figures while the older day's revenue stays put) is the one that exercises the
  second recompute the CTE defect broke. ⚠ **Nobody has looked at any screen**: 039 shipped four
  live defects with a fully green suite. Parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §058.

**057-shop-web-redesign - Shop Console Redesign.** 🚧 **88/95 tasks - every phase BUILT and fully
machine-verified, INCLUDING against real PostgreSQL. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A
PERSON.** Spec/artifacts: [specs/057-shop-web-redesign/](specs/057-shop-web-redesign/).

Rebuilds `apps/shop-web` on an imported Claude Design mockup (project `951bb710`, read via
`DesignSync` - it is **not** in the repo), and adds the three capabilities the shop audience never had.
- ⚠ **AMENDMENT A1 (2026-09-10, design revision): PURCHASING REMOVED - deferred, not left dormant.** No
  Restock screen on shop-web OR shop-mobile; suppliers / purchase orders / default supplier gone from UI,
  edge-shop (10 routes), shared-types and telemetry; `20260910065158_remove_shop_purchasing.sql` drops
  the schema (refund `actor_kind='shop'` untouched). The low-stock READ stays (dashboard, back-office).
  Header: breadcrumb trail replaces the title (new opt-in `headerBreadcrumb` on `ConsoleShell`), primary
  action + theme toggle removed (appearance stays in the user menu). Default threshold → Catalog → Stock
  settings. See spec.md § Amendment A1.
- ⚠ **AMENDMENT A2 (2026-09-10, design revision): PRODUCT DETAIL IS FOUR TABS AGAIN** - Details
  (details · pricing · attributes) · Inventory (stock rules · stock movements) · Media · Visibility,
  default Details and **reset per product** (body keyed on `productId`). The summary rail is gone; its
  content is an **Activity** right-side `Sheet` whose change log shows **every** stock movement (the rail
  fit four), and Archive moved into the header (destructive label, operator decision). Sections are open
  (title + subtitle + action, one rule, label-over-value field grid) via new `DetailSection` /
  `FieldGrid` / `Field` primitives beside `Section`/`DetailRow`. ⚠ **The revision's variants, unit
  cost/margin, reorder point, "Last 30 days" stats, seeded log and coloured dots were NOT reproduced** -
  each slot carries the real equivalent (spec A2 §5, research R10); `inventory-guard` passes unchanged.
- ⚠ **AMENDMENT A3 (2026-09-10): THE ORDER CONSOLE - ORDERS LIST + ORDER DETAIL**, built to the
  design's MARKUP through three same-day revisions (a first pass on A2's conventions was rejected:
  "follow the design"). Current state (spec § A3 §2): **header** has no search; order pagination sits
  in the header on detail only. **List**: search · Filters (right sheet: Date · Payment · Delivery,
  immediate) · Export CSV; tabs row; count + Clear filters; saved views and body selects **removed on
  purpose** (FR-026). **Detail**: sticky bar + Activity (a right sheet) · "Items and fulfilment" with
  **per-line picking** (tick / Select all / Adjust → part / unavailable + note) and **Fulfil** → the
  Effy handover · narrow column = payment + Print pick list + Cancel order (= can't-supply) · Customer
  and delivery full width. Backend: edge-shop `src/orders/` (6 routes incl. `POST …/picks`), migrations
  `20260910090000` (tags, notes, widened `fulfillment_event`) + `20260911090000` (`pick_note`).
  ⚠ **Order money IS shown on shop-web (operator decision)**; the pick contract shop-mobile reads is
  untouched. ⚠ **A part pick records the remainder unavailable, and Fulfil marks untouched lines
  unavailable first** (FR-024) - the refund proposal keys on it, so nothing leaves short unrecorded.
  ⚠ Still refused as impossible, not stylistic: Capture, VAT, Duplicate/Resend/Print invoice/Edit
  order, carrier/tracking, returns, customer email/history/billing. ⚠ **Pre-existing defects fixed**:
  the shop refund's `restock` was parsed and IGNORED by core-api (FR-023, `SkipStockReturn`);
  `isAtRisk` flagged terminal orders. ⚠ A3's requirements are **FR-022…FR-026** (FR-016/017 were
  already taken). Verified: shop-web **290**, edge-shop **285** incl. **12 container tests vs the real
  migrations**. Open: commit, `db-up`, `edge-deploy SERVICE=shop` (+`orders`), `core-deploy`, the walk.
- ⚠ **THE MOCKUP IS A GENERIC E-COMMERCE CONSOLE, AND FOUR OF ITS SCREENS ARE THINGS EFFY CANNOT DO.**
  It ships payment **capture**, **carrier/tracking**, order-**line editing** and a **password** sign-in.
  Effy captures at payment (055 R3); a shop hands its portion to an Effy driver (049) and never sees a
  carrier; an order is a paid financial record 055 refuses to edit; and the shop audience is *strictly
  passwordless* - the pool has no password flow, so that field would collect a credential Cognito
  rejects. All four are refused by **source guards that read this directory and fail naming the file**.
- ⚠ **THE COLOUR LAW HELD, THREE TIMES.** The mockup carries a third `--warning` hue (amber), a
  `--destructive` that fails AA, and a dark `--success` **byte-identical to the retired 024 splash
  green** - which fired `check-no-emerald.sh` on my own comment. None adopted. `check-tokens.mjs` now
  checks **both** token files and a new `check-shop-theme.mjs` proves the shop layer overrides **all 36**
  platform colour vars, so a missed one cannot silently mix two neutral ramps. ⚠ `tokens:check` passes
  **unchanged** - the mechanical proof nothing reached the three mobile Compose themes.
- ⚠ **A SHOP-SCOPED TOKEN LAYER, INSIDE THE SHARED PACKAGE** (`design-system/src/tokens/shop.css`):
  the zinc ramp, Geist, a single 8px radius. Mechanism shared, values per-surface. ⚠ Recorded
  consequence: shop-web's radii now **diverge from shop-mobile's**, ending 017's SC-004 parity for this
  one surface. Intended, and written down so nobody "fixes" it as drift.
- ⚠ **`core-api` GAINED A THIRD COGNITO VERIFIER** (shop), on **exactly one route** - the refund. Same
  reasoning 055 used for back-office: the payment secret lives there and nowhere else. The gate asks
  **three** questions (active operator · `shop_manager` · at an active shop **that is on this order**);
  the third is what makes it unlike every other gate, and it is proven against real PostgreSQL.
- ⚠ **A LATENT DEFECT FOUND AND FIXED: every shop-issued refund would have been UNATTRIBUTABLE.**
  `actor_label` is resolved by a LEFT JOIN against `admin.staff` **only** - correct for back-office and
  matching nothing for anyone else. The moment a shop could refund, back-office's audit trail would
  render "-" with nothing saying anything was missing, in the table whose own comment calls that "the
  audit gap this table exists to close." Now joins both staff tables and the DTO carries `actorKind`.
- ⚠ **T006 WAS WRONG AND WAS NOT BUILT AS WRITTEN.** It asked for `initiated_by` +
  `initiated_by_shop_staff_id` on `public.refund`; that table has carried `actor_kind` + `actor_sub`
  since 055. Two columns answering one question is 033/052/053's shape. The migration **widens the
  CHECK** instead - after auditing all three readers, because 053 and 056 each shipped a defect through
  an enum widening.
- ⚠ **RESEARCH R5 WAS WRONG TOO.** It recorded 009's provisioning as safe to reuse as-is;
  `ensureShopUser` **re-enables a disabled account** (break-glass for a back-office admin, a trap for a
  shop manager). 056 records the identical shape as a shipped defect. The invite now **refuses** a
  reused email and names the situation, and never reaches Cognito.
- ⚠ **A DEFECT OF MY OWN, CAUGHT ONLY BY THE CONTAINER TEST**: a fully-`received` purchase order
  refused further receives. `received` is **derived**, so that broke idempotency (a retry errored) and
  correction (a mis-keyed receive could never be undone) - a derived state a human cannot escape, which
  is 056's stranded-work shape. Only `cancelled` refuses now.
- ⚠ **AND ONE GUARD THAT DID NOT CATCH ITS OWN NEGATIVE PROOF.** The FR-012 source guard required a
  delimiter after the phrase, so an injected `<RotateCcw />Capture payment` sailed through. Fixed to
  word-bounded phrases over comment-stripped source; **all six** injections now caught. 056 records the
  same near-miss.
- ⚠ **AND A BEHAVIOUR CHANGE A 054 TEST STOPPED ME SHIPPING**: sorting the restock query by supplier
  silently demoted an out-of-stock product at one supplier below a merely-low one at another. Grouping
  moved to the client; 054's urgency guarantee is untouched.
- ⚠ **THE SIX MAIN SCREENS WERE REBUILT AGAINST THE MOCKUP'S ACTUAL MARKUP, not just its tokens** -
  a second pass after the first delivered the theme and left five screens only lightly restyled. The
  shell (224px rail, 56px header carrying the screen's identity + live subtitle + search + theme + a
  route-derived CTA), catalog (segmented status tabs, `--muted` table head, 6 columns), product detail
  (six tabs collapsed into one scrolling column with a summary rail - ⚠ **superseded by A2**: four tabs
  + an Activity sheet),
  order detail (sticky action bar, activity timeline, address rail - ⚠ **superseded by A3**), sign-in (brand lockup + bare
  column) and the add-product wizard (⚠ **a modal turned into a ROUTE** with a progress rail and live
  preview - a URL survives the refresh a modal dropped). Shared chrome changes are **opt-in props** on
  `ConsoleShell`/`ConsoleHeader`/`OtpSignInCard`; back-office's **190 tests pass unmodified**, which is
  the proof.
- ⚠ **THE PLATFORM'S PILL SYSTEM WAS REVERSED TO A SQUARED ONE**, on operator direction, and the
  radius scale was WRONG on the first pass. `shop.css` bound sm/md/lg/xl all to 8px, read off the
  mockup's `--radius:8px`. Counting its actual declarations tells a different story: **131 controls
  hardcode 6px**, 17 containers use `var(--radius)`, 16px checkboxes use 4px. The 8px base is the
  CONTAINER radius. An 8px button on an 8px card has no hierarchy, which is why the console still
  looked wrong after the palette landed. Now **sm 4 / md 6 / lg 8 / xl 8**.
- ⚠ **`Button` AND `Input` CARRIED `rounded-full`** (051's "the platform's ONE button shape", h-11 pill
  fields). Both are now `rounded-md` / `h-9`, along with select, textarea, OTP field, card
  (`xl`→`lg`), menu surfaces (`md`→`lg`), menu rows (`sm`→`md`), the brand mark and the avatar
  (discs→6px squares). ⚠ **The badge went the OTHER way** - `md`→`full` - because a status chip is a
  lozenge around a word, a shape rather than a radius step; squared, it read as a tiny disabled button.
  ⚠ **This changes customer-web and back-office too** (they share the components and are queued for
  their own redesigns); their **458 + 190 tests pass unmodified**, and `tokens:check` is **unchanged**,
  so no mobile Compose theme moved.
- ⚠ **A NEW GUARD, `check-component-shape.mjs`**, because a reversal is exactly what gets half-undone
  later: someone reads 051's pill comment in the history and "restores" one component, and nothing
  fails - a class string is not typechecked and no DOM test looks at corners. It asserts controls are
  never pills, the badge always is, and **no surface is sharper than the rows inside it**. Proven by
  breaking all three.
- ⚠ **FOUR MORE MOCKUP BLOCKS REFUSED, all on order detail**: its money totals (a shop portion carries
  no order-level money - 020 SC-007 - and its "VAT 25%" is Swedish, while AU grocery is a mixed supply),
  its **Capture** button (Effy captures at payment, 055 R3), its **Duplicate**/**Edit order** (an order
  is a paid record 055 refuses to edit) and **Print invoice** (`canIssueTaxInvoice()` is false - no ABN,
  no per-item GST). Its `TONES` map was refused wholesale: amber is a third hue, and it uses `--success`
  as TEXT at 4.00:1, below the 4.5:1 bar that is exactly why `--success` has no `-foreground` pair.
- **Verified**: `pnpm -r typecheck` **19/19** · `pnpm -r test` **18 packages, 1,750 tests, zero
  failures** (shop-web **272** after A2, edge-shop **223** incl. **12 container-backed**, back-office **190**
  UNMODIFIED, edge-admin **191** UNMODIFIED) · Go build/vet/gofmt clean · `go test ./...` with Docker up,
  **refunds green incl. 4 new container tests against the real migrations** · `check-tokens` ·
  `check-shop-theme` · `tokens:check` **unchanged** · `check-no-emerald`/`check-no-jade`.
  **Negative proofs executed by breaking the thing**: the amber hue, the AA-failing muted-foreground, a
  dropped token override, a password field, and all six forbidden controls.
- **⚠ Open (7 tasks, all operator)**: the commit; `make db-up ENV=dev`; ⚠ `make apply ENV=dev` **first**
  (core-api needs `AUTH_SHOP_*` or it **fails closed at boot**, and edge-shop needs the shop-pool
  Cognito grant or every invite 500s); `core-image-push && core-deploy`; `make edge-deploy SERVICE=shop`
  and `SERVICE=inventory`; then the quickstart walks (incl. A2-09, the product-detail tabs + Activity sheet). ⚠ **Nobody has looked at any screen** - 039
  shipped four live defects with a fully green suite. Parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §057.

**056-driver-management - Back-Office Driver Management.** 🚧 **CODE-COMPLETE + FULLY MACHINE-VERIFIED
across the new service, the console, the migration and both corrections. NOT DEPLOYED, NOT COMMITTED,
NOT WALKED BY A PERSON.** Sign-off:
[specs/056-driver-management/SIGNOFF.md](specs/056-driver-management/SIGNOFF.md).

Builds the driver console **049 deferred in writing** - its own spec said "a full driver-management
console is out of scope for this slice unless folded in during planning." This is that slice.
- ⚠ **THE DEFECT: the driver app has been recording exceptions for a reader that does not exist.**
  `public.delivery_failure` and `public.collection_task_issue` are both annotated *"recorded for
  back-office follow-up"* - and `apis/edge-api/driver` is the **only** code that has ever touched
  either, and only to INSERT. A repo-wide search for a reader returns nothing. So a driver marks a drop
  undeliverable, the package stays `collected`, and the shopper keeps seeing "on the way" indefinitely
  with **nobody at Effy told**. [ORDER-FLOW-GAPS.md](ORDER-FLOW-GAPS.md) named this the **top remaining
  structural gap**; 056 builds the reader. ⚠ **Closed for Effy, NOT for the shopper** - no customer
  notification and no re-attempt scheduling; that is the slice this one unblocks.
- ⚠ **STANDING A DRIVER DOWN CAN STRAND PHYSICAL GOODS, PERMANENTLY AND INVISIBLY** - and this was in
  no register because nobody knew. `releaseIneligibleWork` correctly never yanks picked-up work (the
  packages are in a van), but `collection_task_package_uq UNIQUE(shop_fulfillment_id)` then keeps them
  claimed and the sweep's `NOT EXISTS` skips them **forever**, an order attached to each. **Derived on
  read, never stored** (027's counted-not-stored rule, third application); the operator is **warned and
  shown the itemised held work before confirming**, and releasing is an explicit human action because it
  asserts something about the physical world no query can know.
- ⚠ **A NEW COLD-PATH SERVICE, `apis/edge-api/fleet`** (18 routes, back-office authorizer), on a
  **measured** constraint: `effy-edge-admin` declared **77 handlers at 434/500** CloudFormation
  resources with `versionFunctions: false` **already spent** - and its own header records that the
  **driver routes** are what tipped it to 511 in the first place. The five 049 routes **MOVED** here, so
  admin goes **77 → 72** - the first time that stack has gone *down*. ⚠ Deliberately **not** in
  `edge-api/driver`, which would be structurally sound but where a mis-wired route hands a **driver** the
  ability to edit driver records, including their own employment status.
- **⚠ THE ACCESS GATE WAS A NEGATIVE TEST, AND THIS SLICE WOULD HAVE BROKEN IT.** `requireDriver` read
  `=== "disabled"`; widening the enum to three values meant a **suspended driver satisfied its negation
  and kept a working session** - stood down in the console, still signing in and being assigned work,
  with nothing failing. That is 055's lesson recurring on the very next slice (053's `<> 'delivered'`
  blocker, two new terminal states straight through it). Now `!== "active"`, with the test parameterised
  over every non-active state so a fourth status forces a decision instead of inheriting "permitted".
- **⚠ CREATING A "NEW" DRIVER SILENTLY OVERWROTE AN EXISTING ONE.** `ensureDriverUser` swallowed the
  exists exception and **re-enabled a stood-down Cognito account**; `insertDriver` upserted on conflict.
  Together: reusing a departed employee's work email adopted their record, overwrote name/zone/vehicle,
  **brought their sign-in back to life** - and reported success. Both halves now refuse, naming them.
- **⚠ A PROFILE FIELD COULD NEVER BE CLEARED.** `COALESCE($n, col)` cannot distinguish "leave alone"
  from "clear", so a zone once assigned was permanent. The write now reads the **presence** of a key.
- **⚠ DRIVER MANAGEMENT WROTE NO AUDIT ROW AT ALL** - the only privileged back-office domain that did
  not. Shops, promotions and catalog schema all do. ⚠ The audit detail records a PII field as
  **changed**, never its value: the emergency contact is a **third party** who never dealt with Effy.
- **⚠ THE CONCURRENCY TOKEN WOULD HAVE MADE EVERY EDIT FAIL, and only the container test found it.**
  `toISOString()` truncates to **milliseconds**; PostgreSQL stores **microseconds** - so
  `WHERE updated_at = $2` never matched its own row and every save would have said *"changed by someone
  else"*. Invisible to `tsc` (both strings) and to the mocked tests (they mock the repository). Also
  caught there: **two wrong column names** (`order.reference` → `order_number`,
  `customer_address.suburb` → `city`) that typecheck perfectly and fail only at runtime.
- **Verified**: `pnpm -r typecheck` **19/19** · `pnpm -r test` **1,908**, 20 packages, zero failures ·
  edge-fleet **91** (62 unit + **29 container-backed against real PostgreSQL**) · edge-admin **191
  UNMODIFIED** (the proof the extraction changed nothing else) · back-office **190** · Go clean ·
  `tokens:check` **unchanged** · `brand-check`. **SEVEN negative proofs**, each done by breaking the
  thing - ⚠ including one where **the break was NOT caught** and the guard had to be fixed: it matched
  only `{ driver }` and the injected leak was `{ driver: row }`.
- **⚠ Open (14, all operator)**: the baseline record; the commit; `make db-up`; ⚠ `edge-deploy
  SERVICE=fleet` **BEFORE** `admin` (or driver management answers nothing at all); `SERVICE=driver`;
  `make apply`; then the walks. ⚠ **§6 is the most important walk** - collect a real package, stand the
  driver down, confirm the itemised warning, release the stranded work. ⚠ **Nobody has looked at any
  screen**: 039 shipped four live defects with a fully green suite. Parity register:
  [docs/audiences/driver-capabilities.md](docs/audiences/driver-capabilities.md) §056.

**055-refunds-cancellation - Refunds & Cancellation.** 🚧 **90/106 tasks - ALL SIX USER STORIES BUILT
and fully machine-verified. NOT DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.** Sign-off:
[specs/055-refunds-cancellation/SIGNOFF.md](specs/055-refunds-cancellation/SIGNOFF.md).

Closes gap **G3** - the money half of the post-purchase story.
- ⚠ **THE DEFECT: money could go INTO the platform and never come back out.** `public.refund` did not
  exist; `order.status = 'canceled'` had been permitted by a CHECK since 019 and was **written by
  nothing** (055 is its first writer); a shopper whose items never arrived was told *"contact support
  and we'll sort it out"* by a screen whose own comment admitted no money could move.
- ⚠ **A REFUND IS A STATE MACHINE, NOT A CALL.** The provider accepting one means only *submitted*;
  the bank can reject it **up to thirty days later**. Five states - `submitting`/`submitted` answer
  "has the provider got it", `failed`/`refused` answer "could retrying ever help". `failed` counts
  against the ceiling so a bouncing retry cannot refund an order repeatedly; `submitting` does not, or
  an outage on our side would make the platform refuse money it still holds.
- ⚠ **`core-api` GAINED A SECOND COGNITO VERIFIER** (back-office) because the payment secret lives
  there and nowhere else (019 SC-012). Per-pool validation against that pool's own issuer - the shape
  Principle IV sanctions - **not** the auth proxy it forbids; the rejected alternative was the cold
  path forwarding an operator's token (research R1). Isolation proven in **both** directions.
- ⚠ **CANCELLING *IS* REFUNDING.** `CaptureMethod: automatic` means the money is captured at payment,
  so the provider's cancel operation never applies to an Effy order (R3).
- ⚠ **THE PUBLISHED POLICY WAS CORRECTED IN THE SAME CHANGE** (FR-016a) - as a NEW VERSION (`v2.md`),
  so a policy someone already read keeps its text and its date. It said "before it is dispatched"
  (looser than the platform can honour) and "to cancel, use the app" (untrue until this shipped). ⚠ The
  audit found a **second lie**: "refund **or replacement**", and the platform has **no replacement
  mechanism and no back-office order creation** - verified, not assumed.
- **⚠ MY OWN WORST DEFECT, CAUGHT BY READING THE CODE BACK**: `HandleWebhook` opened with
  `if evt.PaymentIntentID == "" { return nil }` - which is **every** `refund.*` event. Refund events
  were **discarded before they were deduped or dispatched**, and every test on both sides passed
  because each half was correct in isolation: `HandleRefundEvent` worked perfectly and was never
  called.
- **⚠ AND ONE I NEARLY SHIPPED**: neither customer surface carried `orderItemId`. `order_item` has no
  uniqueness on (order, product), so passing a product id where a line id is expected does **not
  error** - the join matches nothing and every item a shopper names is **silently dropped**. Third
  outing of that shape after `brand`, `badges` and (033) `productId`.
- **⚠ PRE-EXISTING, FOUND AND FIXED**: `cm-contract-check` was **already red at HEAD** (proven by
  stashing) - 054 committed the TS `errors` field and never regenerated the Kotlin. And the
  **account-closure blocker was wrong a third time**: 053 fixed the value and kept the shape, so both
  new terminal states satisfied `<> 'delivered'` and would have held a customer for seven days over a
  package nobody is carrying. Terminal states are now named positively.
- **Proposals are DERIVED, never stored** - only the *dismissal* is a row (027's counted-not-stored
  rule, third application). **Stock returns only where the platform can know it should** (item-derived,
  tracked, uncollected): inventing stock is worse than not returning it.
- **Verified**: `pnpm -r typecheck` **19/19** · `pnpm -r test` **1,813**, 17 packages, exit 0 · Go
  build/vet/gofmt clean · refunds **67** · edge-orders **54** · edge-shop **192** · edge-customer
  **203** · `email-check` **12 templates** · both mobile apps compile. **34 negative proofs**, each
  executed by breaking the thing.
- **⚠ Open (16)**: the commit; `make db-up`; ⚠ `make apply` **first** (core-api needs the back-office
  pool ids + CORS origin); `core-image-push && core-deploy`; `edge-deploy SERVICE=orders|shop`;
  registering the **`refund.*` webhook events** (without them no refund ever settles); then the walks.
  ⚠ **T097 is the most important open item on the platform** - force a real `refund.failed` and confirm
  the order stops claiming the money went back. ⚠ **Nobody has looked at any screen**: 039 shipped four
  live defects with a fully green suite. Register:
  [ORDER-FLOW-GAPS.md](ORDER-FLOW-GAPS.md) (**G3 closed**); operator guide:
  [docs/order-console-guide.md](docs/order-console-guide.md).

**054-product-inventory - Product Inventory (Shop-Managed Stock).** 🚧 **78/93 tasks - US1–US5 all BUILT
and FULLY machine-verified, ✅ INCLUDING SC-003 AGAINST REAL POSTGRESQL. NOT DEPLOYED, NOT COMMITTED,
NOT WALKED BY A PERSON.** Spec/artifacts: [specs/054-product-inventory/](specs/054-product-inventory/).

Closes gap **G2** - the top item in [ORDER-FLOW-GAPS.md](ORDER-FLOW-GAPS.md) after 053.
- ⚠ **THE DEFECT: nothing on the platform knew how much of anything a shop had.** `public.product`
  carried `status` and nothing else; a repo-wide search for stock/inventory/on_hand returned only
  prose. So a shopper could buy 20 of something a shop had 2 of, and the sole discovery mechanism was
  a picker at an empty shelf hours later - routing straight into G3, which has no money path.
  `20260710050004_shop_staff_rbac.sql:22` said it outright: "no address, hours, capacity, **or
  inventory** - those arrive with the slice that needs them." This is that slice.
- **Data**: one migration `<ts>_product_inventory.sql` - three columns on `public.product`
  (`stock_tracked` / `stock_on_hand` / `low_stock_threshold`), `public.stock_movement` (append-only),
  `public.shop_stock_settings`. ⚠ **COLUMNS, NOT A SIDE TABLE** (research R8): the availability rule is
  evaluated in 14 hot-path places incl. the storefront home read 029 rescued from a 3-second timeout,
  so a join would be added everywhere to learn one integer. ⚠ A `CHECK` makes **"tracked with no
  count" unrepresentable**, so FR-003 is the database's rule, not a service's.
- ⚠ **TRACKING IS OPT-IN PER PRODUCT.** An untracked product behaves *exactly* as before 054 existed -
  which is what makes this non-breaking for the entire existing catalogue on day one. **Proven, not
  asserted**: every pre-054 cart/storefront test passes with its expectations unmodified, and
  `TestUntrackedIsExactlyThePreviousRule` states the equivalence directly.
- ⚠ **ONE AVAILABILITY RULE, IN ONE PLACE** (`internal/platform/availability`). It was the literal
  `p.status = 'active'` written by hand in 14 spots across four features; adding stock meant changing
  the answer in all of them, and missing one leaves a surface quietly selling what a shop does not
  have - no error, no log line, no failing test. `guard_test.go` greps the hot path and **fails naming
  the file**; each legitimate non-product site carries an `availability-exempt: <table>` marker, so an
  exemption justifies itself where it lives instead of in an allow-list nobody reads while editing.
- ⚠ **THE SAME RULE DOES THREE DIFFERENT JOBS, and conflating them was a defect I shipped into Phase 2
  and caught in Phase 4**: **cart/checkout REFUSE** (money moves); **search/product page PROJECT**
  `available` (FR-013/A10 - an out-of-stock product stays listed, or saved lists, shared links and
  search results all break); **home rails FILTER** (FR-023, required since 025 - merchandising must not
  offer what cannot be bought). Making it a filter everywhere made sold-out products *vanish*.
- ⚠ **A NEW COLD-PATH SERVICE, `apis/edge-api/inventory`**, carrying **both** audiences' routes behind
  **two authorizers** (8 shop + 6 back-office). `edge-api/admin` declares 77 functions at **434/500**
  CloudFormation resources with `versionFunctions: false` already spent, so the assisted path had
  nowhere to go - 053 made the same call. One service means ONE stock service and repository instead of
  two that drift; API Gateway authorizers are per-ROUTE, so Principle IV holds structurally.
- **Stock reduces inside `FinalizeSucceeded`** - no dedupe key, because the status-guarded transition
  at the top already makes everything below it exactly-once. ⚠ **The shortfall is flagged BEFORE the
  deduction**: afterwards the shelf reads 0, so the deficit would report the whole line as short. ⚠ A
  **pick shortfall empties the shelf** (the picker has better information than the count did), but
  **un-flagging does not** - "it turned up after all" says nothing about how many more are there.
- ⚠ **A RESIDUAL OVERSELL WINDOW IS ACCEPTED, NOT CLOSED** (A6). Between creating a payment and it
  succeeding, another shopper can take the last unit. Reservations would need an abandoned-checkout
  sweep the platform lacks. Instead the pick line is **pre-flagged before picking begins**, moving
  discovery from "a picker at a shelf hours later" to "the moment the order arrives".
- **⚠ FOUR PRE-EXISTING DEFECTS FOUND AND FIXED**: (1) `toDomainError` in `@effy/api-client` read
  `problem.fields` while the wire carries **`errors`** - so `DomainError.fields` was `undefined` on
  **every refusal, on every surface, since the type existed**; 053 recorded it as latent, and FR-016
  could not be met around it. The package had **no tests at all**. (2) shop-mobile's product detail
  tabs were **decorative** - `DetailTabs()` hard-coded index 0. (3) A comment in `edge-api/shop`
  asserting pick rows "do not exist until picking begins", now false. (4) `TestRailsCarryOnlyAvailable
  Products` passed **vacuously** once rails emptied.
- **⚠ FIVE DEFECTS OF MY OWN, each caught by a test or a read-back**: the storefront filter/projection
  confusion above; the shortfall computed after the deduction; `run { … }` in a ViewModel resolving to
  **Kotlin's stdlib `run`**, so `load()` never published state; the pick correction firing on un-flag;
  and a metric declared with label `outcome` but called with `stage` - which does **not** panic, it
  silently emits a series every alert querying `{stage=…}` misses.
- ⚠ **027's R13 RECURRING, caught before shipping**: the first contract draft used bare `number` and
  the generator emitted `val delta: Double`. The drift guard would never have caught it - the generated
  file matched its source exactly. Only reading the Kotlin back does. Now `WireInt` → `Long`.
- **Verified**: `pnpm -r typecheck` **19/19** · `pnpm -r test` **1,711**, zero failures ·
  `go test -short ./...` **16/16 packages** · shop-mobile **107** Android host tests + **iOS main AND
  test compile** · `sm-guard` · `mobile-assets:check` · `tokens:check` **unchanged** (this slice adds
  no token). **TEN negative proofs**, each done by breaking the thing.
- ✅ **SC-003 IS PROVEN.** Two concurrent payments for the last unit, against real PostgreSQL: the count
  never reads below zero, both movements are recorded - and **removing the `GREATEST(0, …)` floor makes
  the second payment violate the CHECK constraint**, so the floor is doing the work. The **57
  previously-skipped** edge container tests pass too (`CONTAINER_TESTS=1`). ⚠ The two Go packages still
  red are the **pre-existing** gates, error text matching this file verbatim.
- **⚠ Open (15)**: the commit; `make db-up ENV=dev`; `make edge-deploy SERVICE=inventory|shop`;
  `core-deploy` (**before** pushing to `dev`); the quickstart walks. ⚠ **Nobody has looked at any
  screen**: 039 shipped four live defects with a fully green suite. ⚠ **`make core-image-push` never
  logged in to ECR** (found 2026-08-29 when a 12-hour token expired and the push 403'd while
  `core-deploy` cheerfully redeployed a two-day-old image) - the target now authenticates first.
  Parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §054.

**053-order-lifecycle-completion - Order Lifecycle Completion.** 🚧 **70/88 tasks - CODE-COMPLETE +
MACHINE-VERIFIED across the new service, the console, both corrections and the email channel. NOT
DEPLOYED, NOT COMMITTED, NOT WALKED BY A PERSON.** Spec/artifacts:
[specs/053-order-lifecycle-completion/](specs/053-order-lifecycle-completion/).

Makes an order capable of **finishing**, and gives Effy somewhere to finish it from.
- ⚠ **THE DEFECT: a STANDARD order could never terminate.** Since 049, a same-day package goes hub →
  delivery run → proof; a standard one **stops at the hub** and nothing could record it going further.
  The only writer of `shop_fulfillment='delivered'` was the driver's delivery task, created **only** for
  `same_day`. So most orders sat at `collected` forever, `stage.go` mapped that to **"on the way"
  forever**, `order_delivered` never fired on the majority path, and the order never left the customer's
  active list.
- **Data**: one migration `20260826232728_order_lifecycle_completion.sql` - `public.carrier_handoff` +
  `public.package_arrival` (both `UNIQUE(shop_fulfillment_id)`), and `notification_request` gains
  **`channel`** (`push|email`) + a snapshotted `recipient_email`. ⚠ **`shop_fulfillment.status` is
  UNCHANGED** - no `handed_over` state. A package in a carrier's van and one on the hub floor are the
  same fact to a shopper, so the status would exist only to be mapped; the handoff row's **existence**
  is the precondition (research R3).
- ⚠ **A NEW COLD-PATH SERVICE, `apis/edge-api/orders`**, on a **measured** constraint (T001):
  `effy-edge-admin` packages to **434/500** CloudFormation resources and already carries
  `versionFunctions: false` (049 was forced into it). ~6 routes ≈ 30 resources would leave ~1 feature of
  runway in the domain where refunds/cancellation/returns are queued next. Attaches to the shared
  gateway + the **existing** back-office authorizer - no new pool.
- **Back-office → Orders** (`apps/back-office`, 2 screens): find an order, read packages/items/payment/
  destination and a four-way **history projection** (`fulfillment_event` + `driver_task_event` +
  `carrier_handoff` + `package_arrival`). ⚠ **Nobody at Effy could look up an order before this**, which
  is why 020's "contact support and we'll sort it out" reached people who could not see it. Read = any
  active staff **incl. csa**; record = **admin/manager** (FR-015 - with no carrier signal, "arrived" is
  an *assertion* about a package nobody saw, and it finishes a financial record + emails the customer).
- **⚠ FOUR PRE-EXISTING DEFECTS FOUND AND FIXED**: (1) the **account-closure blocker was wrong in BOTH
  directions** - `f.status <> 'collected'` meant a **delivered** order blocked closure while an order
  **genuinely in transit** did not; written before the lifecycle existed, promising to "become correct
  automatically", and 049 landed it with a *different* terminal state. (2) A **mixed order announced
  itself delivered while half was still out** - the driver enqueued `order_delivered` deduped on the
  DROP id, and a drop covers only the *same-day* packages. (3) **Every same-day arrival was
  unattributable**; the driver path now writes `package_arrival` too, or SC-010 was false on day one.
  (4) An unconfigured FCM **halted the whole drain**, which with email on the same outbox would let a
  push misconfiguration silently suppress the only message a web-only shopper gets.
- **Email**: 11th template `order-delivered` + a `channel` fan-out in the notifications worker. ⚠ It
  carries **no package count and no shop reference** (FR-021) - the catalogue gives it no var to say it
  with, and a test pins that. ⚠ Scope boundary: `order_ready`/`order_out_for_delivery` stay push-only,
  and `order_paid` **must not** gain one (052's receipt already exists).
- ⚠ **NO CUSTOMER-FACING TRACKING REFERENCE** (FR-022, settled): references are per-package and packages
  are per-shop, so listing them discloses how many shops served the order. Recorded for staff only.
- **Both customer surfaces gained NOTHING** - no screen, no route, no contract change. `ready_for_pickup`
  rank 2→1 in `orders/stage.go` fixes web + mobile in **one line**, which is the return on 052 deleting
  `summarizeFulfillment`. **Proven by reverting**: 3 tests fail.
- **⚠ THREE DEFECTS OF MY OWN, found by reading the code back - all green until then.** (1) Paging
  **re-showed rows**: the list ordered/filtered on `created_at` but minted the cursor from `placed_at`,
  always the later instant. ⚠ **And the first test written for it PASSED with the defect in place** -
  it called the repository directly and supplied its own cursor, never touching the service where the
  cursor is minted. (2) **Every console refusal collapsed to one generic sentence**: the screen used
  `e instanceof Error`, but the api-client throws a **plain object**, so FR-006's named refusal was
  discarded after the server got it right. (3) A `nextCursor` **no UI consumed**, capping the console
  at the newest 25 orders. Also found (NOT fixed, latent): `problem()` emits field errors as `errors`
  while `toDomainError` reads `fields`, so **`DomainError.fields` is always undefined** platform-wide.
- **Verified**: `pnpm -r typecheck` **18/18** · `pnpm -r test` **18/18** · edge-orders **33** (incl. **22
  container-backed**, Docker UP - concurrency, 5× idempotency, mixed-order rollup, paging, every refusal)
  · edge-customer **200** (closure container both directions) · edge-notifications **28** · email-kit **81**
  · back-office **96** · `make email-check` **11 templates** · `brand-check` · `tokens:check` **unchanged**
  · `terraform validate`. **Four things proven by breaking them** - the stage correction (3 tests), the
  console↔Go drift guard, the authz extraction (admin's 199 pass unmodified), and the paging cursor.
- **⚠ Open (18)**: the commit; `make db-up ENV=dev`; `make edge-deploy SERVICE=orders|driver|customer|
  notifications`; `core-deploy` (**before** pushing to `dev`); `make apply` (one new alarm); then the
  quickstart walks - ⚠ **§4, a standard order end-to-end to `delivered`, is the one thing that has never
  happened on this platform**. Also: gateway-401 negatives, the web/app wording comparison, and **looking
  at the console** (039 shipped four live defects with a fully green suite).
- **⚠ Two PRE-EXISTING red gates, verified at clean HEAD, NOT caused by this slice**: Go
  `platform/delivery` container tests (`z.sameday_eligible does not exist`) and `features/saveditems`
  (`public.delivery_pricing_rule does not exist` - 033 already records this). `make check-no-phantm`
  also fails on specs 042/045/050 prose. Register: [ORDER-FLOW-GAPS.md](ORDER-FLOW-GAPS.md); operator
  guide: [docs/order-console-guide.md](docs/order-console-guide.md); parity:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §053.

**052-order-confirmation-invoice - Order Confirmation & Emailed Receipt.** ✅ **CONCLUDED (PARTIAL BY
DESIGN) 2026-08-26 - 62/68 tasks. CODE-COMPLETE + MACHINE-VERIFIED on web, Android, iOS and email.
NOT DEPLOYED. ⚠ NO RECEIPT HAS EVER BEEN SENT.** Sign-off:
[specs/052-order-confirmation-invoice/SIGNOFF.md](specs/052-order-confirmation-invoice/SIGNOFF.md).

Turns the thank-you page into a **document-grade receipt** on both customer surfaces, and **emails it**
- closing the gap where a shopper who closed the tab had no record of their purchase at all.
- **Data**: one migration `20260826122449_order_receipt.sql` - three nullable `payment.method_*`
  columns + `public.receipt_dispatch` (simultaneously the outbox, the rate-limit ledger and the audit
  trail). ⚠ **Exactly-once is a PARTIAL UNIQUE INDEX**, not code: `receipt_dispatch_auto_uq` on
  `(order_id) WHERE reason='order_paid'`, leaving the `customer_request` arm unconstrained so a resend
  stays representable. That asymmetry is why `notification_request` (050) could NOT carry this - its
  `UNIQUE(dedupe_key)` is exactly what makes push exactly-once and exactly what would forbid a resend.
- **Paths**: receipt READ = hot (`core-api/orders`, already there); receipt SEND = cold (a new
  scheduled `receiptDrain` in `edge-api/notifications`); RESEND = cold (`edge-api/customer/receipts`).
  An SES call on the paid path would make a payment's success depend on a mail service being up.
- ⚠ **THE DELIVERY PROMISE IS DATE-GRANULAR.** `promised_from`/`promised_to` are `date` columns; the
  platform has no delivery time window and cannot derive one. The design canvas drew "Today, 5:00–8:00
  pm" - a promise the business has not made, on the one document a customer treats as a record.
  Corrected to a date across all three surfaces (research R4).
- ⚠ **The stage is SERVER-DERIVED** (`orders/stage.go`) and it is a **ROLLUP, NOT A MAX**: a two-shop
  order with one portion delivered and one still picking is `packing`. customer-web's own
  `summarizeFulfillment` was DELETED for being a second implementation of one rule - 029's banner
  target and 033's `available` flag, where both surfaces keep rendering something so divergence is
  silent. Proven by breaking it: a `max` makes exactly one test fail.
- ⚠ **The resend takes NO address.** The recipient is resolved from the authenticated subject; an
  `email` in the body would make it an open relay for a document carrying a person's name, delivery
  address and purchase history. Its rate limit is an **atomic count-inside-the-INSERT** (039's
  newsletter lesson), and "not yours" / "no such order" are **byte-identical** refusals or the route
  becomes an oracle for which order ids are real.
- **Colour**: a **bounded status palette** (a recorded Principle V exception - the amber same-day badge
  is a genuine third hue). Component-local on BOTH surfaces, deliberately duplicated rather than shared,
  because the shared package for colour IS the design system and that is exactly where it must not go.
  The hue is never text (a dot carries it, the label stays on the ramp). ⚠ `tokens:check` **unchanged**
  is the mechanical proof; also proven by deletion - removing one file breaks 3 imports and nothing else.
- ⚠ **NOT A TAX INVOICE, and that is two gaps not one** (research R13): the **ABN is unsupplied**
  (operator input; the constitution forbids inferring it) AND **per-item GST treatment is unmodelled** -
  basic food is GST-free in Australia, so a grocery basket is a **mixed supply** and "total price
  includes GST" is FALSE for most orders. `canIssueTaxInvoice()` stays false until BOTH land. The tax
  fields are **absent, not placeholder** (FR-031); the block's position is reserved and commented at all
  three render sites.
- **⚠ SIX PRE-EXISTING DEFECTS FOUND, five fixed**: (1) the **mobile receipt's lines did not add up** -
  `deliveryFeeAmount` was never mapped, so it showed Items − Discount = Total while delivery had been
  charged; 051's FR-043 recorded this exact defect and fixed it **on web only**. (2) `packages/brand`
  was **RED before this slice began** (048's console `robots.txt` unexempted), aborting `pnpm -r test`
  at **4 packages of 17**. (3) `MethodList.test.tsx` **had been asserting nothing** - 051's styling
  commit moved the class its selector matched. (4) 050's `NOTIF_*` env vars were **undeclared**.
  (5) ⚠ `apis/edge-api/notifications` had **no `.gitignore`** - the only edge service missing it - so
  **1.7 MB of build artifacts** were committed, including a `serverless-state.json` carrying resolved
  DB hostname, username and secret ARNs. Untracked; ⚠ **still in history**.
- **Verified**: `pnpm -r typecheck` **17/17** · `pnpm -r test` **17/17** · Go build/vet/gofmt clean ·
  customer-web **433** · email-kit **71** · edge-notifications **22** · edge-customer **170** ·
  customer-mobile **306** + iOS main/test compile + `assembleDebug` · `email-check` · `brand-check` ·
  `tokens:check` unchanged · `terraform validate` · guest bundle within budget.
- **⚠ Open (6, all operator)**: the commit, `make db-up ENV=dev`, `make apply ENV=dev` (one new alarm),
  `core-image-push`+`core-deploy`, `edge-deploy SERVICE=customer` and `SERVICE=notifications`, then the
  live SC walk. ⚠ **Deploy `core-api` BEFORE pushing to `dev`** - Amplify auto-deploys customer-web on
  push, and 047 recorded that the reverse order briefly broke dev checkout. ⚠ **Docker was down all
  session**, so every container-backed test - including the exactly-once and resend-concurrency proofs -
  **skipped**. ⚠ **Nobody has looked at any of this**: 039 shipped four live defects with a fully green
  suite, because layout, contrast and hierarchy are not properties a DOM assertion can see. Triage:
  [docs/receipt-triage.md](docs/receipt-triage.md). Parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §052.

**050-observability-push-foundation - Platform Observability & Push Notification Foundation.** ✅
**CONCLUDED (PARTIAL BY DESIGN) 2026-08-23 - 53/60 tasks. DEPLOYED TO DEV; Crashlytics + PostHog
CONFIRMED WORKING; push wired+deployed but delivery unconfirmed (carried to the order-flow slice).**
Sign-off: [specs/050-observability-push-foundation/SIGNOFF.md](specs/050-observability-push-foundation/SIGNOFF.md).
Turns on the three long-deferred client capabilities (constitution Principle VII): **Crashlytics**
(mobile crash), **PostHog** (analytics + web error tracking, finally initialised - closes the "PostHog
never initialised" carry-forward), and **FCM push** to customer/shop/driver.
- **Confirmed live**: Crashlytics (customer-mobile Android - fatal + non-fatal) and PostHog analytics
  (customer-mobile Android consent-gated + web consoles on-by-default). **Mobile compiles verified** for
  all 3 apps (customer full APK + host tests + iOS Kotlin; shop/driver shared Android).
- **⚠ Push delivery UNCONFIRMED** - the chain (order `paid` → `order_paid` outbox row → notifications
  worker → FCM → device) is built + deployed (migration, edge services, worker, core-api producers, FCM
  service-account secret) but a live push has not been observed; to be debugged with the order-flow
  slice (which produces the event). Triage: `notification_request.status` (no row=not paid · skipped=no
  token · failed=FCM · sent=delivered).
- **⛔ iOS push** deferred (Apple Developer account - APNs + the unwritten `SwiftPushBridge`;
  `docs/observability-apple-blockers.md`). iOS crash+analytics bridges ARE written; iOS Kotlin compiles;
  iOS builds need the SPM packages added in Xcode.
- **GCP note**: creating the FCM service-account key required lifting the managed org policy
  `iam.managed.disableServiceAccountKeyCreation` for `effy-dev-bbd5a` (can be re-enforced now).
- **Clarifications**: crash independent of analytics consent (Q1); OS-level push only (Q2); kill switch
  = analytics only (Q3); no internal opt-out UI (Q4). SC-003 relaxed to ≤90 s p95 (polled outbox; F1).
- Carry-forwards: push delivery debugging, iOS push + iOS builds, shop/driver device walks, T047
  notification-tap deep-link, the full SC/perf/kill-switch walks. Spec/artifacts:
  [specs/050-observability-push-foundation/](specs/050-observability-push-foundation/).

**049-driver-mobile-app - Driver Delivery App (the 6th & final client surface).** ✅ **CONCLUDED (PARTIAL
BY DESIGN) 2026-08-23 - 54/61 tasks (7 deferred). All 7 user stories built; DEPLOYED TO DEV; P1 loop WALKED
LIVE.** Sign-off: [specs/049-driver-mobile-app/SIGNOFF.md](specs/049-driver-mobile-app/SIGNOFF.md); parity
register: [docs/audiences/driver-capabilities.md](docs/audiences/driver-capabilities.md). The platform's **hub-and-spoke** driver operation:
a KMP app (`apps/driver-mobile`, Android+iOS) + a new cold-path service (`apis/edge-api/driver`) + a
scheduled auto-assignment worker + minimal back-office provisioning (`edge-api/admin/src/drivers`) + one
migration. Closes the **commerce→fulfilment→delivery loop** - retires the 020 dev-only `collected`/
`delivered` stubs.
- **Model** (settled, see "Driver logistics model" above): collection run (shops→hub) → **hub check-in**
  (same-day/standard split, standard→external carrier) → same-day delivery run (hub→customers) with proof.
- **Live & walked (P1)**: sign in (passwordless 6-digit, driver pool + new `driver_mobile` client) → on
  duty → **worker auto-assigns** a collection run → collect each shop → hub check-in → delivery run →
  deliver each drop with **proof (delivery-code + contactless)** → order reaches `delivered`.
- **US4 (partial)**: external **Navigate** hand-off works (device maps, customer address); **masked contact**
  is a capability-flagged 503 + disabled affordance (relay unbuilt, R6). ⛔ **In-app pinned map DEFERRED -
  blocked on geodata**: shops have NO address/coords and orders carry an un-geocoded jsonb address, so
  nothing can be plotted (research R13; add `shop.address` + geocode to unblock). **US5 history** built
  (both record types, timeline + proof, read-only).
- **Verified**: iOS + Android compile & host tests · edge-driver Vitest · full workspace typecheck ·
  mobile-guard · contract drift-guard · terraform validate. **Deployed to dev by the operator; P1 walked.**
- **⚠ Open**: photo/signature proof capture (camera - platform-specific), permission priming (T009),
  offline queue (T015), cutoff flag (T061), mobile ViewModel tests (T024/T032/T045), US6 notifications,
  polish (T053–T059). ⚠ **admin `versionFunctions:false`** was needed - the driver routes tipped the
  admin CloudFormation stack past the 500-resource limit. Spec/artifacts: [specs/049-driver-mobile-app/](specs/049-driver-mobile-app/).

**048-console-web-cicd - Internal Console Continuous Deployment (Shop-Web & Back-Office).** ✅
**CONCLUDED 2026-08-22 - 35/41 tasks. DEPLOYED TO DEV AND LIVE ON BOTH SURFACES.** Sign-off:
[specs/048-console-web-cicd/SIGNOFF.md](specs/048-console-web-cicd/SIGNOFF.md).

Applies 042's Amplify monorepo CI/CD to the two internal **Vite SPA** consoles that were local-only:
`apps/shop-web` (007, shop pool) is **LIVE at `shop.dev.effyshopping.com`** and `apps/back-office` (005,
admin pool) at **`back-office.dev.effyshopping.com`** - each auto-builds on a push/merge to `dev`,
serves over TLS, and prod is a second instantiation (`shop.effyshopping.com` /
`back-office.effyshopping.com`) by values, not rework (FR-020/FR-021). Amplify app ids: shop-web
`djjaj6nj4se6`, back-office `d3cu4od3kgw5sk`.
- **The 042 module was GENERALISED, not forked** (Principle II) - `infra/modules/amplify-web-app` gained
  `platform` (default `WEB_COMPUTE`; consoles pass **`WEB`**), `subdomain_prefix` (default `""`=apex;
  consoles pass `shop`/`back-office`), and `custom_rules` (default `[]`). Every default keeps the
  customer-web app byte-identical (SC-010). New env root `infra/envs/dev/amplify-consoles.tf`
  instantiates it twice.
- **⚠ Static `WEB` designs OUT 042's worst hazard.** A Vite SPA has no server runtime, so the module
  creates **no** SSR service role and sets no `iam_service_role_arn` - the "Unable to assume specified
  IAM Role at CreateApp" failure that dogged 042 is a `WEB_COMPUTE`-only concern and cannot arise here.
- **⚠ SPA rewrite is mandatory or deep links 404.** A client-router (TanStack Router) SPA on static
  hosting must serve `/index.html` with **status 200** (a rewrite, not a redirect) for any non-asset
  path, or a refresh/direct-visit of `/orders/123` hits a host 404. Carried by the module's
  `custom_rule` (FR-011).
- **⚠ Subdomains, not the apex - no email-record cutover.** The apex is the storefront's (042); the
  consoles take fresh `shop.`/`back-office.` subdomains of the in-account zone, so 042's highest-risk
  task (reconciling the apex A/AAAA email-sender records with no resolution gap) **does not recur**.
  Two-stage cutover (`amplify_consoles_domain_enabled`): stage A on the `…amplifyapp.com` hostname →
  stage B attaches the subdomains + Amplify-managed Route53 records + `us-east-1` certs.
- **⚠ One `amplify.yml`, THREE applications now.** 042's "exactly one application" invariant is
  superseded: Amplify monorepo mode selects, per app, the single `applications[]` entry whose `appRoot`
  equals that app's `AMPLIFY_MONOREPO_APP_ROOT`. Adding the two console entries does **not** change what
  customer-web builds - the isolation guarantee (FR-006/FR-009) is per-app-root, not per-file.
- **⚠ Gateway CORS had to learn the deployed origins.** The consoles call the shared edge gateway from
  the browser (`/shop/v1/*`, `/admin/v1/*`); the Terraform-owned `allow_origins` gained
  `https://shop.dev…` + `https://back-office.dev…` **config-derived** from the zone + subdomain vars -
  without them every authenticated console call fails at the OPTIONS pre-flight (FR-017).
- **Internal ⇒ not discoverable**: `noindex` meta + disallow-all `robots.txt` in each console's own
  source; **Cognito login is the real gate** (an Amplify HTTP basic-auth gate was deferred as
  values-only). Confirmed live: Cognito **EMAIL_OTP needs no callback/allowed-origin registration** for
  the new subdomains (SDK custom-auth, not Hosted UI). Build failures for both apps route to the
  existing alerts SNS via one EventBridge FAILED rule (FR-023).
- **The consoles carry NO secret** - every `VITE_*` value (correct pool per console: `shop_pool` vs
  `back_office_pool`, plus the gateway address) is build-time-inlined and public-safe. No new operator
  secret; the 042 GitHub token is reused.
- **Verified**: `terraform validate`/`fmt` · shop-web **139 tests + typecheck** · back-office **79 +
  typecheck** · banned-address + source secret sweeps clean. Committed to `dev` (`bd79e5f` + `7e49856`).
- **⚠ Open (optional live walks, 6/41 - none blocks the conclusion)**: deep-link refresh (SC-004),
  touch-one-console scope negative (SC-005), customer-web-unchanged (SC-010), `noindex`/`robots` fetch
  (SC-008), deployed-bundle secret sweep, and the deliberate-fail-alert proof (SC-006). Spec/artifacts:
  [specs/048-console-web-cicd/](specs/048-console-web-cicd/); parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §048.

**047-delivery-shipping-engine - Delivery Zones & Shipping-Fee Engine.** ✅ **CONCLUDED (PARTIAL BY
DESIGN) 2026-08-22 - 56/57 tasks. Code-complete + machine-verified across the hot path, both cold-path
services, the back-office console, customer-web AND customer-mobile; DEPLOYED TO DEV AND PROVEN LIVE on
web + mobile.** Sign-off: [specs/047-delivery-shipping-engine/SIGNOFF.md](specs/047-delivery-shipping-engine/SIGNOFF.md).

Reintroduces delivery after the four-slice build (021 zones + rate grid, 030 locality lookup, 031 area
decisions, 032 banded pricing + a shop-proposes/admin-approves same-day workflow) was **withdrawn whole**
on 2026-08-02 for having too many independent refusal terms. The rebuild is governed by **one rule
(FR-001): serviceability is one fact - is the postcode in a served zone - and a served zone can never
fail to produce a standard fee.** One decision, one legible refusal.
- **The fee engine has exactly one home** - a pure Go function in `apis/core-api/internal/platform/delivery`
  (`fee = clamp(roundUp(factor × (ring_price + weight_add), step), floor, cap)`): the delivery **method**
  (same-day factor a ≥ standard factor b), the destination zone's **distance ring**, and the package
  **weight in slabs** (stepped, never linear); snapped **up** (never down), a **floor** ("never lose money
  on a delivery") and a **cap**. The back-office console **validates** a plan but never recomputes a fee.
- **Zones → rings, priced by the active plan.** Serviceability is `postcode ∈ active delivery_zone`
  (`UNIQUE(postcode)` = one zone). Each zone sits in a distance **ring** (INNER/MIDDLE/OUTER/EXTENDED),
  auto-**suggested** by Haversine from a configurable hub and admin-overridable; the plan prices rings, so
  a farther area pays more without leaking which shop fulfils. **Multiple fee plans, exactly one active**
  (partial-unique); activation is **refused** unless every ring is priced + ≥1 weight slab (SC-016).
- **Same-day = a zone eligibility flag + per-(shop,zone) exceptions, back-office ONLY** (the 032
  propose/approve workflow is gone), gated by a cutoff **derived** from a configurable **collection
  schedule** (1..n runs + a prep buffer), judged in **Australia/Melbourne** wall-clock. Per-package: a
  two-shop basket can offer same-day on one package and standard on the other (SC-011).
- ⚠ **Legal (researched first)**: fees GST-inclusive; the exact snapped-up fee shown **before payment**
  and charged unchanged (no drip pricing, unlawful under ACL s18); rounding up is Effy's own fee and
  lawful. No distance / ring / shop identity ever enters a customer DTO (FR-018/033); money crosses as a
  2-dp decimal string, pinned by a Go↔Kotlin wire test (027 R13).
- **Data**: one forward-only migration `20260822001858_delivery_shipping_engine.sql` (+ re-adds
  `product.weight_grams` measured/assumed). Reference data = a committed G-NAF-derived `au-localities.csv`
  loaded by `make load-localities`. Realistic dev seed: `db/seeds/047_delivery_dev.sql`.
- **Surfaces**: hot path (`core-api` storefront + checkout); cold path (`edge-api/admin` delivery domain;
  `edge-api/shop` product weight + isolation guard); back-office Delivery console (Zones/Rings/Fee
  plans/Same-day/Settings); customer-web + customer-mobile checkout. Operator guide:
  [docs/delivery-console-guide.md](docs/delivery-console-guide.md).
- **Verified**: Go 14 pkgs/0 fails · edge-admin 191 · edge-shop 172 · back-office 79 · customer-web 366 ·
  customer-mobile Android 272 + iOS compile + `cm-guard` · no-PII sweep · bundle within 174 KB.
- **⚠ Open (operator)**: `make edge-deploy SERVICE=shop` (if not already), the full formal SC-001…SC-017
  table walk, and the commit (nothing committed). ⚠ Deploy **core-api before customer-web** (a reversed
  order briefly blocked dev checkout). Carry-forwards: the "same-day unavailable" note doesn't yet
  distinguish past-cutoff from not-eligible; the committed locality CSV is a 17-row sample (load full
  G-NAF to widen coverage); mobile telemetry deferred; PostHog still not initialised on customer-web (039).

**046-customer-feedback - Customer Feedback (listening channel).** ✅ **CONCLUDED (PARTIAL BY DESIGN)
2026-08-17 - 41/43 tasks. Code-complete + fully machine-verified across all six surfaces; NOT deployed,
NOT committed, NOT walked by a person.** Sign-off:
[specs/046-customer-feedback/SIGNOFF.md](specs/046-customer-feedback/SIGNOFF.md).

Makes the checkout header's existing "Give us feedback" link real, end to end. A shopper (guest or
signed-in) sends categorised feedback + optional rating + reply email; it is stored, acknowledged with
a thank-you email when an address is given, and back-office staff read/search/filter/triage/note and
**reply** - a reply is emailed to the submitter. **Cold path both sides** (the user's instruction and
the correct path - low-frequency, async-email work; hot path explicitly NOT used).
- **Two submit routes, one service** (research D2) - API Gateway authorizers are per-route, so authed
  `/customer/v1/feedback` (links the verified sub, trusted profile email) and public
  `/customer/v1/feedback/public` (guest, unverified email) are separate. The client picks by session.
- **⚠ Rate limiting is buildable HERE, unlike 035** - the HTTP API v2 event carries
  `requestContext.http.sourceIp`, so a per-source cooldown is a real SQL predicate (an atomic
  count-inside-the-INSERT, the newsletter check-then-write lesson). Stored as a HASHED `source_key`,
  never the raw IP (PII). 60 min / 5 per source, env-overridable.
- **Two email templates, OPPOSITE failure policies** - exactly the discriminator `@effy/email-kit`
  exists to carry: `feedback-received` **swallows** (the submission is already stored - a thrown
  failure would contradict a true fact, the `account-password-changed` pattern) and `feedback-reply`
  **throws** (a submission must never be marked replied while the shopper got nothing, the
  `newsletter-confirmation` pattern; the reply row + `status='replied'` are written ONLY after a
  successful send, in one transaction).
- **Console RBAC from `admin.staff`** (never the claim, mirrors deliverability): read/search/status/
  notes = any active staff **incl. csa** (triage is CSA work); **reply = admin/manager only** (an
  outward brand-facing email). No cross-schema FK - staff attribution is a `staff_sub` snapshot.
- **Data**: one migration `20260816221653_customer_feedback.sql` - `public.feedback_{submission,reply,
  note}`; `pg_trgm` + `citext`; immutable context vs mutable status/child rows (FR-040, enforced by
  repository discipline not a trigger - C1). **Storefront**: `/feedback` PPR (static shell + Suspense
  form island; 163.1 KB / 174; registered in the bundle gate); checkout link carries `?from=checkout`.
  **Mobile**: KMP Clean-Arch/MVVM `features/feedback` reached from Account; `platformTag()` expect/actual.
- **⚠ Corrected a PRE-EXISTING drift in passing**: `ScreenInventoryTest` asserted **30** customer
  routes while `ALL_CUSTOMER_ROUTES` already held 32 (a 045-era omission that would have failed the
  next mobile run regardless); now **33** with the Feedback route.
- **Verified**: `pnpm -r typecheck` 14/14 · `pnpm -r test` (edge-customer **160**/+23 skipped ·
  edge-admin **161**/+5 · customer-web **366** · back-office **79** · email-kit **61**) · `make
  email-check` (10 templates, inert-text + whitelist-vars proofs) · customer-mobile
  `:shared:testAndroidHostTest` **265** (+5 new) + iOS main & test compile · `cm-guard`/`cm-tokens-check`
  · `/feedback` bundle within gate. Config-contract tests pin env + route wiring (035/038 guard).
- **⚠ Open (operator)**: commit + `make db-up ENV=dev`; `make edge-deploy SERVICE=customer ENV=dev`
  **and** `SERVICE=admin ENV=dev` (the admin deploy adds a scoped `ses:SendEmail` grant + `MAIL_*`
  env); the live SC walk (US1–US3 across web/mobile/console, the rate-limit + reply-send-failure
  negatives, inert-text, the no-PII-in-logs sweep); an on-device mobile walk.
- **Carry-forwards**: `feedback_submitted` telemetry is wired on web (dynamic import) but a **no-op
  until PostHog inits on customer-web** (039); mobile telemetry deferred (D9). **Async hard-bounce** on
  a reply is out of scope (G1) - only send-time failure is caught; `feedback_reply.delivery_ok` is a
  hook for later reconciliation against the 037 deliverability path. The reply send-failure metric
  filter/alarm is deferred like 038's (the service already logs `feedback.reply_send_failed`).
  Spec/artifacts: [specs/046-customer-feedback/](specs/046-customer-feedback/); parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §046.

**042-customer-web-cicd - Customer Storefront Continuous Deployment (dev).** ✅ **DEPLOYED & LIVE at
`https://dev.effyshopping.com`** (HTTPS, valid cert; auto-builds from the `dev` branch;
Terraform-managed). Commit + formal SC walk pending. Gives `apps/customer-web` (Next 16 SSR, previously local-only)
a **managed Git-driven pipeline**: a push/merge to the `dev` branch of `github.com/effi-softwares/effy`
auto-builds **only** that one workspace (AWS Amplify Hosting **monorepo mode** - repo-root `amplify.yml`
declaring exactly one application; the mechanical guarantee no other surface deploys) and serves it at
**`https://dev.effyshopping.com`**. Prod reaches the reserved apex `effyshopping.com` by re-instantiating
the reusable `infra/modules/amplify-web-app` module with prod values - no pipeline rework (FR-018/FR-019).
- **The storefront takes over the zone apex.** 037's apex A/AAAA alias records (which pointed
  `dev.effyshopping.com` at the edge API gateway only so the email sender domain resolves) are **gated
  on `amplify_domain_enabled`** (`count → 0` at cutover), so Amplify claims the apex with **no window
  where the name stops resolving** (FR-011/SC-009); `api.`/`core-api.` are untouched.
- **Two-stage cutover** (`amplify_domain_enabled`, like `ses_sender_enabled`): stage A builds on the
  Amplify default hostname; stage B attaches apex + `www` and removes the old aliases in one apply.
- **Env values**: Cognito ids + URLs from Terraform refs; GitHub token + Stripe publishable key from
  operator SSM; **publishes `/effy/dev/web/site_url`** - closing 039's newsletter-confirm-link fallback.
  `platform = WEB_COMPUTE` (Next SSR); `.npmrc node-linker=hoisted` (Amplify pnpm/Turborepo req - ⚠
  changes install linking for the WHOLE monorepo, re-verify gate T003). Build runs the storefront's
  own gates (`typecheck→test→build→size`; ⚠ `build` before `size` - size reads build output) so a
  failure keeps the last good version live; Amplify build FAILED → the existing alerts SNS topic.
- **⚠⚠ THE SSR SERVICE ROLE MUST EXIST AT `CreateApp` TIME.** "Unable to assume specified IAM Role"
  is NOT about trust/permissions or Terraform-vs-console - Amplify only registers the role association
  at create time. An app created without a role and then given one by a later apply fails every build
  forever. **Recreate the app if the role must change; never bolt it on.** (Removing the `module` block
  and applying once **destroyed the live app** - don't.)
- **✅ The Terraform domain association WORKED**: Amplify auto-created + verified the in-account Route53
  records (apex + `www`) and issued the ACM cert (`us-east-1`); no console step. `dev.effyshopping.com`
  is live over HTTPS; the apex→gateway records were removed in the same apply with no resolution gap.
- **⚠ Open (operator)**: **the commit** (infra changes; `amplify.yml`+`.npmrc` already on `dev`) and the
  formal SC walk (SC-004 no-console-exposure, SC-005 failed-gate, SC-007 no-secret-in-bundle sweep;
  the rest shown by the live deploy). T003 (hoisted-linker re-verify) still advisable. Carry-forwards:
  e2e in a separate CI, `REVALIDATE_SECRET`/`/api/revalidate` (a DIFFERENT unbuilt "home composer"
  feature - not this slice), PostHog init (039), per-PR previews. Spec/artifacts:
  [specs/042-customer-web-cicd/](specs/042-customer-web-cicd/); sign-off:
  [specs/042-customer-web-cicd/SIGNOFF.md](specs/042-customer-web-cicd/SIGNOFF.md).

**041-monochrome-console-redesign - Monochrome Consoles & Shop Mobile: Unified Dashboard Identity.**
🚧 **Foundation + both consoles + shop-mobile theme BUILT and machine-verified; operator device walk +
commit pending.** Adopts an operator-supplied appearance identity as the shared design-token SSOT,
puts **shop-web** and **back-office** on the shadcn **dashboard** structure (a shared `DashboardOverview`:
section cards + a `recharts` chart + the existing proving screen, inside the shared `ConsoleShell`), and
re-skins **shop-mobile** by regenerating its Compose theme (colour only, no structure/flow change).
- **Constitution → v1.13.0**: UI stays monochrome (the neutral ramp carries every UI accent, still
  inverting by appearance); ONE bounded exception - a **data-visualisation palette** (`--chart-1..5`)
  **for charts only**, never a UI accent, never surfaced to mobile.
- **⚠ Pasted values were adopted in VALUE, not verbatim.** The oklch was hex-converted (the token
  guards + Compose generator are hex-only); the constitutional semantic error stays `#e01010` (not the
  theme's `#e7000b`); the AA invariant was NOT relaxed - the adopted `muted-foreground` (4.35:1) and
  `ring` (2.58:1) **fail AA** and were tuned (`#6b6b6b`, `#808080`); and the dark theme's **blue
  `sidebar-primary` was neutralized** to the monochrome accent.
- **⚠ Two non-monochrome hues were live and are now gone**: `amber` used as a "warning" colour across
  shop-web fulfillment/catalog (→ monochrome emphasis by weight), and a green-tinted `#5c6b64` in
  back-office's bootstrap fallback.
- **⚠ Aligned to shadcn preset `bIkeymG`** (operator-supplied, `apply --preset`): it is **fully
  monochrome** - the charts are **greyscale** (`#d4d4d4…#262626`), not the colored palette first
  shipped - and uses the preset's tighter **radii (sm 6 / md 8 / lg 10 / xl 14 px**, down from 8/16;
  parity preserved, mobile regenerated). The preset's AA-failing `muted-foreground`/`ring`, its
  `#e7000b` red, and its blue dark `sidebar-primary` were **not** followed - hard invariants (AA,
  the constitution's `#e01010`, the neutral sidebar) win. Confirmed by running the CLI in a throwaway
  project. The v1.13.0 chart-palette exception is now **unused** (charts are neutral), so it could be
  tightened later.
- **⚠ Email is a token-derived surface too** - the sweep caught that `packages/email-kit/dist/*` are
  generated from `tokens.css`; regenerated (10 files) and re-verified (`email-check` clean, contrast
  holds under the new tokens). Compose themes for all three mobile apps regenerated + drift-checked.
- **Verified**: `pnpm -r typecheck` 14/14 · design-system AA gate green (36 vars × 2) · `tokens:check`
  (8 compose files) · `check-no-emerald`/`check-no-jade` · web-kit 48 · shop-web 139 · back-office 77 ·
  customer-web 351 · email-kit 52 + `email-check` · `sm-tokens-check`/`sm-guard` · both consoles build ·
  customer-web bundle **172.8 KB / 174** (SC-006 unchanged).
- **⚠ Open (operator)**: the shop-mobile full Gradle/Android/iOS compile + on-device walk
  (Light/Dark/Follow-System), and the commit. Overview chart data is **illustrative sample data**
  (labelled) - live metrics are a later slice; recharts adds ~400 KB to the login-gated consoles
  (code-split candidate). Spec/artifacts: [specs/041-monochrome-console-redesign/](specs/041-monochrome-console-redesign/);
  parity register: [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §041.

**039-customer-home-redesign - Customer Web Home: Merchandised Landing Redesign.** 🚧 **84/94 tasks -
every section BUILT and machine-verified. Not deployed, not committed, NOT WALKED BY A PERSON.**
Sign-off record: [specs/039-customer-home-redesign/SIGNOFF.md](specs/039-customer-home-redesign/SIGNOFF.md).

Turns the storefront home into a **longer merchandised landing** adapting an operator-supplied grocery
reference: image-led hero, category shortcuts, interleaved rails, promotional offer panels, an
app-awareness band and a newsletter. A **presentation slice over data the platform already serves** -
zero `core-api` changes, zero storefront DTO changes (FR-003) - plus one new capability, the newsletter.
- **Six sections cost +1.0 KB.** `/` went **171.7 → 172.7 KB** against a 174 KB gate. Every section is a
  server component; the only client boundary is the newsletter form. ⚠ The plan claimed 170.5 KB /
  3.5 KB headroom; it was **171.7 / 2.3** - a third less room than the constraint was written against.
- **⚠⚠ EVERY EMAIL'S PLAIN-TEXT PART WAS HTML-ESCAPED**, in the shared `email-kit` render path.
  Handlebars turns `=` into `&#x3D;`, so a tokenised URL became `…?token&#x3D;ABC`. Harmless in HTML
  (clients decode entities in attributes); **in text/plain nothing decodes it**. Double opt-in would
  have failed for every plain-text reader **with no error anywhere** - send succeeds, mail arrives, link
  is visible, confirmation never happens. Invisible until a template first needed a query parameter.
- **⚠ The offers block was wired to a placement that does not exist.** Spec, contract and tasks all said
  `placement === "offers"`; `BannerPlacement` is `"carousel" | "inline"`. It would have matched nothing
  and rendered as **absent** - a *valid* state under FR-018, so it would not have looked like a bug.
- **⚠ THE PLATFORM'S FIRST COLOURED CHROME**, on operator direction: three value panels in `#F95F09` /
  `#374128` / `#6BB252`. A recorded Principle V exception (**FR-005a**), bounded exactly as 024 bounded
  the mobile splash grounds - component-local, **never design tokens**, not named for a role.
  **`tokens:check` passes unchanged**, which is the mechanical proof it did not enter the design system;
  deleting one constant is the entire revert. ⚠ The reference's own panels **fail WCAG AA** with white
  text (orange **3.15:1**, green **2.59:1**), so the fills are exact and the *foreground* is adapted per
  panel - ratios computed in the test, not asserted in a comment.
- **⚠ FOUR DEFECTS FOUND ONLY BY LOOKING.** An orphaned divider; a **backwards phone layout**
  (`order-first` is unprefixed, so it applied at every breakpoint while `lg:` made desktop look right);
  the **CTA hierarchy vanishing in dark mode** (the monochrome accent inverts, the photograph does not);
  a scrim bleaching the artwork. All four were live with a fully green suite. **These tests were not
  wrong - layout, contrast and hierarchy are not properties a DOM assertion can see.**
- **⚠ TWO REQUIREMENTS HAD IMPLEMENTATION AND NO COVERAGE.** FR-035's abuse resistance had **no test at
  all**. FR-033's input preservation was **broken**: React resets an uncontrolled form once its action
  completes, so the field cleared on every outcome - including the failure whose whole point is that the
  address survives, while the message read "your address is still here".
- **⚠ The hero asset resolution was a defect documented as behaviour.** A module-scope `const` meant a
  long-running dev server cached `null` forever; the operator dropped the artwork in and kept seeing the
  placeholder. `public/hero/README.md` had *written that down as expected*. A supported empty state
  indistinguishable from a bug is worse than no fallback.
- **FR-002 is now mechanical.** The header/nav/product-card/footer lock was a comment; `make
  storefront-locks` is a sha256 baseline that fails and names what drifted (proven by breaking it).
- **Data**: one forward-only migration `20260807115924_newsletter_subscriber.sql` - `public.
  newsletter_subscriber`, **no FK to `customer`** (research R8: conflating them would make subscribe an
  account-existence oracle). **Email**: a seventh live template, `newsletter-confirmation`.
  **Backend**: `apis/edge-api/customer/src/newsletter/` - two **public** routes, cold path.
  ⚠ FR-035's gateway throttle was **unbuildable where the plan put it** (stage `route_settings` is
  Terraform-owned) and was narrowed to a per-address SQL cooldown, with the residual per-source gap
  recorded rather than hidden.
- **Verified**: `pnpm -r typecheck` **14/14** · `pnpm -r test` **14/14** · customer-web **351** ·
  edge-customer **134** · email-kit **52** · `make email-check` **8 templates** · **44 e2e** on a
  production build · `storefront-locks` · `brand-check` · `check-tokens`/`tokens:check` unchanged ·
  bundle gate **10 routes**.
- **⚠ Open (10)**: the newsletter's three operator steps - commit the migration + `make db-up`,
  `make edge-deploy SERVICE=customer`, and the live walk (**gated on 038 being deployed**; also needs
  `/effy/dev/web/site_url`, or the confirm link points at localhost) - plus **five deferred UI reviews**
  and the commit. ⚠ **Six findings that are NOT 039's** are recorded in its quickstart so they are not
  mistaken for it: three storefront e2e specs stale since **025**, two `a11y` tests referencing a
  removed delivery control (**verified against a clean HEAD build**), `SaveControl` at **36×36 on web**
  (033 raised the mobile one and never the web one), 8×8 carousel dots, the hero **not preloaded** while
  three below-the-fold banners are, and **PostHog never initialised on customer-web** - which is why
  039 declared five telemetry events and ships **one**. Spec/artifacts:
  [specs/039-customer-home-redesign/](specs/039-customer-home-redesign/); parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §039.

**038-email-template-system - Platform Email Template System.** 🚧 **97/134 tasks - every authoring
and wiring phase BUILT and machine-verified; only operator deploy/walks + telemetry-doc remain. Not
deployed, not committed.**

Moves the platform's email from **plain-text strings assembled inside two Lambdas** to one designed,
guarded system - a new shared package **`@effy/email-kit`** (65 files). Every message the platform can
send is defined in **one typed catalogue**, authored in **MJML**, compiled at build time to
**committed, drift-guarded artifacts**, and rendered with **Handlebars** at send. The premise needed
correcting first: ⚠ **the platform had never sent an HTML email** (both existing mailers built a
`string[]` and set only a text body), and ⚠ **four of the six live message types are sent by Cognito
itself**, not by platform code.
- **The design derives from the monochrome tokens, generated not transcribed** - a change to
  `tokens.css` reaches email with no hand edit (SC-020). ⚠ **A hueless ramp is the design's biggest
  asset in the inbox**: for a zero-saturation colour, lightness-inversion and channel-inversion
  produce the same value, so the ramp is **mathematically immune** to the hue distortion that mangles
  branded email in forced dark mode - it flips end-for-end and stays legible. The exposure is the two
  semantic colours (never the sole carrier of meaning) and **partial** inversion (every text colour
  declares its own background).
- **Cost was not a decision input** - every architecture costs ~$20/mo at 200k emails. The constraint
  that chose the shape is the **5-second Cognito trigger wall**: three of four audiences have no
  password, so a slow render is a sign-in outage. That ruled out runtime MJML (100 MB+ deps), React
  Email (a documented ~80 MB/function bundle regression), and any queue hop on the sign-in path.
  ⚠ Proven: the auth Lambda bundle carries **neither the MJML compiler nor** (for the render-only
  interceptor) **the SES client**.
- **All six live messages are on the system.** `edge-auth`'s sign-in code and `edge-customer`'s
  password-changed notice **delegate** to it (both hand-rolled mailers deleted - zero email content
  left in a request handler); Cognito's four (sign-up, reset, verify, MFA) are branded by a **new
  `CustomMessage` interceptor** on all four pools that ⚠ **NEVER throws** - any failure returns the
  event unmodified so Cognito falls back to its default, because a throw breaks sign-up/recovery.
  ⚠ The platform **never sees the Cognito codes**: the templates emit Cognito's `{####}` placeholder,
  which it substitutes after the trigger returns (a security property, not a limitation).
- **A seventh template - `order-confirmation` - is the commerce proof** (template only, no call site,
  FR-062): a line-item table that survives the Word engine, a totals block, money formatting, proven
  **under render with a 25-item basket at ~33 KB** against Gmail's 102 KB clip.
- ⚠ **Two size budgets, not one**: Gmail's ~102 KB, and ⚠ **~20,000 characters for the four
  Cognito-sent templates** - five times tighter, and confirming the exact figure against a live pool
  is the top open non-operator item (**T125**). The first compiled template came out at 24,336 chars
  (over) before restructuring; MJML's **~2.5 KB per `mj-section`** is what spends the budget.
- **Guards, all fail-and-name-the-template** (`make email-check`): drift, size (both budgets), missing
  text part, banned techniques, nested `@`-rules, contrast **in three passes** (light · dark · forced-
  invert), the mid-tone-band ban, placeholder integrity, `{####}` placement, category/unsubscribe.
  The typed catalogue makes an **unsubscribable sign-in code** and a **wrong-vars call site** fail to
  **compile**. A config-contract test in each edge service reads the **real `serverless.yml`** (the
  fifth guard of 035's defect), self-checked against email-kit's exported `MAIL_ENV_KEYS`.
- **⚠ Defects found by building, all fixed**: internal commentary (incl. phishing reasoning) was
  shipping **inside customer email** (MJML `keepComments` defaults true); **every message carried a
  request to `fonts.googleapis.com`** (MJML auto-injects Google Fonts for the "Roboto" fallback) - a
  privacy leak on the platform's most sensitive mail; **the dark restatement did nothing** because
  MJML puts `css-class` on the `<td>` while the colour is on an inner element; and **the receipt
  button was invisible in dark mode** (same nested-element class of bug on the fill).
- **Data**: one forward-only migration adds nullable `public.email_delivery_event.template_id`; 037's
  consumer reads the SES `effy-template` tag into it. ⚠ NULL means "sent by Cognito, or pre-038" -
  data, not a gap. **Infra**: the `CustomMessage` trigger in the cognito module (one
  `aws_lambda_permission` per pool, two-stage ARN), three new SSM keys
  (`ses/reply_to_internal`, `mail/nonprod_allowlist`, `mail/postal_address`, the last two
  operator-supplied with a placeholder-refusing validation), and a **`custom_message_fallback`
  alarm** (the one blind spot the interceptor introduces - a branded message silently falling back).
- **Verified**: `pnpm -r typecheck` **14/14** · `pnpm -r test` (**7 email templates**, ~55 email-kit
  tests, 20 interceptor tests, all edge + web suites) · `make email-check` · `terraform validate`/`fmt`
  · retired-hue guards · the bundle proofs. **Not walked by a person** anywhere.
- ⚠ **Open**: the two-stage trigger-ARN deploy + live walks (all four audiences, the fail-safe proven
  by causing it), the **client-matrix walk** (nothing open-source renders the Word engine - the one
  thing no test substitutes for), **T125** (measure Cognito's real limit), and the order-confirmation
  wiring (a later slice). Telemetry metric-filters (T126) deferred with rationale - the sign-in send
  is already metered by `otp_send_failed`. Spec/artifacts:
  [specs/038-email-template-system/](specs/038-email-template-system/); parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §038.

**035-six-digit-otp - Platform-Wide Six-Digit One-Time Codes.** ✅ **CONCLUDED (PARTIAL BY DESIGN)
2026-08-04 - 93/128 tasks. DEPLOYED TO DEV AND PROVEN LIVE on one surface.** Sign-off record:
[specs/035-six-digit-otp/SIGNOFF.md](specs/035-six-digit-otp/SIGNOFF.md).

**The platform now issues its own sign-in code**, and a real person has signed in with one
(customer-mobile, iOS simulator, live dev pools). Passwordless sign-in delivered **8** digits while
sign-up confirmation, password reset and both step-up flows delivered **6**.
- **⚠ IT WAS NOT COSMETIC.** `shop-mobile` filtered and truncated code input to six characters, so a
  real 8-digit code was cut to its first six and submitted - **passwordless sign-in there could not
  succeed**, and nothing on screen said why. Two of the platform's own UIs already told users the
  code was six digits. ⚠ D23 (011) recorded "do NOT hardcode a length"; the rule held on the three
  web surfaces and was **broken on both mobile ones**.
- **⚠ THE LENGTH IS NOT CONFIGURABLE - anywhere.** Not on the pool, the app client,
  `SignInPolicyType`, `EmailMfaConfigType`, the message templates, or the Terraform provider schema;
  the Amplify team closed the request as a Cognito-side limitation. A **Custom Email Sender** trigger
  cannot help either - it receives the code Cognito already generated and has **no response field to
  return a different one**, so emailing our own would lock out every user. The only route is a
  **custom challenge**, which is what **supersedes D23** (recorded in place in 011's research).
- **⚠ THE DESIGN STORES ALMOST NOTHING.** The code lives in the shopper's inbox and as a **keyed hash
  in `challengeMetadata`** - the only channel that survives between `CreateAuthChallenge`
  invocations, since `privateChallengeParameters` starts empty on every retry. Attempt counting is
  free from `session[]`. **No Goose migration.** The only persisted state is one hourly counter over a
  *hashed* address - the platform's **first DynamoDB table**, a recorded exception to the locked
  PostgreSQL standard (⚠ the decisive reason is not latency: edge Lambdas reach RDS today *only*
  because the dev DB is publicly accessible, which `edge-network.tf` calls invalid for prod).
- **⚠ FR-013 IS NOT BUILDABLE IN A LAMBDA.** The trigger event's `callerContext` has exactly two
  fields and **neither is an IP**. Per-source limiting is an **AWS WAF** rate rule on each pool
  (~$6/mo). ⚠ WAF **cannot** see email addresses, so FR-012 (per-address, DynamoDB) and FR-013 are
  **two mechanisms, not one**.
- **Data**: none. **Infra**: `apis/edge-api/auth` (4 triggers, all four pools, **104 tests**),
  DynamoDB counter, WAF, 4 alarms, operator-seeded HMAC secret. Internal pools **drop
  `ALLOW_USER_AUTH`** entirely; ⚠ **customer keeps it** because passwordless `SignUp` requires it, so
  the managed 8-digit flow stays reachable there by raw API - a **consistency gap, not a privilege
  escalation** (T003b would close it).
- **⚠ FOUR DEFECTS OF MY OWN, three found by my own tests and one on the first deploy**: (1) a
  **brute-force BYPASS** - success was checked before the attempt cap, so `[wrong,wrong,wrong,correct]`
  issued tokens; (2) `normalizeOtp` **truncated**, which FR-004 forbids - and **no test covered it**,
  because the one test touching normalisation used a string with exactly six digits and passed
  identically before and after the bug; (3) `NotAuthorizedException` now means two things, and the
  code route showed **password wording to passwordless shoppers**; (4) ⚠ **the audience map read four
  env vars `serverless.yml` never declared** - every pool resolved "unknown", no email was ever sent,
  and **100 passing tests missed it because they set those vars themselves**. That is 027 R13 / 029 /
  033's failure mode a fourth time; a **config-contract test** now reads the real `serverless.yml`.
- **⚠ ONE TASK IN MY OWN PLAN WAS WRONG AND WAS REVERSED**: T071 would have removed `autoSignIn` from
  sign-up, costing customers a **second** code - the `ConfirmSignUp` code is already six digits and
  untouched (FR-003).
- **Governance**: constitution **1.11.1** (PATCH - "EMAIL_OTP" names the **credential**, not the
  vendor enum); both audience registers updated; `verify-pool-credentials.sh` **extended** (⚠ it would
  have reported ✓ PASS while four pools gained a new first-factor flow).
- **Verified**: 13/13 typecheck · **997 JS/TS tests** · 86 shop-mobile + 238 customer-mobile ·
  Android **and** iOS compile incl. `compileTestKotlinIosSimulatorArm64` (which 033 found had never
  run) · `terraform validate`/`fmt` · `depcruise` · both mobile guards · `tokens:check` unchanged ·
  bundle **byte-identical** on all nine guest routes. **Six negative proofs.**
- **⚠ ~~BLOCKING FOR PRODUCTION - DELIVERABILITY~~ - CORRECTED 2026-08-05 by 037.** This entry said
  **"SES is in SANDBOX"** and named it the platform's headline production blocker. **It was already
  false when 037 began**, and nobody had re-tested: unrestricted sending was **GRANTED** (review case
  `178578384200127`, 50,000/day at 14/sec) and `dev.effyshopping.com` was verified with DKIM and a
  working custom MAIL FROM. A stale blocker left standing is worse than no note at all - it hides the
  real ones. Of the three items it listed: (a) production access - **already granted**; (b) a website
  on the apex - **no longer a prerequisite** (the request was approved without one), though the apex
  is still bare; (c) ⚠ **bounce visibility - REAL, and now built by 037**: a configuration set with an
  SNS event destination, an idempotent consumer, `public.email_delivery_{status,event}`, a back-office
  view and an audited two-part repair. The note called it "a product defect deserving its own slice";
  it got one.
- **⚠ Open**: 4 of 5 surfaces unwalked - ⚠ **shop-mobile most of all**, since its broken sign-in
  (SC-001) is the defect that justified the slice and is still unconfirmed on a device. The 10-check
  table (attempt cap, expiry, supersession, rate limit, 8-digit paste refusal, log-leak sweep) is
  **unobserved everywhere**; SC-007 timing parity is structural, not measured; `email_verified`
  (FR-020) uninspected; **T001 was never run**; and ⚠ **Android has never been looked at across 028,
  029, 033 - and now 035.** Spec/artifacts: [specs/035-six-digit-otp/](specs/035-six-digit-otp/).

**033-customer-saved-items - Customer Saved Items: a watchlist.** 🚧 **183/214 tasks - every feature phase BUILT and machine-verified except telemetry;
operator walks + commit pending.**

Replaces the half-built favourites capability **entirely** - its behaviour, its stored data, and every
trace of it on all three customer surfaces. It was not unbuilt; it was **built wrong**, in two ways
that made a shopper trust it and then be misled.
- **⚠ THE HEART LIED.** Nothing on the platform could answer "is this product already saved?", so every
  surface assumed *not saved* on every render - `FavoriteButton` opened `useState(false)` and its own
  comment admitted it. A shopper who saved something yesterday saw an empty heart today, tapped it (a
  no-op `PUT`), tapped again - and **silently un-saved the thing they were trying to save**. Fixed by
  **one bulk membership read per screen** (`GET /v1/saved/ids`), never an `isSaved` boolean on catalogue
  reads, which would make every product response shopper-specific and destroy the static shell.
- **⚠ AND `available` WAS CATALOGUE STATUS, NOT PURCHASABILITY.** With hidden fulfilment and zone-scoped
  delivery a product can be `status='active'` and still unreachable at the shopper's address, so the
  list invited people into a checkout that refused them. Replaced by a **five-way verdict** in ONE SQL
  statement. The DTO deliberately **omits `available`** - carrying both would leave two fields
  disagreeing about one question.
- **⚠ IT IS A WATCHLIST, NOT A WISHLIST**, and that was researched rather than assumed. Tesco and
  Sainsbury's auto-populate "favourites" from purchase history (nobody taps a heart); the AU tap-a-heart
  list (Woolworths, Coles) is a **price-and-availability watchlist**. **Buy It Again is named as a
  RESERVED SIBLING** so a later slice need not rename this one. Uber Eats' "Lists" are shareable
  merchant curation and **do not transfer** to single-brand hidden fulfilment.
- **Data**: one migration `20260802052141_customer_saved_items.sql` - creates `customer_saved_item`,
  **DROPS `customer_favorite`**. ⚠ Old saved items are **not carried forward** (FR-005): they hold no
  save-time price, and migrating them would fabricate a baseline never observed. ⚠ `cart_saved_item`
  (027's set-aside) is a **different table**, untouched, suite green.
- **⚠ GUEST SAVING IS THE FEATURE'S CENTRAL BET.** The sign-in wall is the single biggest documented
  reason saved-item features go unused, and the predecessor put one on the very first tap. A guest now
  saves freely, the list **survives a restart** on both surfaces, and it joins the account by an
  idempotent union on sign-in - **including the federated (Google) return**, omitting which is how a
  Google sign-in silently drops the guest list.
- **⚠ FOUR OF MY OWN DEFECTS, CAUGHT BEFORE SHIPPING**: (1) `SavedItemDTO` extended
  `StorefrontProductCardDTO`, which requires `available` - the very field being replaced - and **my
  key-set test passed because I wrote the expectation from my own struct instead of the contract**,
  which is 029's exact failure mode. (2) The merge defaulted a missing price to `"0"`, which would have
  reported **every merged item as a massive price drop**; now nullable, falling back to the product's
  current price. (3) FR-039 was unmet on mobile - the postcode was read lazily, so changing location
  left every verdict stale. (4) A sort control with no UI to change it.
- **⚠ RESEARCH R12 WAS WRONG**, and is corrected: FR-008 was recorded as "blocked at the contract"
  because the order line carried no `productId`. **It has since 019** - only the mobile *domain model*
  dropped it, the same mapper-discards-what-the-backend-sends shape that hid `brand`/`badges`.
- **⚠ TWO SPEC AMENDMENTS, both on measured evidence rather than convenience.** **FR-007**: the control
  is **omitted from the web search-results grid only** - `/search` had 0.1 KB against a 174 KB gate and
  the control costs 0.7; four reclaim attempts recovered 0.2 (one made it *worse*). **The budget was not
  raised.** **FR-053**: a barred shopper is refused the list too - the platform's barred gate is uniform
  and a carve-out would be a second, weaker authorization path.
- **⚠ AMENDED 2026-08-02 (Phase 11, operator direction): THE MOBILE LIST IS NOW A CART-SHAPED LIST.**
  It was a two-column product grid; it is now a **vertical list of detail rows built from `CartRow`'s
  own composition**, with **pull-to-refresh in every state** (new **FR-068**). The grid's R18
  justification held for a *catalogue* surface, where a photograph answers "which of these do I want?";
  this screen answers **"what changed, and can I buy it yet?"**, and every part of that answer is TEXT -
  price now, price at save time, one sentence per verdict - which a half-width tile column wraps into
  ragged lines. It also ends an **unjustified parity split**: `customer-web`'s list always was a list.
  **⚠ Wiring the row closed two gaps that had been TICKED AND NOT BUILT**: T132/T133 claimed
  add-to-cart on both surfaces while `AddAllSavedToCart` had **no mobile call site**, and the undo
  affordance (FR-017/FR-018) was published by `SavedViewModel` and **rendered by nothing**, so a
  mis-tap on the list was unrecoverable. **⚠ And it surfaced a third**: removing the grid left
  `TileSaveControl` with **no call site at all**, which exposed that the mobile home/browse/search
  tiles had **never** been wired to it - **FR-007's tile placement was unbuilt on mobile** and the
  parity register's ✅ was optimistic. Also fixed: the loading state wrapped an **empty `Column`**,
  which has nothing to scroll, so the refresh gesture it was wrapped in **could not fire**.
- **⚠ FR-007 CLOSED THE SAME DAY (Phase 11b): the heart is now on every mobile tile.** Home's rails and
  `SearchScreen` - which **is** search, browse, category and "see all" in one screen - go through one
  `rememberSavedTiles`, where the three rules that make a tile heart honest live: **one membership read
  per screen** (FR-020, never one per tile), **one mirror every control reads** (FR-013, so two tiles
  for one product cannot disagree), and **a refusal that is actually said** - the guest cap refuses
  deliberately, and a refusal a shopper cannot see is indistinguishable from a bug. **⚠ The read is
  signed-in only**: a guest's would `401`, and `LoadSavedMembership` **`adopt()`s** its answer, so an
  empty one would **wipe the device list**. **⚠ And the control's touch target was 32 dp, not 48** -
  `toggleable` on a 24 dp icon with 4 dp padding, directly under a comment claiming it cleared the
  constitution's minimum. Harmless on one detail screen; **load-bearing in the corner of a tile**,
  where a miss navigates away from the thing being saved. Now a 48 dp box around a 32 dp scrim.
  ⚠ Still unwired: product detail's **"More like this"** rail, which draws a bespoke tile instead of
  `EffyProductCard` - the fix is the shared tile, not a second heart (T197).
- **⚠ AND THE BULK ADD HAD NEVER ADDED ANYTHING (Phase 11c).** An operator screenshot showed
  "**0 items added to your cart**" with all three products refused as "couldn't be added right now".
  Cause: `AddAllToCart` derived its per-item change id as **`changeID + ":" + productID`**, and
  `public.cart_change_log.change_id` is a **uuid** column - so **every** insert failed with `invalid
  input syntax for type uuid`, the cart errored on every item, and `cartReason`'s default reported each
  as `unavailable`. **The shopper was told their products were the problem when the request never
  reached the cart.** Now a **UUIDv5** over (fixed namespace, `changeID:productID`) - still one id per
  (batch, product), still deterministic, so a retry is still recognised as a retry.
  **⚠ The test was watching it happen**: `TestAddAllToCart_GivesEachItemItsOwnChangeID` asserted only
  that the ids DIFFER, which `"chg:a"`/`"chg:b"` do, because `fakeCart` takes a `string` and accepts
  anything - **the fixture agreed with the code instead of with the database**, 027 R13's lesson
  recurring. It now parses each id as a uuid (proved by reverting the fix) and pins retry determinism.
  **Layout, same screenshot**: "Add everything available to cart" moved from the list's first item to a
  **fixed bottom bar** (it scrolled away and sat furthest from the thumb); the bulk result became a
  **toast** with counts plus a per-row `skipNote` where the reason can be acted on - FR-052 still met,
  nothing omitted; "0 items added" now reads "Nothing could be added to your cart"; and the
  `SnackbarHost` became a bottom **overlay** instead of a column child that pushed content down.
- **⚠ DOES ADDING TO THE CART REMOVE THE SAVED ITEM? NO - and that is now written down (FR-050/FR-050a,
  Phase 11d).** Two genres of list behave oppositely and this platform has one of each: a **staging**
  list (the cart's own set-aside, 027) is *consumed* when its item moves to the cart; a **watchlist** is
  not. eBay's Watchlist, Amazon's Wish List and the Woolworths/Coles favourites are the second kind, and
  Principle V names **eBay** as this capability's reference. Groceries are re-bought weekly - Tesco and
  Sainsbury's derive favourites from purchase history precisely so the list is never consumed - and
  **removing the entry would destroy the save-time price the watch is measured against**, so the next
  drop could not be reported. **⚠ But keeping it exposed a hazard**: a repeat add **increments the
  quantity**, so a row still saying "Add to cart" invites a tap that silently buys two. **FR-050a**:
  the row now reads **"In your cart · View"** / **"N in your cart · View"** (the count matters - it is
  how a shopper catches the double tap), the **bottom bar becomes "Go to cart"** once everything
  available is in there (the bulk add is *not* idempotent across taps - each tap is a new batch), and
  the screen `syncCart()`s on arrival because it now renders from that mirror. **⚠ Deliberately not a
  quantity stepper**: that is the grocery-tile pattern, and quantity is the cart's business - a stepper
  here would make two screens responsible for one number.
- **⚠ `saveditems`' 25 container-backed tests are RED on this branch, and were before any of this
  work** - `repository_test.go` seeds `public.delivery_pricing_rule`, which the delivery withdrawal
  (`a478734`) dropped. The "25 container-backed" claim below is **stale**; T206 tracks it. Those are
  exactly the tests that would have caught the uuid defect.
- **⚠ AND THE iOS TEST SUITE HAD NEVER COMPILED.** Three backtick test names in this slice's own
  `commonTest` files contain a **comma**, which **Kotlin/Native forbids in a declaration name** while
  the JVM accepts it - so `testAndroidHostTest` was green and `:shared:iosSimulatorArm64Test` failed at
  `compileTestKotlinIosSimulatorArm64` with `Name contains illegal characters: ","`. Every "iOS
  compile" claim in this slice covered the **main** compilation only, never the tests. Commas replaced
  with dashes; **iOS now runs 217 tests, 0 failures - the same count as Android**.
- **Verified**: Go build/vet/gofmt + all packages (**~65 saveditems tests, 25 container-backed**) ·
  **492 mobile tests** · **242 customer-web tests** · iOS + Android compile · `pnpm -r typecheck` 12/12 ·
  `depcruise` · `cm-guard` · `cm-tokens-check` · all six routes within budget. Phase 11 re-verified
  `:shared:compileAndroidMain` · `:shared:testAndroidHostTest` · `:shared:compileKotlinIosSimulatorArm64` ·
  `mobile-guard`. Phase 11b added `:androidApp:assembleDebug`.
- **⚠ Open**: **Phase 8 telemetry is unbuilt and CUTTABLE** - and PostHog has **never been initialised
  on customer-web**, so `capture()` has always been a no-op platform-wide, making **SC-012/SC-013
  unmeasurable**. Mobile telemetry deferred a **twelfth** slice. **22 operator walks** remain, incl.
  ⚠ `make db-up` (**destroys the old saved data**), the five-observer verdict test, the colour-free
  SC-009 test, force-quit persistence, iOS process-death restore, and **Android, which has never been
  looked at across 028/029/033**. Spec/artifacts: [specs/033-customer-saved-items/](specs/033-customer-saved-items/);
  parity register: [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §033.

**029-promotional-banner-carousel - Promotional Banners: Fixed Canvas, Template & Offers Carousel.**
✅ **CONCLUDED (PARTIAL BY DESIGN) 2026-08-01 - 78/89 tasks** (62/73 at sign-off + Phase 9's 16/16
post-sign-off fix). Sign-off record:
[specs/029-promotional-banner-carousel/SIGNOFF.md](specs/029-promotional-banner-carousel/SIGNOFF.md).
⚠ **"Concluded" closes the slice; it does not make the 11 open tasks true.** All eleven are operator
walks - **T051 (the bypass test) is still the most important open item on the platform**, and
**Android has still never been looked at** across 028 *and* 029.

Gives 028's advertising facet a canonical shape and a second placement. **The first real promotional
banners this platform has ever rendered** now appear on a device.
- **One canvas definition** - `packages/shared-types/src/banner-canvas.json` (1200×600, 2:1, 150 KB,
  marked text zone). In `shared-types`, **not** `design-system`: an admin Lambda importing a UI package
  to learn two numbers is wrong. Consumed by the seeder, the admin service, the console and the mobile
  renderer - **no literal `1200` appears in any of them** (Principle II).
- **⚠ Nothing is ever cropped, by construction.** FR-013 read like it needed crop arithmetic; locking
  the ratio at **both** ends (artwork 2:1 AND render box 2:1) removes the case entirely. That is
  exactly why the **server-side conformance check** - a ranged GET reading real dimensions from header
  bytes, which **refuses rather than resizes** - matters more than any rendering code here.
- **A dedicated offers carousel** (`HomeBlock.Offers`) distinct from 028's between-sections placement,
  via a new `banner_placement` column. A promotion is in one or the other, **never both** (FR-027).
- **Data**: one migration `20260731104629_promo_banner_placement.sql`.
- **⚠ THE OPERATOR HALF HAS STILL NEVER BEEN WALKED.** Every banner that exists was seeded straight
  into the database - which is **precisely the bypass path quickstart §2a exists to prove is refused**.
  So **T051 is the most important open item on the platform**: until someone presigns a URL, PUTs a
  wrong-shaped image and confirms the save is **REFUSED**, **FR-004 is decorative** and SC-002 rests on
  the seeder's arithmetic, not on enforcement. **T050** (console walk, SC-001 unmeasured) and **T054**
  (exhaustion take-down) are likewise unwalked. **⚠ Android has still never been looked at** - 028
  recorded that exact gap and asked it not be repeated; it was repeated.
- **⚠ Two live defects found and fixed, both structural.** (1) **The scrim was white** - it was
  `colorScheme.surface`, so light mode bleached the photo and put dark type on a white film over a busy
  image. The real error: **the artwork is the same picture in both appearances**, so the thing making
  type legible over it cannot be the thing that inverts. Now fixed dark + fixed light type, both ramp
  steps, no new colour. Its gradient was also bottom-left→top-right - **weakest exactly where the
  bottom-anchored title sits** - now vertical. (2) **⚠ `GET /v1/storefront/home` was intermittently
  503-ing the whole storefront** at exactly 3.007 s: `Home()` issued **8 strictly serial queries** and a
  Sydney RDS round trip **measures 135 ms** from local `core-api` → ~1.08 s of pure latency, **46% of a
  3 s budget**, so a cold pool tipped it over. **This is 027's defect recurring on the READ path** -
  027 recorded it, fixed the cart *write* path, and left this one untouched. Now two waves (ordering
  held outside the goroutines; the server owns section order), `-race` clean. **Measured 1.37 s →
  0.39–0.62 s.**
- **⚠ Also**: `pnpm -r test` was green while `typecheck` FAILED - **vitest does not run `tsc`**; caught
  only because the "Done" count fell 12→11, so counting reporting packages is now part of the sweep.
- **⚠ POST-SIGN-OFF DEFECT, FIXED 2026-08-01 - the banner tap went nowhere useful.** Found by the
  operator on device. `banners()` set `Target: {Kind: "search"}` for **every** promotion, so a tap
  opened the **unfiltered store** - the Search tab by another name - carrying **none of the
  promotion's facts** (no code, no terms). The real cause is in the **data model, not the
  navigation**: `promo_code` has **no product or category scoping**, so a whole-cart discount has no
  set of qualifying products to filter to. **A cart-level code is a message, not a place.** Fixed with
  a `promotion` target + a **promotion detail screen**, served by a new public hot-path read
  `GET /v1/storefront/promotions/:id` that **re-applies the same visibility predicate Home used**
  (shared as a SQL const so they cannot drift) - a promotion that expired or was exhausted between the
  Home read and the tap answers **404 → "this offer has ended", with no retry affordance**, never void
  terms. 028 gains **FR-034a/FR-034b**, which *narrow* FR-034 rather than contradict it: that rule
  protects **content** a shopper could miss, and a promotion detail restates the banner.
  **⚠ The test that should have caught it asserted the defect** - `banner_test.go` demanded
  `Kind == "search"`, encoding the same misreading as the code; and the cross-language wire contract
  pinned `{"kind":"sale"}`, **a shape no banner ever emitted**. Both now pin the real payload.
  **⚠ Also fixed**: mobile mapped **404 → `AppError.Unexpected`**, so "that isn't there" reached the
  shopper as "something broke, try again". `AppError.NotFound` now exists.
  **✅ FIXED ON BOTH SURFACES** - `customer-web` gained **`/promotions/[id]`** (`◐ PPR`, **noindex**,
  **uncached** alone among the public reads, since "still available" is a live claim other shoppers
  can falsify; one client component, the copy button; **171.0 KB / 174 KB**, added to the bundle
  gate's route list in the same change). Web routes on **`href`**, mobile on **`target`** - the closed
  vocabulary exists because mobile has no URL router - so the server sets **both from one promotion
  id** and a Go test pins that they agree. ⚠ **Half a carry-forward remains**: web's banner **face**
  still ignores `code`/`terms`/`placement`; FR-037d holds anyway ("from the banner **or from where it
  leads**"). ⚠ **Neither surface has been walked live**, the refusal path least of all.
- **⚠ Outstanding request**: `FREEZER12` was to be unadvertised (Home should carry **two** banner
  placements, not three). The seed file records it; the database still has it advertised.
- **Carry-forwards**: `customer-web` still ignores `code`/`terms`/`target`/`placement` (a promotion with
  a minimum shows there **without its terms**); the category rollup; mobile telemetry now **ten**
  consecutive slices deferred; `/search` and `/cart` sit **0.5 KB and 0.2 KB** from the 174 KB gate.

**028-mobile-home-merchandising - Customer Mobile Home: Sectioned Merchandising & Search Entry.**
✅ **SIGNED OFF (PARTIAL BY DESIGN) 2026-07-31 - 74/77 tasks.** Sign-off record:
[specs/028-mobile-home-merchandising/SIGNOFF.md](specs/028-mobile-home-merchandising/SIGNOFF.md).

Replaces the customer mobile Home tab's flat "Discover" grid with a merchandised, sectioned storefront:
a one-tap search handoff (keyboard already up), named horizontally-scrolling rails with "see all",
a category shortcut row with 13 authored vectors, and promotional banners driven by real back-office
promotions. **⚠ It REVERSES 026's FR-025a for the Home tab**, on operator direction (FR-003) - every
other 026 screen is untouched, and the virtue 026 was protecting is retained as SC-002/SC-006.

- **Data**: one migration `20260731072813_promo_advertising.sql` - an **advertising facet** on
  `promo_code` (5 columns + a CHECK making an advertised-but-untitled promotion **unrepresentable** +
  a partial index). No new table. **Advertising is opt-in and defaults to false** - private promotions
  (a goodwill credit for one customer, a partner code) are ordinary, and the default is the only thing
  between them and the public storefront. Exhaustion is **counted from `promo_redemption`, never
  stored** (027's rule), which is what makes an exhausted promotion stop advertising itself.
- **Paths**: Home read → **hot path** (`core-api/storefront`); advertising a promotion → **cold path**
  (`edge-api/admin/promotions`). Exactly the split `promo_code` already had.
- **Principle II**: the S3 presign helper was **promoted** from `shop/products/media.ts` into
  `@effy/edge-shared` and consumed by both services - **shop's 164 tests pass unmodified**, which is
  the proof the extraction changed no behaviour.
- **⚠ 027's biggest carry-forward is CLOSED.** That post-mortem named a Go↔Kotlin contract test as
  "the strongest carry-forward" and did not build it. `wire_contract_test.go` +
  `BannerWireContractTest.kt` now share one **byte-identical JSON literal**, duplicated by hand.
  Proved by breaking it two ways: `int`→`float64` fails at compile time; a silent `json:"terms"`
  rename compiles fine and is caught by the byte comparison.
- **⚠ FIVE defects found, four with the same signature** - a test passed because the FIXTURE agreed
  with the code rather than with the world (027's lesson, recurring):
  (1) the **category row rendered nothing** - every product's primary category is a leaf,
  `productCount` does not roll up, so all three top-level categories reported 0; and category
  filtering is exact-match everywhere, so a top-level shortcut would have opened an empty screen.
  **FR-024/SC-004 were amended in the spec**, not patched in code alone (Principle I).
  (2) **rail tiles ignored their width** - `BoxWithConstraints` inside a `LazyRow`, whose main axis is
  **unbounded**. (3) **images had no loading state** - the placeholder only ran when the URL was null.
  (4) **the skeleton could not match the content** - a `Row` allocates width sequentially and coerces
  `Modifier.width()` into what is left; fixed by building it from the **same primitives** (`LazyRow`).
  (5) **"See all" was a 40dp touch target** with five identical labels.
- **⚠ Also corrected**: six verification tasks marked complete on reasoning rather than checking.
  Re-opened and audited; three of the defects above fell out of that audit.
- **⚠ OPEN (operator)** - 3 tasks, all in [SIGNOFF.md](specs/028-mobile-home-merchandising/SIGNOFF.md):
  **T068** the advertised-promotion walk - **no promotion was ever marked advertisable, so the banner
  has never rendered**; the whole operator half is machine-verified only, and research **R9's headline
  design risk (does a hueless banner draw the eye?) is unanswerable** until it is. **T003/T069** no
  measurements taken (SC-005/SC-006/SC-008 unmeasured). Also unwalked: SC-009 (5/5 testers), SC-010
  (screen reader), SC-011 (dark/large-text/tablet), SC-012 (empty store), and **SC-013 - only iOS was
  ever looked at; nobody has seen Android**.
- **Carry-forwards**: a **category rollup** (recursive CTE) is what would make top-level shortcuts
  possible; `customer-web` still ignores `code`/`terms`/`target`/`position`, so a promotion with a
  minimum shows there **without its terms**; mobile telemetry remains deferred (7 more events
  specified, none emitted). Parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §028.

**027-customer-cart-sync - Customer Cart Synchronisation, Promotions & Order Rules.** ✅ **118/142 tasks
- every feature phase BUILT + fully machine-verified. Live sign-off + commit pending.**

The slice that makes the cart an **account-level thing**. It started from a one-word answer: does the
customer-mobile cart save to the backend? No - and it never had. **Three stacked defects, all
pre-existing from 019, each masked by the one in front:**
- **R12a (the real cause)** - one auth plugin sent the **ID token** to both backends. `core-api` requires
  `token_use == "access"`, so every mobile cart write was rejected. Fixed with a `BearerToken` enum and a
  pure, testable `authHeadersFor(bearer, session)` in `EffyHttpClient.kt` - Edge takes id+access, Core
  takes access. **Necessary but not sufficient.**
- **R12b** - `auth.PoolVerifier` accepted exactly ONE app client per pool (`claims.ClientID != v.clientID`),
  so the mobile client was refused even with the right token. Now a `clientIDs []string` set; the Makefile
  passes `web,mobile` from SSM.
- **R13 (the one that survived both fixes)** - Kotlin serialised quantities as `Double`, so the wire
  carried `1.0`; Go's `encoding/json` refuses `1.0` into an `int`. Found by querying the DB directly
  (revision 1, zero items) rather than by any test. Fixed **at the contract** - a `WireInt` alias carrying
  `@asType integer` in `packages/shared-types/src/cart.ts`, so the generated Kotlin cannot regress.
- **⚠ The lesson**: every unit test passed throughout, because the fakes spoke Kotlin at both ends and
  never crossed the wire. **A generated-Kotlin-vs-real-Go contract test would have caught R13 on day one**
  and is the strongest carry-forward from this slice.

**The design (research R0 - it supersedes 019's R8 "Option B").** The **platform is authoritative**; each
surface keeps an **optimistic local mirror**. Every mutation is *mirror first, send second*, always in
that order. Correctness comes from three properties rather than from locking:
- **Absolute quantities** - which is what lets ten stepper taps debounce into ONE request without
  corrupting the total (SC-005). With increments it would be unsafe.
- **`changeId` per shopper ACTION, not per attempt** - a retry reuses it, so a request that arrived
  without its response reaching us cannot apply twice (FR-018).
- **A monotonic `cart.revision`** - a slow response can never overwrite a newer cart. The merge is
  **union with MAXIMUM quantity**, so the guest→account fold is idempotent and safe on every sign-in.

**Built (all three surfaces + the operator console):**
- **`core-api/cart`** - the full resource (add · set · remove · clear · merge · preview · reorder ·
  set-aside/restore/discard · apply/remove promo), a combined `AllLines` read, and `checkoutState` (the
  minimum-order gate, re-decided at intent time - the client never decides it). New
  `platform/cartpolicy` reads the order rules. Promo evaluation is a **pure** file (`promo.go`) with
  **eight distinguishable refusals**, because "that code doesn't work" tells a shopper nothing about
  whether to wait, spend more, or give up.
- **`customer-mobile`** - `CartStore` (forward-only adopt), `CartSyncCoordinator` (debounce · drain ·
  backoff · a persisted offline queue), use cases, `HttpCartRepository`. Plus **`EffyPullToRefresh`** - a
  shared gesture with an elastic follow - on Cart, Home, Search, Orders and Favourites.
- **`customer-web`** - `cart-store` (versioned key + legacy migration) · `cart-api` · `cart-actions` ·
  `cart-sync`, a `PromoField`, and the below-minimum gate.
- **`back-office` promotions console (US10)** - `edge-api/admin/src/promotions/` (9 routes) +
  `features/promotions/` (register · detail · order rules). **`redemptionCount` is COUNTED from
  `promo_redemption` on every read, never stored** - a counter and the rows can disagree, and then nobody
  knows which is true. That is also what makes **FR-068** enforceable: a redeemed code's window, caps and
  status can change; **its value cannot**, because a paid order's discount was computed from the
  definition as it stood. The rule is enforced **inside the writing transaction** under `FOR UPDATE`, not
  in the service - a code can be redeemed between a check and a write.
- **Data**: one migration `20260730102329_cart_sync_promotions.sql` - 5 new tables (`promo_code`,
  `promo_redemption`, `order_policy`, `cart_saved_item`, `cart_change_log`), 3 altered.
- **⚠ Latency fix**: the first working write timed out - ~14 round trips to Sydney RDS inside a 4 s
  budget. Pruning left the write path, a combined read replaced N queries, timeout → 12 s.
- **⚠ Regression found by the operator on device and fixed**: adding pull-to-refresh wrapped the empty
  cart in a `verticalScroll` Column, which **top-aligns** - silently un-centring the 026 empty state.
  `fillMaxSize()` *before* `verticalScroll` plus `Arrangement.Center` restores it.
- **⚠ Bundle**: a static `import { capture } from "@/lib/telemetry"` in one cart client component cost
  **+1.0 KB on four GUEST routes** and put `/search` and `/cart` over the 174 KB gate. Both promo events
  and the removal event now fire through a **dynamic** import - byte-neutral. Measured delta vs HEAD:
  **+0.2…+1.1 KB**, all inside budget. ⚠ `/search` sits **0.5 KB** from the limit.
- **Verified**: `pnpm -r typecheck`, **847 JS/TS tests**, `turbo build` (3 web surfaces), Go
  build/vet/test/gofmt, both mobile suites + `assembleDebug` + the iOS compile, `cm-guard`/`sm-guard`,
  `cm-contract-check` (no drift), `tokens:check` **unchanged** (this slice adds no token), `depcruise`
  clean, bundle budget green. Also **fixed three pre-existing red gates** the sweep surfaced: two
  orphaned mobile drawables (`ic_notifications_outlined`, `ic_location_outlined` - used but never
  promoted to the `mobile-assets/` SSOT) and the unused KMP-template `compose-multiplatform.xml`.
- **⚠ Open (operator)** - the 12 remaining tasks are all live walks: **T011** `make db-up ENV=dev` (the
  migration; 003 commit-guard), **T104** `make edge-deploy SERVICE=admin ENV=dev` + create the eight
  fixture codes **through the console**, `make core-run`, then quickstart §3/§4 - cross-device sync,
  force-quit survival, the guest→sign-in merge, the debounce request counts, the eight promo refusals,
  the Stripe webhook re-delivery, the `curl` bypass attempts, the **rendered** two-shop below-minimum
  cart (SC-017's phrasing half), and the Playwright cart spec (`e2e/cart.spec.ts`, 18 tests - it needs a
  live `core-api` and a seeded catalogue). Then **T134** sign-off + **T135** commit.
  Spec/artifacts: [specs/027-customer-cart-sync/](specs/027-customer-cart-sync/); parity register:
  [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §027.

**024-brand-icons-splash - Brand Marks: App Icons, Splash Screens & Favicons.** ✅ **Code-complete +
fully machine-verified; device sign-off + commit pending.**
The platform's first brand-identity slice. Before it, **not one of the six surfaces carried the Effy
mark** where a person first meets it: two consoles had no favicon at all, all three mobile apps still
shipped the **stock Android template robot**, and **no mobile app had a splash screen** - a tap opened
onto a blank white frame.
- **One authored vector → 57 committed assets** via a new **`packages/brand`** (`@effy/brand`),
  deliberately shaped like `design-system`'s `tokens:gen`/`tokens:check`: authored source → **committed**
  derived artifacts → a drift check that fails and **names the stale surface**. `make brand-gen` /
  `make brand-check`; the gate rides `pnpm test` (`make lint` is Terraform-only and never runs it).
- **Three colourways, one mark** - **Emerald** `#10b981`/`#065f46` (customer-web + customer-mobile),
  **Sky** `#0ea5e9`/`#075985` (shop-web + shop-mobile; amended 2026-07-27 from blue-500 `#3b82f6` /
  blue-800 `#1e40af` - hue gap to emerald narrows ~57°→~38°, so the SC-002/SC-003 side-by-side
  observer test is now load-bearing), **Neutral** (back-office). The navy outline
  `#0C1D36` and off-white tag `#F4F5F7` are **shared by all three** - that invariant is what makes them
  read as one brand at two hues (SC-003), and it is unit-tested.
- **⚠ The supplied artwork was in the RETIRED Jade palette** (`#0FB57E`/`#047857`) - committing it would
  have failed `scripts/check-no-jade.sh`, which scans `*.svg`. The committed master is recoloured into
  the live palette, using the **lighter emerald-500 for the bag body** so the mark stays legible at
  16 px where emerald-800 alone reads near-black. **No constitution amendment, no guard exemption.**
- **⚠ The shop sky blue is NOT a design token (FR-014a).** `@effy/brand` does **not depend on**
  `design-system`; no token added, **no Compose theme regenerated** (proved by `tokens:check` passing
  unchanged). Shop UI stays emerald - Principle V's single-accent rule untouched.
- **Composition is vector-space, from a MEASURED bbox** (`x 136.0…379.8, y 71.8…414.8`; the mark fills
  only 48.8%×68.7% of its authored canvas, off-centre). 11 profiles declared by **occupancy**, so
  Android's **66/108 dp safe zone** (≤61.1%) is an asserted invariant, not a hope.
- **Toolchain**: `@resvg/resvg-js` renders, `sharp` strips alpha, a **25-line stdlib ICO writer** (no
  third image dep). iOS icons are **PNG colour-type 2** - App Store rejects *any* alpha channel, even
  opaque, and the generator now **cannot emit a rejectable icon**. Android gets **VectorDrawables**
  (fg/bg/**monochrome** themed layer + splash) via a converter that **fails loudly** on geometry it
  doesn't understand; legacy raster mipmaps remain for **API 24–25 only**.
- **Splash**: `androidx.core:core-splashscreen` 1.0.1 (backports to API 21 → one mechanism for the whole
  `minSdk 24…36` range) + `installSplashScreen()` before `setContent`; iOS a storyboard-free
  `UILaunchScreen` dict - landed **atomically** with `INFOPLIST_KEY_UILaunchScreen_Generation → NO`,
  which conflicts with it.
- **⚠ Splash ground is a BRAND colour (amended 2026-07-27, operator request)** - customer `#4ade80`
  (green-400), shop `#3b82f6` (blue-500), **one value per app, light AND dark**. It replaces the
  original `#EFEFF1`/`#171717` app-surface ground, whose entire purpose was a seamless splash→app
  handover (FR-011); that seam is now **accepted by design**, and **FR-013's light/dark rule no longer
  applies to the splash ground** (it still binds every icon variant). Declared once in
  `packages/brand/src/compositions.mjs` `SPLASH_GROUND`; the iOS `LaunchBackground.colorset` is
  generated from it, the Android `values{,-night}/colors.xml` are hand-maintained to match. **Still
  asset-local (rule C4)** - no token, no Compose theme, app UI stays emerald. ⚠ Note the shop splash
  is **blue-500 while the shop mark is sky-500** - a deliberate two-tone, not a drift.
- **Latent defects fixed** (found, not introduced): `layout.tsx` imported **`next/head`** - a Pages
  Router API, **inert** in the App Router, so its Apple title never rendered; manifest carried
  placeholder `#ffffff` brand colours; PWA icons declared **only** `maskable`; both Android launcher
  labels were developer strings (`customer-mobile`/`shop-mobile` → **"Effy"**/**"Effy Shop"**).
- **Verified**: 84 new brand tests + **792 JS/TS tests**, `pnpm -r typecheck`, all three web builds,
  both Android builds + both KMP suites, `mobile-guard`, `check-no-jade`, `tokens:check`. **SC-009
  proven** (two full regenerations byte-identical) and **SC-008 proven by deliberately breaking it**
  three ways - stale / orphaned / missing, each exiting non-zero and naming the surface.
- **⚠ Bundle**: `customer-web` guest budget is **167.4 KB / 160 KB** - measured **byte-identical with
  this feature stashed**, so the overage is entirely **pre-existing** (recorded under 020) and this
  slice is byte-neutral. It ships zero client JS.
- **⚠ LIVE-ONLY BUG found on first device run, FIXED + device-verified (2026-07-26).** Neither the
  launcher icon nor the splash appeared. Cause: the SVG→VectorDrawable converter's attribute regex was
  `[a-zA-Z-]+`, which **cannot match `x1`/`y1`/`x2`/`y2`**, so the mark's three `<line>` elements (the
  tag's diagonal strokes) emitted `android:pathData="M undefined,undefined L undefined,undefined"`.
  That is **valid XML** - it compiled through aapt2 and packaged into the APK - but Android's
  `PathParser` throws on it, so the **whole drawable failed to inflate** and both the adaptive icon and
  the splash silently fell back to system defaults. The only signal was one logcat line:
  `W ShellStartingWindow: Get attribute fail … drawable/ic_splash_logo`. **The lesson**: the converter
  claimed to "fail loudly on geometry it doesn't understand" - it understood `<line>` perfectly and
  then emitted rubbish. Fixed three ways: the regex admits digits; coordinates are validated as finite
  numbers at conversion; and **`assertRenderable()` now tokenises the emitted pathData the way a path
  parser does** and refuses to write anything Android could not inflate. 17 regression tests added
  (**101 brand tests**). Re-verified on an API-36 emulator: splash renders the full mark, launcher icon
  renders unclipped inside the circular mask. **No raster asset was ever affected** - iOS and web go
  SVG→resvg and never touch the converter.
- **⚠ Open (operator)**: physical **iOS + Android** sign-off - SC-004 (no clipping across launcher mask
  shapes), SC-005 (branded splash on cold launch), SC-007b (dark/tinted/themed variants); the
  **side-by-side observer test** SC-002/SC-003 with both apps on one device; SC-007a (three web tabs);
  and the **commit**. **`apps/driver-mobile` is untouched by design (FR-020)** - this slice brands five
  surfaces, not six. Spec/artifacts: [specs/024-brand-icons-splash/](specs/024-brand-icons-splash/).

**020-shop-order-fulfillment** - Shop Order Fulfillment (Receive → Pick → Handoff). ✅ **SIGNED OFF
(partial by design) 2026-07-21 - 89/93 tasks. The commerce→fulfilment loop is PROVEN LIVE.**
Gives the 019 fan-out a consumer: 019 wrote one `shop_fulfillment` per (order, shop) and **nothing read
it** - its status never left `pending`. 020 is that consumer - an order **queue**, a **pick screen**, and
a **state machine** (`pending → received → picking → ready_for_pickup` + dev-only `collected`), at parity
on **both** shop surfaces (shop-web + shop-mobile, whose Orders tab was a placeholder).
- **Path (Principle III)**: shop side → **cold path** `apis/edge-api/shop/fulfillments/` (`/shop/v1/
  fulfillments…`) - the doctrine's "internal operator console" (research R1 inverted the spec's guess:
  core-api has no cloud deploy, so a hot-path queue could never go live). The **customer** half (US5,
  anonymous progress + terminal-gated shortfalls) stays on the **hot path** `core-api/orders` - one
  capability, two audiences, two paths, exactly the operator's rule.
- **Data**: one migration `20260720093119_shop_order_fulfillment.sql` - widens `shop_fulfillment.status`
  to the 5-state machine + `state_changed_at`; new `fulfillment_item` (pick progress + shortfall, kept
  OFF the receipt line) + append-only `fulfillment_event` (the sole accountability control, since **both**
  `shop_manager` and `shop_staff` have full access - FR-019a).
- **PROVEN LIVE (SC-001/SC-002)**: real Stripe test-card checkout → order `EFY-HVX2AE` `paid` → fan-out to
  2 shops (`shop one` 2/$20.00, `Effy SHOP TWO` 6/$37.80; Σ $57.80 == item subtotal); a shop advanced its
  portion to `picking` in the app. Code-verified: workspace typecheck + **576 JS/TS tests** + build, Go
  build/vet/test/gofmt, **152 shop-mobile tests** (Android+iOS), mobile-guard, contract drift guard.
- ⚠ **Live-only bug found + fixed during sign-off**: `apis/core-api/.../checkout/stripegateway.go` now uses
  `ConstructEventWithOptions{IgnoreAPIVersionMismatch: true}` - a newer account API version
  (`2026-05-27.dahlia` vs stripe-go/v82's `2025-08-27.basil`) was 400-ing **every** webhook and stranding
  every paid order at `pending_payment`. A 019 checkout fix that only 020's first live run could surface.
- ⚠ **Carry-forwards (NOT done)**: SC-005 (concurrency), SC-007 (adversarial no-leak), SC-010 (the *second*
  shop surface live), SC-011/012 (shortfall flow), SC-013 (deployed stub 404 probe) are unit-proven not
  live; the full SC table walk remains (quickstart §4). **`customer-web` 160 KB guest-bundle gate is at
  167.3 KB - PRE-EXISTING, byte-identical with 020 reverted; needs its own fix.**
- ⚠ **The dev-only pickup stub has NO route in any environment** (FR-031): `POST .../pickup` returns 404;
  invoked locally only via `apis/edge-api/shop/scripts/invoke-pickup-stub.mjs`. Removal trigger = the
  driver slice. **`scripts/stripe-listen.sh`** (new) syncs the CLI webhook secret into Secrets Manager +
  records the forward URL in SSM before forwarding - kills the secret-drift that stranded the first order.
  Spec/artifacts: [specs/020-shop-order-fulfillment/](specs/020-shop-order-fulfillment/); parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) §020.

**019-customer-commerce-flow** - Customer Commerce Flow (Browse → Order). ✅ **SIGNED OFF 2026-07-20 -
68/77 tasks; verified on all three surfaces. TWO CARRY-FORWARDS (below) are NOT done.**
- ⚠ **Carry-forward 1 - Android card payment is a PLACEHOLDER.** `AndroidPaymentDriver` returns a
  "use web checkout" failure; the real Stripe **PaymentSheet** (SDK + Activity `ActivityResultRegistry`
  wiring) is still outstanding (**T003/T006/T054**). iOS Swift-bridge path is coded (compile-verified,
  not device-run). **Web checkout is fully live.**
- ⚠ **Carry-forward 2 - no live end-to-end purchase has ever run.** SC-001/SC-002 are unproven live;
  Stripe→webhook→finalizer has never executed against real Stripe. Needs `stripe listen` + a test-card
  checkout. (Also outstanding: Playwright E2E T053/T060/T066/T070, `FULL=1` testcontainers.)
- ✅ **SC-005 (multi-shop fan-out) + SC-006 (idempotency) PROVEN** against the live dev schema with real
  two-shop data: 3 lines / 2 shops → exactly 2 `shop_fulfillment` rows, each only its own shop's items,
  Σ subtotals == order subtotal, 4 items ordered == 4 fanned; re-run inserted 0 rows. (Rolled back.)
- **Dev seed data**: 2 shops - `shop one` (26 products) + `Effy SHOP TWO` (12 grocery/household) - 92
  Openverse CC images in S3 (presign-verified). Seeder is scratchpad-only (not yet in the repo).
The platform's **first commerce slice** - the customer's complete journey (discover → product → cart →
checkout → **Stripe** pay → receipt → **multi-shop fan-out**) on **both** customer surfaces, served by the
**hot path** (`core-api`, FR-028). Turns the 016 catalog into a shoppable storefront.
- **Backend (net-new on the Go hot path)**: `storefront` (home rails, product detail, **search** w/
  `pg_trgm` + keyset pagination), `cart` (server cart + merge, re-price, unavailable-exclusion, flat
  `addresses`, `checkout` (server-authoritative amount, **deterministic-idempotency**
  PaymentIntent, the **signature-verified webhook finalizer** = paid-transition + per-shop
  `shop_fulfillment` fan-out + `order.placed` **outbox** + empty-cart, all one tx), `orders` (receipt +
  history), `favorites`. New platform pkgs: `money` (integer-cents), `pricing`, `events` (outbox),
  `customeridentity` (`sub→customer.id` + barred gate), `media` (S3 presign via built-in
  `s3.NewPresignClient`). **Payment = Stripe** (`stripe-go/v82`); the SECRET never leaves core-api.
- **Web** (`customer-web`, Next 16): merchandised Home, product page, search (infinite scroll), cart,
  the **Stripe Payment Element** checkout (under `app/checkout/`, OUTSIDE the `(shop)` Amplify
  quarantine - session-safe), webhook-authoritative receipt, orders, favourites. ⚠ **Dependency-free
  cart** (`useSyncExternalStore` - no TanStack, by this app's tiny-guest-bundle design). All commerce
  routes build as **`◐ PPR`**; Stripe stays out of the guest bundle.
- **Mobile** (`customer-mobile`, KMP): the same flow - catalog/cart/checkout/orders/favorites features
  (Clean-Arch + MVVM), a `PaymentDriver` capability (real **iOS** Swift-bridge path; **Android**
  PaymentSheet is an operator-gated placeholder), a saveable Home back stack (Home→Product→Cart→
  Checkout→Receipt). Commerce DTOs generated to Kotlin (`contract/CommerceDto.kt`, own package).
- **Data**: one forward-only migration `20260719120000_customer_commerce.sql` - `public.{customer_address,
  cart, cart_item, order, order_item, shop_fulfillment, payment, stripe_event, customer_favorite,
  event_outbox}`.
- **Verified (all layers)**: `go test` (storefront/cart/checkout/money/…); web `pnpm typecheck` + Vitest
  (63) + `pnpm build`; mobile **iOS Kotlin/Native compile + `commonTest` all green**. Secret/PII sweep
  clean (no card data - Stripe Elements/PaymentSheet own it). Parity register updated
  ([docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md) §019).
- **⚠ Open (operator / device)**: commit + `make db-up ENV=dev` (the migration; 003 commit-guard);
  Stripe **test** keys → Secrets Manager + client env/`secrets.properties` (T003/T006); `make core-run` +
  webhook tunnel (`stripe listen`); core-api role `s3:GetObject` on the media bucket; the **Android
  PaymentSheet** + iOS `SwiftPaymentBridge.swift`; Playwright/`FULL=1` testcontainers/on-device E2E;
  **cloud go-live tracks the hot path's own deploy slice** (core-api is local-only). Spec/artifacts:
  [specs/019-customer-commerce-flow/](specs/019-customer-commerce-flow/).

**017-platform-theme-tokens** - Platform Theme & Design Tokens Refresh. ✅ **Concluded - web complete +
verified; mobile theme foundation done + drift-guarded; not committed.**
A platform-wide rebrand + a runtime appearance switcher, all from the ONE token SSOT
(`packages/design-system/src/tokens.css`).
- **Brand → Effy Emerald `#065f46`** (emerald-800, white label both modes; focus ring brightens to
  `#10b981` on dark) + terracotta destructive (`#bf5540`/`#dd8368`), over the **shadcn `neutral` scale**
  (no brand tint / no green-black blend). Light `#f5f5f5` ground / white cards; dark `#171717` ground /
  `#262626` cards / subtle neutral-800 borders / `#101010` sidebar. Typeface **Nunito Sans**; radii pinned
  sm 8 / md 16. Constitution amended → **v1.10.0** (Jade retired).
- **Runtime appearance switcher** - Light / Dark / Follow-System, default System, persisted, live OS
  tracking. Web: `@effy/web-kit` `ui-store` tri-state + 3-way `ConsoleUserMenu` (consoles); `next-themes`
  + a header `AppearanceControl` island (customer-web). Mobile: `AppearanceMode` + `EffyTheme(mode)`.
- **All SIX surfaces share the theme** - the generator emits `compose/` (customer), `compose-shop/`,
  **`compose-driver/`** (driver-mobile wired in, no longer a template exception), all srcDir'd + diff-guarded
  together by `tokens:check`. **WCAG AA machine-enforced** by `scripts/check-tokens.mjs`; **no-Jade** sweep
  `scripts/check-no-jade.sh`.
- **Verified:** `pnpm -r typecheck` + web tests (web-kit 44 · shop-web 106 · customer-web 45 · back-office
  36) green; customer-web build (PPR) + `size` 159.0/160 KB + `depcruise` clean; guards + negative proofs green.
- **Operator/toolchain-gated:** mobile Nunito Sans `.ttf` + Compose `Typography`, mobile persisted store +
  Account switcher UI, Android/iOS device builds, customer-web E2E, and the commit.
  Spec/artifacts: [specs/017-platform-theme-tokens/](specs/017-platform-theme-tokens/).

**015-mobile-app-shell** - Mobile App Shell & Navigation (Customer + Shop). ✅ **BUILT + live-validated on
device (Android + iOS); not yet committed.**
A **mobile-only** slice (no backend/infra/DB): a production **navigation shell** for **both** KMP apps,
replacing the interim single-destination navigators (013/014). One shared, audience-neutral package -
**`packages/mobile-kit`** (the mobile analogue of `@effy/web-kit`, `srcDir`'d into both apps, neutral
package `com.effyshopping.mobile.kit`): `ui/WindowSize` (adaptive sizing - **the customer app's first
adaptive layer**), `nav/NavKey` (`@Serializable` route marker + polymorphic serializers), `nav/TabBackStacks`
(**developer-owned per-tab back stacks**, saveable across config change + process death) and
`shell/AdaptiveNavShell` (bottom bar on compact ↔ **navigation rail on expanded**).
- **Shop (login-first)**: session-gated shell, 4 tabs (Home · Catalog · Orders · Account, latter two
  "coming soon"), rail on tablet / bar on phone, identity as sectioned rows (no card), sign-out in Account.
  Old `AppNavigator`/`AppRoute`/app-local `WindowSize` deleted.
- **Customer (guest-first)**: adaptive shell, 4 tabs (Home · Search · Orders · Account); Home/Search
  **public**; Orders/Account visible but **gated** - tapping raises **deferred sign-in** and returns to the
  intended tab (**return-to-intent**). The 013 auth/account sub-graph is **reused unchanged** inside the
  Account tab (its existing `AppNavigator` drives that tab); sign-out → guest shell, public content intact.
- **⚠ Mechanism deviation (recorded)**: the operator asked for **Jetpack Navigation 3**, but the shell is
  built on **stable Material 3** (`NavigationBar`/`NavigationRail`) + a hand-rolled back stack - the R1
  escape-hatch, chosen so the shell is **fully build-and-test-verified on Android AND iOS** without the
  Nav3 iOS spike (Nav3/adaptive artifacts are alpha/**beta** with an unverified iOS runtime). Routes are
  already `@Serializable` `AppNavKey`s → a later Nav3 migration is a presentation-layer change. The two
  `SessionGate`/`PendingIntentStore` primitives were built then dropped (each app's exhaustive
  `when(session)` gate + a `rememberSaveable` return-to-intent are simpler + more type-safe) - **no dead code**.
- **Adaptive is size-driven, not OS-driven** (`widthClassFor`: <600dp bar, ≥600dp rail) - so an Android
  phone shows a bottom bar and an iPad shows a rail *for the same app* (by design; the confirmed clarification).
- Status: **BUILT + verified** - both apps compile + unit tests green on Android (mobile-kit: WindowSize 3 /
  NavKeySerialization 2 / TabBackStacks 5), **iOS frameworks link**, `mobile-guard` clean; both apps run on
  device (Android bar + iPad rail confirmed). **Deferred (documented in tasks)**: 4 extra `commonTest` units
  (behavior is compile-verified + live-validated); the Phase-0 Nav3 iOS **spikes** (moot for the stable-M3
  build; run only if migrating to Nav3). Mobile **telemetry** remains deferred (013/014 pattern). Parity
  registers updated for both mobile surfaces. Spec/artifacts:
  [specs/015-mobile-app-shell/](specs/015-mobile-app-shell/) (incl. `SPIKES.md`).

**014-shop-mobile-foundation** - Shop Mobile Foundation (Bootstrap). ✅ **SIGNED OFF (partial by design);
committed.**
The platform's **fifth client surface**: `apps/shop-mobile` (KMP + Compose, Clean Architecture + MVVM),
the shop-operator app. "013 for the shop audience" - the tech spine is ported from `apps/customer-mobile`
with the shop deltas: **strictly passwordless EMAIL_OTP** (no password/sign-up/recovery - the audience's
rules made structural in the `AuthDriver` interface), a **single access-token bearer** to `/shop/v1/*`
(not customer's two-token protocol, D2s), and **RBAC done right** - role-aware UI is a courtesy, the
**backend manager gate** (`GET /shop/v1/manager-ping`) decides (role AND status AND active-shop scope),
uniform + fail-closed.
- **New Cognito client**: a dedicated **`shop_mobile`** app client on the existing shop pool
  (`infra/envs/dev/auth-shop.tf`) - EMAIL_OTP only (no SRP), 30-day refresh (shared workplace device,
  D6s), added to the shop edge authorizer's audience. Additive; the pool is untouched.
- **Tablet-first (FR-003a)**: the primary device is a **large-screen tablet in landscape**; layout is
  **window-size-driven** (`AdaptiveContent` over Material 3 breakpoints - never an `isTablet` boolean),
  the pattern every later shop-mobile UI slice extends.
- **Shared-infra generalizations (Principle II)**: the Compose-theme generator now emits a **per-app
  package** (`packages/design-system/compose-shop`); the mobile secret-guard covers **both** apps. During
  the slice a clean-architecture pass added a **formal use-case layer to both mobile apps** and removed the
  service-locator container seam (ViewModels take explicit collaborators) - 013 was refactored in lockstep
  for parity.
- **Partial by design (like 007)**: the manager gate's **positive** half (a manager at an active shop →
  Granted) + inactive-shop/disabled denials need **009** shop data. **Deferred** (with owning slices):
  telemetry → `mobile-telemetry`; iOS HIG chrome → `iOS native shell`.
- Status: **signed off + committed** - both apps build/run on Android **and** iOS; shop 9 unit tests +
  customer 10 green; guards + drift + `terraform validate` clean.
  Spec/artifacts: [specs/014-shop-mobile-foundation/](specs/014-shop-mobile-foundation/); parity register:
  [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md).

**013-customer-mobile-foundation** - Customer Mobile Foundation. **Built (the pattern 014 ports).** The
first KMP mobile surface: `apps/customer-mobile` - Amplify-native auth behind a `commonMain` `AuthDriver`
(Android Amplify + a Swift `IosAuthBridge`), the two-token protocol, three credential routes. Constitution
amended to **v1.8.0** (mobile presentation is **MVVM**, not MVI).

**012-customer-profile-management** - Customer Profile Management. **Code-complete + verified;
operator run pending (2 blocking spikes).**
Completes the customer account page: identity (name · email · **initials avatar**), name editing,
**change-or-set password**, and **sign out** - which the storefront did not have at all, despite the
parity register claiming it did (now corrected).
- **The slice exists for one requirement.** Cognito's `ChangePassword` docs: *"The user's previous
  password is required **if the user has a password**. If the user has no password… **you can omit this
  parameter**."* So **any bearer of a valid access token can silently plant a permanent password on a
  passwordless account** - turning a borrowed phone or a stolen token into durable, credentialed access
  that an OTP-only customer would never notice. **FR-017** closes it: setting a *first* password requires
  a **freshly emailed code**, verified **server-side in the same request that writes the password**, so
  there is no stored "grant" to steal. Changing an *existing* password requires the current one.
- **Two spec defects found during planning, fixed in the spec (not papered over)**: **FR-024** was
  *unbuildable* (Cognito's revocation is all-or-nothing - "revoke all but this device" does not exist), so
  it was made **stronger**: a password change signs out **everywhere, including this device**. **FR-022**
  was *bypassable* via "Forgot password?", which also left `has_password` permanently wrong - so recovery
  moved behind the backend (**FR-022b**).
- **`has_password` is a platform-owned column** - **Cognito cannot be asked** whether a user has a
  password (no API field; `UserStatus` doesn't distinguish). It is seeded at registration from a
  client-declared route, which is safe because **lying in either direction grants no capability the
  inbox-holder didn't already have**. It is a UX hint, never an authorization input.
- **The Cognito calls need NO IAM.** `ChangePassword` / `GlobalSignOut` / the attribute-verification pair
  are **token-authorized** - the Lambda relays the *customer's own* authority. The only new permission in
  the slice is `ses:SendEmail`.
- **Sign-out is a route handler + plain HTML form**, not a Server Action: `aws-amplify/auth/server` has
  **no `signOut`**, and importing the client one broke the quarantine guard (which was right). The header
  became a **server component** (`<details>` + `<form>`) - sign-out now costs **zero client JS**, works
  with JS disabled, and the guest bundle **fell 159.6 → 149.9 KB**. The correct architecture was cheaper.
- **Password policy → 12 chars, no composition rules** (a documented deviation from NIST's 15, valid *only*
  while breach screening + rate limiting hold) + **k-anonymity breach screening**, **fail-closed**,
  backend-only so it cannot be skipped by a hostile client.
- Status: **code-complete** - `pnpm typecheck` (11/11) + `pnpm -r test` (**286 tests**) + `turbo build` +
  **70 Playwright E2E** all green; both gates green (**149.9/160 KB** budget; quarantine clean **and proven
  by deliberately breaking it**); `terraform validate` + `fmt` clean; secret/PII sweep clean.
  **⚠ Open (operator)**: **T001/T002 - the two BLOCKING spikes** (does `ChangePassword`-without-previous
  actually work on our pool? and what does "Forgot password?" do *today* for a passwordless customer - that
  path is **live right now** and its behavior is unknown); **T059** (`make apply` - password policy;
  *abort if the pool would be replaced*), **T060** (migration + `db-up`), **T061** (`edge-deploy`), **T062**
  (**SES must send - without it, set-password does not work at all**; 010 dependency), **T069** (live SC
  sign-off incl. the adversarial SC-004/SC-005 proofs).
  Spec/plan/artifacts: [specs/012-customer-profile-management/](specs/012-customer-profile-management/).

**011-customer-storefront-web** - Customer Storefront (Bootstrap). **Code-complete + verified;
operator run pending.**
The platform's **fourth client surface and its FIRST PUBLIC one**: `apps/customer-web`
(`@effy/customer-web`, **Next.js 16.2.6** App Router on :3000). Every surface before it sits behind a
login and serves an Effy employee; this one is open to anyone, must be found by search engines, and
serves a person who has no account until they choose to make one.
- **Constitution amended → v1.7.0**: Principle IV's credential rule is now **per-audience**. The
  **customer** pool gains **email+password · email OTP · Google**, with **open self-registration**;
  **driver/shop/admin remain strictly passwordless EMAIL_OTP and admin-provisioned** ("no passwords"
  narrows to the platform's *internal* audiences, rather than being silently dropped). Linking a
  federated identity **requires a provider-asserted verified email** - linking on an unverified one is
  an account-takeover primitive, and that is written into the constitution as a prohibition.
- **SSR-first, guest-first**: `cacheComponents: true` (Next 16's Cache Components) makes PPR the
  rendering model, so public pages prerender into a **static shell** and the personalized header is a
  **server-rendered Suspense island** - personalization costs neither the cache nor the crawler. "Is
  this page still cacheable?" is now a **build error**, not a Lighthouse score three months late.
- **The Amplify quarantine (FR-006)**: `aws-amplify` lives **only** in `app/(auth)/`. Amplify's own
  docs put `Amplify.configure()` in the root layout - for a storefront that is exactly wrong (it lands
  in the shared chunk every page loads). Guests read session state **server-side** and download **zero
  bytes** of auth SDK - verified, not asserted.
- **Backend**: a new `apis/edge-api/customer` (customer authorizer) - `GET`/`PATCH /customer/v1/me`,
  record-backed identity + idempotent JIT upsert + the **barred-customer refusal** (a valid credential
  never overrides the record). Plus the **pre-sign-up account-linking Lambda**: without it, Google
  sign-in silently creates a *second* account and **there is no retroactive merge**.
- **Data**: one migration (`20260714120000_customer.sql`) - `public.customer`, keyed on `cognito_sub`
  (which **survives federated linking**, so one person keeps one record across all three routes).
- **The routing law (FR-028), binding on every later customer slice**: commerce (product · catalog ·
  search · cart · order · payment) → **hot path** (`core-api`); customer profile/account → **cold
  path**. Proven live against `core-api`'s `GET /v1/customer/ping`.
- **⚠ Two corrections made during implementation, both recorded in research**: (1) the **120 KB bundle
  budget was unreachable** - Next 16 + React 19's framework floor is ~136 KB with *zero* app code; the
  enforced budget is **160 KB** against a measured **148.5 KB**, and it still catches Amplify (proven
  by deliberately leaking it: 162.7 KB → build fails). (2) The **quarantine guard was initially wrong**
  - dependency-cruiser matches *direct* imports by default, so it reported clean while Amplify was on
  the home page via a component. Fixed with `reachable: true`; the lesson (*break a guard the way it
  will actually break*) is in research D11.
- Status: **code-complete** - workspace `pnpm typecheck` + `pnpm -r test` (**248 tests**) + `turbo
  build` green; **27 Playwright E2E** green (raw-HTML SSR, SEO, no-cloaking, auth-outage, deferred
  sign-in, open-redirect refusals); both gates green; `terraform validate` + `fmt` clean on all six
  roots; shellcheck clean.
  **Open (operator)**: **T050** (register the Google OAuth client - out-of-code), **T051** (`make apply
  ENV=dev`; *abort if any pool would be replaced*), **⚠ T052/T053** (the two **spikes** -
  `AliasExistsException` on first Google sign-in, and whether a never-had-a-password customer can set
  one; **both can change the design**), **T081** (commit the migration + `make db-up ENV=dev`),
  **T082** (`make edge-deploy SERVICE=customer ENV=dev`), **T090** (live SC sign-off).
  Spec/plan/artifacts: [specs/011-customer-storefront-web/](specs/011-customer-storefront-web/).
  Parity register: [docs/audiences/customer-capabilities.md](docs/audiences/customer-capabilities.md).

**010-domain-dns-foundation** - Platform Domain & Per-Environment Namespaces. **Code-complete;
operator run pending.**
Makes the platform authoritative for **`effyshopping.com`**, gives each environment a **delegated
child namespace**, moves the shared API onto **`edge-api.dev.effyshopping.com`**, and switches all four
Cognito pools to **branded sign-in email** (`no-reply@dev.effyshopping.com`). **Terraform only - zero
application code**, and the first slice since 002 with no SQL.
- **New root `infra/global/`** owns the parent zone. It is deliberately **not an environment**: env
  roots are destroyable (`make destroy ENV=dev` was used in the region relocation), and the apex must
  not be collateral. Each env root creates its own child zone **and its own `NS` delegation in the
  parent** - so destroy removes both together and no dangling delegation can be claimed.
- **Two new modules**: `dns-env-zone` (child zone + delegation + wildcard ACM cert, DNS-validated)
  and `ses-domain-identity` (SESv2 identity + DKIM/SPF/DMARC). Adding qa/staging is `env = "qa"`.
- **Additive cutover**: the raw `execute-api` URL stays alive (`disable_execute_api_endpoint` must
  remain `false`) and is published at `/effy/<env>/edge/api_default_endpoint`. The existing
  `api_endpoint` key keeps its name and gains a better **value** → every reader picks up the branded
  address with zero code edits.
- **Why the email half matters**: EMAIL_OTP is the **only** credential the platform issues, on all
  four pools. The built-in Cognito sender caps at ~50/day from a generic AWS address. Two alarms ship
  with it - an SES reputation breach *pauses sending*, which means **nobody can sign in at all**.
- **⚠ Ordering is load-bearing**: `make global-apply` → **repoint GoDaddy** → `dig` to confirm →
  `make apply ENV=dev` → `make mail-verify` → flip `ses_sender_enabled = true` → apply again. ACM
  validation and SES DKIM both need *public resolution*, so an early apply blocks 45 min and fails.
  Cognito additionally **rejects an unverified SES identity**, which is why the pool switch is its
  own stage.
- Status: **code-complete** - `terraform validate` green on all roots, `fmt` clean, shellcheck clean.
  **Open (operator)**: T016–T018 (global apply, GoDaddy repoint, dev apply), T022/T025 (custom domain
  + re-read the two `.env` files), T026/T029/T032 (SES production access, pool switch, live mail),
  T033/T034 (plan-only proofs), T040/T041 (sign-off + commit).
  Spec/plan/artifacts: [specs/010-domain-dns-foundation/](specs/010-domain-dns-foundation/).

**009-shop-management** - Back-Office Shop Management. **Code-complete + verified; operator run pending.**
The platform's shop-management capability in the **back-office** console: create shops, govern their
lifecycle (active/suspended/disabled), and manage the people at each shop - provisioning shop users
as passwordless **shop-pool** Cognito accounts + the platform record, kept consistent. It makes shop
and shop-user existence **product data** and so **completes 007's deferred live sign-off** (SC-005b,
SC-012 → this slice's SC-007/SC-008).
- **Backend (cold path)**: a new `shops/` slice in **`apis/edge-api/admin`** (back-office authorizer)
  - `/admin/v1/shops...` (list/detail/audit + create/update/status/delete + roster create/update).
  Server-side Cognito Admin provisioning of shop-pool users follows 006's Cognito-first→DB idempotent
  pattern (IAM scoped to the shop pool ARN; an authorized provisioning write, **not** cross-pool
  auth - Principle IV holds, research R3). Two authz gates from the `admin.staff` record: read = any
  active staff (incl. `csa`); mutate = `admin`/`manager` (A1).
- **Data**: one forward-only migration (`20260710060000_shop_management.sql`) - `public.shop` gains a
  3-value `status` (replacing 007's `is_active`) + `contact_phone`/`notes`; new general
  **`admin.audit_log`**. The **007 shop manager gate was reconciled** to `status = 'active'` in
  lockstep with its tests (research R2).
- **Frontend**: a `features/shops/` slice in `apps/back-office` on the shared foundation; CRUD
  primitives the design-system lacked (`table`/`dialog`/`alert-dialog`/`select`/`badge`) + a generic
  `DataTable` in `@effy/web-kit/console` were added **to the packages** (Principle II); management
  DTOs added to `@effy/shared-types`; `api-client` gained `post`/`patch`/`delete`.
- Status: **code-complete** - full workspace `pnpm typecheck` + `pnpm -r test` (**184 tests**:
  edge-shared 26, edge-admin 31 [+24 new `shops`], edge-shop 39, web-kit 38, back-office 21,
  shop-web 29) + `turbo build` all green; secret/PII sweep clean. **Open (operator)**: **T067**
  (`make apply ENV=dev` - Cognito IAM + `SHOP_USER_POOL_ID`), **T068** (commit migration + `make
  db-up ENV=dev`), **T069** (`make edge-deploy SERVICE=admin` + `SERVICE=shop ENV=dev`), **T070**
  (live SC-001…SC-015 incl. 007 sign-off closure), **T071** (parity-doc + sign-off).
  Spec/plan/artifacts: [specs/009-shop-management/](specs/009-shop-management/).

**007-shop-web** - Shop Web Foundation (Bootstrap). **Code-complete + verified; operator run pending.**
The platform's **second web surface**: `apps/shop-web` (`@effy/shop-web`, Vite + React 19 SPA on
:5174), the shop operator console. Same stack as the back-office console, **shop** Cognito pool,
and the shop audience's **first RBAC model**.
- **Constitution amended → v1.5.0**: Principle IV generalized from "the admin pool defines RBAC
  groups" to "pools MAY define RBAC groups"; the **shop pool gains `shop_manager` / `shop_staff`**.
  The claim is the *origin* of role assignment; the platform record is *authoritative for the access
  decision*.
- **Shared-foundation extraction** (the slice's core work, Principle II): the reusable half of the
  back-office console moved into packages - **`@effy/design-system/ui`** (the platform's one set of
  13 shadcn primitives + `use-mobile`) and a new **`@effy/web-kit`** (`.` = config · Amplify ·
  EMAIL_OTP flow · session guard · query client · telemetry · client store; `./console` = the SPA
  chrome: `ConsoleShell` / sidebar / header / user menu / `NavList` / `OtpSignInCard` / `ErrorState`,
  all generic over the surface's role union). `back-office` was refactored onto both and stayed
  **20/20 green**. **`@effy/api-client` needed no change at all** - the cleanest evidence the
  foundation was already audience-neutral (SC-009).
- **Data**: the platform's **first `public`-schema tables** - `shop`, `shop_staff`, `shop_role`,
  `shop_staff_role` (migration `20260710050004`). `shop_staff.email` and `.shop_id` are nullable
  by design; **status and shop assignment are platform-owned and never written from token data**.
  **No shop-creation path ships** (FR-019, revised 2026-07-10): no interface, no command, no seed
  file. `public.shop` is created empty and stays empty until **back-office shop management** - the
  **next slice** - fills it, so no shop row ever exists that the product did not create.
- **Backend** (`apis/edge-api/shop`, restructured to nested domains `staff/` + `status/`):
  `GET /shop/v1/me` (record-backed identity read + idempotent JIT upsert) and
  `GET /shop/v1/manager-ping` (**gate = role AND status AND shop scope**, one SQL predicate,
  fail-closed, uniform 403 that never discloses which term failed).
- **Parity**: [docs/audiences/shop-capabilities.md](docs/audiences/shop-capabilities.md) is the
  single register binding `shop-web` ↔ `shop-mobile`; the mobile column is **outstanding by design**
  (building it is its own slice).
- Spec/plan/artifacts: [specs/007-shop-web/](specs/007-shop-web/).
- **Verification**: `scripts/` holds the three checks that cannot honestly be unit-tested -
  `make shop-verify-isolation` (SC-004, gateway authorizers), `make shop-verify-gate` (SC-005/005a,
  a SQL join), `make shop-token-claims` (research R6).
- Status: **code-complete** - `pnpm typecheck` + `pnpm test` green across the workspace (**159
  tests**: edge-shared 26, edge-admin 7, edge-shop 39, web-kit 38, back-office 20, shop-web 29);
  `terraform validate` + `fmt` clean; shellcheck clean; secret/PII sweep clean. **Open (operator)**:
  **T009** (`make apply ENV=dev` - 2 Cognito groups + the `:5174` CORS origin; *abort if the pool
  would be replaced*), **T012** (commit the migration, then `make db-up ENV=dev`), **T034**
  (provision three shop accounts in Cognito + sign in), **T041** (`make edge-deploy SERVICE=shop
  ENV=dev`), **T045** (`make shop-verify-isolation` - expect `200 200 401 401`), **T054**/**T060**
  (`make shop-verify-gate` - the gate's negative half), **T068** (`make shop-token-claims` → settle
  research R6), **T070** (partial SC sign-off).
  Runbook: [quickstart](specs/007-shop-web/quickstart.md).
- **Sign-off is partial by design.** **SC-005b** (a manager *served* at an active shop; refused once
  it is deactivated) and **SC-012** (a *disabled* operator refused) need shop data only the
  back-office shop-management slice can create. All three gate terms are implemented + unit-tested
  here; the role and shop-scope terms are additionally proven **live** (an unassigned
  `shop_manager` is refused despite a valid claim - FR-021 in one line).
- **Raised, not fixed**: `/admin/v1/me` (005) resolves email as `claim("username") ?? sub` and may be
  storing UUIDs in `admin.staff.email`. Recorded at the tail of
  [specs/005-back-office-web/plan.md](specs/005-back-office-web/plan.md); 007 deliberately does not
  inherit the pattern (research R6).

**006-first-admin-bootstrap** - First Admin Bootstrap (Operator Break-Glass). **Code-complete +
verified; operator run pending.**
An **operator-run Go CLI** (+ `make create-first-admin EMAIL=… NAME=… ENV=dev`) that establishes the
**first back-office super-admin** out-of-band - **no API, no UI** (breaks the chicken-and-egg: the
console needs an admin, and privileged audiences forbid self-signup). It does two consistent writes:
`AdminCreateUser` **with no password** (→ `CONFIRMED`, `SUPPRESS` invite, `email_verified`) +
`AdminAddUserToGroup('admin')` in the back-office pool (001), and an idempotent upsert of
`admin.staff`(active)/`admin.staff_role('admin')` keyed on the returned **`sub`** (the 005 gate's
join key). Idempotent / break-glass. Adds one migration (`admin.staff.name`). Lives in
`apis/core-api` (`cmd/create-first-admin` + `internal/adminbootstrap`) - **reuses** its already-wired
Cognito SDK + pgx, **zero new deps**.
- Spec/plan/artifacts: [specs/006-first-admin-bootstrap/](specs/006-first-admin-bootstrap/).
- Status: **code-complete** - build/vet/gofmt clean, `make core-test` green (adminbootstrap unit
  tests + the 004 suite), hygiene clean, no new API/UI surface. **Open (operator)**: **T009** (`make
  db-up ENV=dev` + `make create-first-admin …` → sign in), **T013** (re-run/break-glass/bad-input),
  **T017** (SC-001…SC-006 sign-off + commit). *Not committed yet.* `db-up` needs the migration
  committed first (003 commit-guard).

**004-backend-bootstrap - A3 cold-path decomposition** (**implemented + live in dev**). The cost-optimized path is now a family of **independently deployable domain services
behind ONE shared HTTP API**, and the backends live under **`apis/`**:
- `apis/core-api` (hot path - Go, local Docker only) + `apis/edge-api/{shared,admin,shop}`. The
  shared library graduated to **`@effy/edge-shared`** (Principle II single-source); `admin`
  (back-office pool) and `shop` (shop pool) each **attach to a Terraform-owned shared HTTP API**
  (`infra/envs/dev/edge-gateway.tf`) via `provider.httpApi.id` and reference the four per-pool JWT
  authorizers **by id** from SSM (`/effy/<env>/edge/{http_api_id,api_endpoint,authorizer/*}`). Path
  scheme **`/<service>/v1/...`** (e.g. `/admin/v1/me`, `/shop/v2/status`). Adding a service = a new
  `apis/edge-api/<name>/` that attaches to the gateway - deploy-independent.
- Spec + plan revised **in place** (amendment **A3**, research **Part F**, `contracts/shared-gateway.contract.md`);
  tasks **Phase 9 (T049–T059)**. Status: **deployed to dev** - gateway applied, `admin`+`shop`
  live, old `effy-edge-api` stack removed. `turbo` **14/14**, core-api Go build+tests, `terraform
  validate`, hygiene sweep - all green. Committed (`aacd7c5`).

**005-back-office-web** - Back-Office Web Foundation (Bootstrap). **Phases 1–8 + Amendment D1
(dashboard shell) + Amendment D2 (neutral theme) implemented; reconciled to A3.
Live SC sign-off (T046) pending; not yet committed.**
The platform's **first web surface**: the internal `back-office` admin console (Vite + React 19
SPA) + the **first shared web packages** (`@effy/design-system`, `@effy/shared-types`,
`@effy/api-client`). Passwordless **EMAIL_OTP** (Amplify v6) → session-guarded shell → record-backed
identity read → **backend-authoritative** admin gate decided from the DB record (status + role).
Adds the platform's **own** back-office staff/RBAC system of record (`admin.staff`/`role`/`staff_role`
- the first real tables + first `db-up`) so RBAC does not rely solely on Cognito.
- Constitution amended: **v1.3.1** (Node 22) + **v1.4.0** (TanStack Store locked; Zustand removed).
- Post-A3: its `edge-api` work lives in **`apis/edge-api/admin/`**; the console calls
  **`/admin/v1/me`** + **`/admin/v1/admin-ping`** against the shared gateway
  (`VITE_API_BASE_URL` = `/effy/dev/edge/api_endpoint`).
- **Amendment D1 - default dashboard shell** (spec FR-023 / US1 / SC-013): the authenticated
  shell is a shadcn **`sidebar-07`** dashboard layout; sidebar tokens in `@effy/design-system`,
  collapse bit in `ui-store.sidebarOpen` (controlled - no cookie). **Presentation-only** (no
  backend/data/auth change). Built + verified; no operator/cloud step.
  **⚠ Relocated by 007**: the chrome no longer lives in `apps/back-office/src/components/layout/`
  and the primitives no longer live in `components/ui/`. `routes/app.tsx` now renders
  **`<ConsoleShell>` from `@effy/web-kit/console`**, fed this surface's brand + nav config; the
  primitives are **`@effy/design-system/ui`**. Only `components/layout/nav.ts` remains app-local.
- **T058 done** - the shell (SC-013/SC-006) is **visually verified** via a seeded-session
  screenshot harness (light/dark × admin/manager × expanded/collapsed): dashboard layout,
  icon-rail collapse with reflow, role-aware nav (manager loses the Admin item), footer identity,
  on-brand jade in both appearances. Harness removed after capture.
- **Amendment D2 - neutral theme** (FR-024, SC-014): **built + verified.** Surfaces rebased to
  neutral in `@effy/design-system` `tokens.css` (shadcn `sidebar-07` neutral base); **Jade
  `#0FB57E` kept as the single accent** - primary/ring/brand mark only (dark-on-emerald foreground
  for WCAG contrast); the green sign-in-bg / sidebar / hover blends are gone, light **and** dark.
  **No constitution amendment** (Jade is an emerald shade - Principle V holds; governance in plan
  § Amendment D2). App vitest green (+2 token guard), typecheck/build clean; **visually verified**
  via the screenshot harness (neutral surfaces + emerald accent light/dark). Presentation-only,
  design-system-scoped.
  - **⚠ Reverted (2026-07-15)**: D2's responsive-scaling half (FR-025/SC-015 - the fluid
    `clamp()` root-font-size in `design-system/scale.css` + the `max-w-[1800px]` content cap in
    `ConsoleShell`) was **removed across all three web surfaces** by request. Sizing is now the
    **shadcn/Tailwind default** (16px root, full-width content) everywhere; `scale.css` and its
    export are deleted. Neutral theme + Jade accent are unaffected.
- Open: **T046** - the LIVE SC-001…SC-013 sign-off (real OTP sign-in, live proving reads/denials,
  disabled-staff denial) is **operator-run** and gated on the still-open cloud steps **T022/T029/T038**
  (`make db-up ENV=dev` - migration `3407603` is committed so this is unblocked - then `make
  edge-deploy SERVICE=admin ENV=dev`, provisioned admin/manager/role-less accounts, an OTP inbox).
  Runbook: [quickstart](specs/005-back-office-web/quickstart.md). Everything code-verifiable is green.
- Doc reconciliation (2026-07-08): plan/tasks/research/data-model/contracts corrected to the A3
  reality (`apis/edge-api/admin`, `/admin/v1/*` paths, gateway-owned CORS, `make edge-deploy
  SERVICE=admin`) - closes the Governance drift the analyze pass flagged.

**Previous slices** (docs in `specs/<slice>/`):
- **001-infra-foundation** (four Cognito pools, EMAIL_OTP, state backbone, Makefile):
  **applied & verified in dev**. Open: operator OTP sign-in test (T023), sign-off (T035).
- **002-dev-database** (`effy-dev-db` - t4g.micro/20GB gp3, all paid options off ≈$22/mo,
  `/effy/dev/db/*` contract): **applied; posture verified live** (12/12 cost-posture rows).
  Open: operator allowlist apply + contract connect test (T008/T009), lever preview (T014),
  sign-off (T017; billing check due early Sept 2026).
- **003-db-migrations** (Goose workflow - `db/migrations/`, SQL-only timestamped files,
  Makefile `db-new`/`db-status`/`db-up`/`db-down`, DSN composed at invocation from the 002
  contract, forward-only with dev-only single-step down; proving migration = `admin` schema
  shell): **implemented; guards + hygiene verified; `make lint` green**. Open (operator
  sitting per [quickstart.md](specs/003-db-migrations/quickstart.md)): FIRST the pending
  002 allowlist apply (`make apply ENV=dev`), then commit the migration files, then
  T007-finish/T008 (db-status + first db-up), T010, T012, T015.
