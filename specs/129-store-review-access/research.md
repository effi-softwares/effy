# Research: Store Reviewer Access

Read 2026-12-09 against the code. Each decision names what was chosen, why, and what was rejected. R0 lists the spec
corrections these findings forced (made in spec.md in the same pass).

## R0 - Spec corrections

| Spec text before | Now | Why |
|---|---|---|
| US1-5: an emailed code still works for a review driver while review access is on | While access is on a review driver signs in **with its code only** (no code is emailed); while it is off the account **cannot be used at all** | One state per account in the auth trigger (R1). Emailing on every reviewer sign-in would fill the operator's inbox and spend the account's send budget, after which every sign-in would fail |
| FR-015: record the approximate origin of each code sign-in | Record the account, the time and the app | Cognito gives a trigger no IP address without advanced security (a paid tier); nothing else knows the sign-in began with the code (R2) |
| FR-022: fixed codes the review notes list | Each parcel's code is shown in the app; the notes say to type it or mark the parcel by hand | Package and bag codes are unique for ever (`shop_fulfillment_package_code_uq`, `package_parcel_code_uq`), so a new set cannot reuse codes (R11) |
| FR-026: demo photos deleted when the set is replaced | Deleted at most 7 days after they were taken | Hand-over and label records are append-only; the photo purge (122) is the one place that deletes proof photos (R10) |
| FR-034: delivered order "with proof of delivery"; one "on its way" | One delivered order, one **packed and waiting** ("Scheduled"), one cancelled | "On the way" needs a live round with a driver, and that driver would be a review driver whose screen then fills with it. "Scheduled" comes from the package alone (R12) |
| FR-036: review points never expire while marked | The daily top-up restores the balance; review points appear in no report | A credit must carry an expiry (`points_entry_sign_ck`); the top-up makes the expiry irrelevant (R13) |

## R1 - The review driver code, in the existing custom challenge

**Decision.** The fixed code is checked by the same Cognito triggers as every code (035, 124), driver pool only. A
**review grant** is mirrored into 035's DynamoDB table (the triggers have 5 s and no Postgres), one item per marked
review driver: `pk = review#<userPoolId>#<sub>`, `windowStart = 0`, `digest` (HMAC-SHA256 of `review:<code>` under the
OTP HMAC key), `expiresAt` (review access's end, epoch seconds; 0 while off or with no code). In `CreateAuthChallenge`,
after 124's ticket check:

- item absent → an ordinary driver: today's emailed code;
- item present, `expiresAt > now`, digest set, under the limits → **review mode**: no email, `privateChallengeParameters
  = { mode: "review", digest, expiresAt }`;
- item present otherwise (off, ended, no code, over the limits) → a closed envelope (empty digest, no email). The answer
  can never match; the screen is the same as a wrong code.

`VerifyAuthChallengeResponse` in review mode compares `digestCode("review:" + answer)` in constant time and checks
`now <= expiresAt` again. 035's three attempts per session stand.

**Limits.** A reusable six-digit code needs its own budget, because 035's (20 sends an hour) would allow 60 guesses an
hour. Review sessions are counted per account under `review-tries#<pool>#<sub>`: at most **6 an hour and 24 a day**
(18 and 72 guesses). Over 30 days that is at most about 2,200 guesses, a 0.2% chance of finding a code that reaches only
demo work. Each refusal emits `review_code_limited`, with an alarm.

**Writer.** The grant is written only by `@effy/edge-shared/review` `grants.ts` (R3), whenever review access, a mark or a
code changes, from the digest kept in Postgres (`review_driver_code.digest`), so turning access back on re-mirrors
without a new code. The trigger never writes the grant.

**Rejected.** A password on two driver accounts (Principle IV forbids passwords on internal audiences; a reusable code
in the existing code screen needs no app change). Cognito's managed EMAIL_OTP (replaced by 035). A second app client for
reviewers (a second Amplify configuration in the app). Checking review access from Postgres in the trigger (no
Postgres in a trigger, by 035's rule).

## R2 - Recording each code sign-in

**Decision.** On a correct review-mode answer, `VerifyAuthChallengeResponse` writes `pk = review-use#<pool>#<sub>`,
`windowStart = <epoch seconds>`, `client = <app client id>`, with a 90-day TTL. The write follows the compare, so it
reveals only what the success already reveals. A failed write never fails the sign-in (`review_use_unrecorded`
metric). The page reads them with a Query on the partition key, newest first.

**Rejected.** The post-authentication trigger (it cannot tell how the sign-in was answered). The driver service on the
first request (it does not know how the token began). The IP address (Cognito gives none without advanced security).

## R3 - Review access: one row, state derived

**Decision.** `review_access` holds one row (`id = 1`): `ends_at` (NULL when off), who turned it on and when. On is
`ends_at > now()`, computed by `public.review_access_on()` and never stored, so the end needs no job. Every change
appends a `review_access_change` row (append-only). Turning on needs an end at most 30 days ahead; an Administrator
only (`admin` group, checked against the staff record, 119). Each change rewrites the four grants (R1) in the same
request after commit; a failed mirror is retried by the 5-minute upkeep (R16), which also compares every grant with
Postgres.

**Rejected.** A boolean plus an expiry job (an ended switch would stay on until the job ran). Per-store switches (the
spec asks for one).

## R4 - Ending sessions

**Decision.** `requireDriver` (driver service) refuses a **review driver while review access is off** with the existing
`signed_out` kind, so a 401 ends the session at the next request; switching off is immediate. Replacing a code or
unmarking a driver also calls 124's `endDriverSessions` (Cognito global sign-out plus `driver.signed_out_before`), so a
session that began with the old code ends at once.

**Rejected.** Waiting for tokens to lapse (refresh tokens last 30 days).

## R5 - The four approved addresses

**Decision.** `REVIEW_ACCOUNTS` in `@effy/shared-types/review-access.ts`: four slots (`apple-customer`,
`google-customer`, `apple-driver`, `google-driver`), each with its address, audience and store. Marking looks up the
account by that exact address (case-insensitive: both columns are `citext`) in its own audience; there is no free-text
input. `review_account` holds the marks (one row per slot, unique per account). A guard
(`review-addresses.guard.test.ts`) fails any of the four addresses outside that file, the store texts and this spec
folder, and fails any other `hello+…@` address anywhere.

## R6 - A review order has no packages

**Decision.** `order.review` (`NULL` | `order` | `history` | `demo_work`) is set once, when the order row is created,
from the customer's mark; nothing updates it (a trigger refuses a change). For `review = 'order'`:

- **Checkout** (`commerce`): the intent uses points for the whole total whatever the client chose. Short of points →
  409 `review_points_only`, nothing written. The window is judged (`judgeWindow`) but **not held**. Stock is not held.
  The promotions are recorded on the order, but no use is held.
- **Finalize** (`finalizeSucceeded`): a review order takes a short branch. It is marked paid, the delivery type is
  recorded, the held points are spent, the receipt and the customer's `order_paid` push go out (to the review
  account), and the cart is emptied. It gets **no** `shop_fulfillment`, bags, slot booking, stock movement, shop
  notification or promotion use.
- **The customer sees it** as stage `confirmed` (no packages: `orderStageOf([])`), with its receipt.
- **After 24 hours** the upkeep cancels it through the refund service's `cancel` (system actor `review_upkeep`): a full
  refund, all of it points, returned by `returnForRefund`. The customer sees an ordinary cancellation.

No package means none of the readers keyed on packages (shop queue, pick lists, planner, driver app, hub, labels,
stock, window room) can see it, without any change to them.

**Rejected.** Ordinary packages hidden by filters in every package reader (dozens of readers, any missed one reaches a
real shop). Asking reviewers to stop at checkout (operator decision 2).

## R7 - Keeping review orders and demo work out of real readers

**Decision.** Two predicates in `@effy/edge-shared/review` `sql.ts`, the only place either is written:

- `realOrderSql(o)` → `o.review IS NULL`: for every reader of orders as **business** (money and sales reports, shop
  Insights rollups, back-office order lists, search, customers, overview counts, promotion statistics, points reports,
  message audiences);
- `realPackageSql(sf)` → the package's shop is not the demo shop: for every reader of **packages as work** (planner,
  dispatch, hub, exceptions, hand-over reports, back-office order packages, driver release).

`review.guard.test.ts` holds a named list of those modules (from the reader survey below) and fails any listed file
whose SQL reads `public."order"` / `shop_fulfillment` without the predicate, or a `review-exempt: <reason>` comment (the
`availability-exempt` pattern). `review.container.test.ts` seeds a review order, history and a demo set, and asserts that
each listed read leaves them out (SC-004).

**Reader survey (2026-12-09).** `orders`: `customers/repository`, `orders/repository`, `orders/assignments`,
`reports/money`, `activity/points`, `housekeeping/activity`, `delivery-details/service`. `admin`: `messages/service`,
`promotions/promotion-extras`. `fleet`: `drivers/sql`, `planner/{sql,repository,service,release}`,
`dispatch/{sql,windows}`, `exceptions/sql`, `deliverydays/repository`, `sequence/sql`, `hub/repository`, `overview`,
`reports`. `shop`: `insights/{repository,reconcile,rollup,stock}` (a review order's items name real shops, and the
insights trigger marks them dirty), `today/*`, `orders/repository`. `customer`: closure (an open demo-work order must
never be named to the customer, R10). `notifications`: points expiry notices.

## R8 - The demo shop, hidden

**Decision.** `shop.is_demo` (at most one: a unique partial index). Its products are written with **Effy's hold**
(`status = 'unavailable'`, 102), so `product_held_not_active_ck` and the one availability rule keep them off sale for
everyone, review customers included, with no storefront change. Stock is untracked. No shop staff accounts. Back-office
shop lists label it "Demo - hidden". Real orders cannot contain its products, so it can never receive one.

## R9 - The demo postcode, for review customers only

**Decision.** `delivery_zone_postcode.review_only` (default false). `public.coverage_for_postcode(p_postcode,
p_review boolean DEFAULT false)`: a `review_only` row answers `effy` only when `p_review`; otherwise the function
answers `none` (reason `unknown_postcode`), whatever the courier settings, exactly like a postcode nobody delivers to.
`coverageForPostcode(q, postcode, { review })` is the one TS reader; the quote, checkout and the customer's address
list pass `review` from the customer's mark; every staff caller passes nothing. `coverage.guard.test.ts` is unchanged:
no new reader of the table. The operator chooses the postcode at seed time (R20); the advice is a well-formed postcode
no real address uses.

## R10 - Demo work for review drivers

**Decision.** `@effy/edge-shared/review` `demo-work.ts` builds one **demo set** per review driver, and it is the only
writer of one:

- **Orders:** three demo orders (`review = 'demo_work'`), owned by the **same store's review customer** (an order needs a
  customer, and no fifth address may exist, FR-007). Paid, Effy, promise `day` for today, no slot booking (no window
  room taken), recipient names "Demo recipient 1-3" at demo addresses on the demo postcode, items from the demo shop
  (untracked). Not created through checkout or finalize, so no receipt, no push and no stock.
- **Packages:** `shop_fulfillment` at the demo shop, `ready_for_pickup`; bag 1 by `createFirstParcels`, a second bag on
  one package by the parcel writer (096); one package chilled.
- **Rounds:** a collection round (demo shop → hub) and a delivery round (hub → the three drops), both assigned to the
  review driver at once, through the planner's own round writer (`commitWave`, fleet). 093's sequence gates make the
  driver finish collecting, check in and load before delivering, as for real work.
- **Open at any hour.** `round_opens_at` stays the one derivation. Each upkeep pass keeps an unfinished demo collection
  round's `deadline_at` at `now + planning_lead_min` and a delivery round's `window_start_at` at its creation time and
  `deadline_at` at `now + 2 h`, never earlier than before. A demo round is therefore always open and never late.
- **Finished** = every round of the set completed (each parcel delivered or returned to the hub). The next pass (within
  5 minutes) builds a new set. A set untouched for 12 hours, or reset by an Administrator, has its rounds cancelled, and
  a new one is built.
- **Real work never mixes:** the planner gathers no package of the demo shop (`realPackageSql`), takes no review driver
  as a candidate, and never releases a demo round. Review drivers are given no clearances.
- **Nothing is deleted.** The orders and records stay (hand-over and label records are append-only), flagged and hidden.
  Proof photos on demo-work orders are removed by 122's photo purge after **7 days** (one more condition in
  `removeOldPhotos`, beside the 180 days for erased customers).
- **The review customer never sees them:** the customer order list and order page, closure checks and `notify()` leave
  out `demo_work` orders (one rule each). `notify()` records a customer notification about one as `skipped`.

**Rejected.** Letting the planner plan demo packages (it would need a "review drivers only" rule in assignment, release,
opening and lateness). A change to `round_opens_at` (every real reader would then know about demo work). A separate
customer record for demo recipients (it needs an email address, and FR-007 allows no other).

## R11 - Scanning without labels

**Decision.** No change. The driver app shows each package's code and allows a hand-over without scanning (091); the
notes say so. Codes are unique, so they cannot be fixed in the notes.

## R12 - Review customers' order history

**Decision.** Three `review = 'history'` orders per review customer, built by `demo-work.ts`'s `history` part with demo
shop items, Effy delivery to the saved demo address:

- **Delivered**: its package `delivered`, with an arrival a few days ago → stage `delivered`, with a receipt.
- **Scheduled**: its package `collected` → stage `scheduled` ("Packed and waiting for its delivery time").
- **Cancelled**: placed paid with points, then cancelled through the refund service → points returned, shown cancelled.

The daily upkeep and an Administrator's reset rebuild any that is missing or changed, and restore the saved demo
address. History packages are at the demo shop, so `realPackageSql` hides them from every real reader.

## R13 - Points top-up

**Decision.** A new ledger reason, `review_top_up` (kind `auto_credit`, author `system`, flow `review_upkeep`), written
by the points ledger (`credit`, 074's one writer), with a daily `dedupe_key`. Each day, and when access is turned on, a
review customer below **100,000 points** (A$1,000 at today's 1 c a point; `REVIEW_POINTS_TARGET`) is credited the
difference. Points reports and the liability figure read `realCustomerSql(c)` (not a review account), from `sql.ts`.

## R14 - What review accounts are sent

**Decision.** A review order is sent its receipt and `order_paid` push, as a real order is (to the approved inbox and the
reviewer's phone). A demo-work order sends the customer nothing (R10). Review drivers get every driver push. Back-office
messages (112, 115) leave review accounts out of every audience count and send (`realCustomerSql` / not a review
driver).

## R15 - Analytics

**Decision.** No app change. Events carry only the subject id, so the operator adds the four review subs to PostHog's
"internal and test users" filter (quickstart). Recorded as an operator step, not a contract.

## R16 - Where the routes and the upkeep live

**Decision.** Service: `fleet-review` (a new stack from `fleet`'s source, `serverless.review.yml`, like `fleet-phones`),
on the **staff** gateway, because the audience is back-office and the domain is drivers' work plus the review accounts
that work is for. It has 9 routes (staff 233 → **242/300**: past the 75% warning since 112, still under the capacity test's 270;
confirm the live figure with `make gateway-usage ENV=dev` first) and two schedules:

- `reviewUpkeep` every 5 minutes: build or refresh demo sets, keep demo rounds open, cancel review orders older than 24 h,
  compare the grants with Postgres;
- the same function daily at 03:00 Effy time (`cron` in UTC from `OPERATING_TZ` at build): points top-up, history and
  saved addresses.

The stack's role is granted: the OTP table (`PutItem`, `DeleteItem`, `GetItem`, `Query`) and the OTP HMAC secret (to
make the digest); the driver pool's `AdminUserGlobalSignOut` (R4); the payment secret, because the refund service
cancels review orders (money logic lives once). Demo photos are deleted by 122's purge in `customer`, not here.

**Rejected.** `admin` (no driver tooling; its stacks are near their resource limit). `orders` (cancellation is a small
part; demo work is fleet's). A third route-less worker (the upkeep is one function either way).

## R17 - The back-office page

**Decision.** Settings › **Review access** (`/settings/review-access`), visible to every back-office role and changeable
by Administrators. One page: a status block with the end date and the 3-day warning; the four accounts as a
`StaticTable` (slot, address, account, readiness ticks, actions: Mark/Unmark, Set code, Reset); recent code sign-ins
(`StaticTable`, last 50); recent review orders (`StaticTable`, last 50). The log is the activity drawer (104) over
`review_access_change`. A tour (107) with words in `tours.ts`; a skeleton in the page's shape; live kind `review`
(071), announced after every change and every upkeep pass that changed something. Dialogs: turn on (date, max 30
days), turn off, set code (shows the code once, with a copy button), unmark, reset. Shadcn as-is, one control size.

## R18 - Store texts

**Decision.** Four files in `docs/store-submission/review/`: `customer-apple.md`, `customer-google.md`,
`driver-apple.md`, `driver-google.md`, each in two parts: the text to paste, and a note for the operator. A check
(`scripts/check-review-texts.mjs`, run in CI and by `make store-texts`) fails an Apple text over 4,000 bytes, any
password- or code-shaped run of six digits, and any address but that store's own review account. The submission
checklist (`before-submitting.md`) gains the lines of FR-040; `review-notes.md` points to the new files.

## R19 - Constitution v4.4.0 (MINOR)

**Decision.** Drafted in this plan, awaiting the operator's approval (as 124's v4.1.0 was):

1. **Principle IV**: a second bounded exception for the driver audience - two review driver accounts may sign in with a
   reusable six-digit code, only while review access is on and before its end (at most 30 days), only for the two
   marked accounts, every use recorded, limited on the server, the code never readable, and the email code unaffected
   for every other driver.
2. **Real-world identifiers**: the four review plus-addresses are approved for those four accounts only, and are not a
   licence for any other.

## R20 - Seeding production

**Decision.** `make review-seed ENV=<env> POSTCODE=<four digits>`, operator-run, refuses without a postcode (fail
loudly): creates the demo shop, its demo products (held, untracked, one chilled), and the `review_only` demo postcode
in no group. Idempotent. The accounts are created the ordinary way (US5), never by the seed.

## As built (2026-12-09) - what the implementation changed or found

- **R1**: as planned. The closed state is kept in the session as `r0`, so a retry never falls through to an emailed code.
- **R3**: the end-date query typed its one parameter two ways and refused every date - found by the container test, fixed
  (`$1::text`).
- **R6 / T053**: both customer apps follow a points-only answer whatever the shopper chose, so a review order needs no app
  change. Neither shows an unknown 409's words (both fall back to their generic message), so `review_points_only`'s sentence is
  a safety net; the store texts tell the reviewer to pay with points, and 100,000 points cover any basket.
- **R6**: `order.review` is fixed by a guard (`review.guard.test.ts`: no UPDATE sets it), not a trigger - the platform keeps
  triggers to analytics (`shop/src/db/triggers.guard.test.ts`).
- **R10 / T041**: `commitWave` is reused as it is (trigger `schedule`, no person). A package can have only one open
  assignment (`round_package_open_uq`), so the delivery round cannot be made with the collection round: it is committed once
  every parcel is picked up. To keep that wait short **the upkeep runs every minute** (was five), claiming its row for 50 s; the
  daily part runs on the first pass after 03:00 on Effy's clock (no second schedule). Demo deliveries carry the day only: a
  window needs a slot (`order_package_delivery_window_ck`), and demo work takes no window's room. The driver's drop is gated
  by the round being open, not by the window, so this costs nothing.
- **R10**: the planner's driver pushes (run open, opening soon) are left on for review drivers - they are part of the app the
  reviewer sees; overdue never fires because the due time is kept ahead. `UNWORKABLE_ROUNDS` and `PLANNED_COLLECTION_ROUNDS`
  skip review drivers, or the planner would take demo work back from a review driver who has not started a shift.
- **R10**: `notify()` writes **nothing** (not `skipped`) for a customer notification whose subject is a demo-work order.
- **R10**: the demo shop's products are made by the upkeep through `insertProduct` (Effy's drafts, never on sale), not by the
  seed: the seed is SQL and `insertProduct` is the one product writer. `make review-seed` makes the shop and the postcode.
- **R12**: the prepared "cancelled" order is paid in points through the ledger (`hold` + `spendHeld`) and cancelled through the
  refund service, so the customer reads "Used on" and "Returned from" like any order.
- **R16**: live kind **`reviewers`** (`review` was already product review's).
- **Pre-existing failures seen while testing** (not 129): `fleet` `driver-told.container` (a "redelivered" decision needs a
  delivery time still to come in its fixture), `orders` `status.container` S4 (a dash in a status sentence), `shared`
  `consignment.container` P6, `shopper-handler.container` (a role left by an earlier run), `change-map.guard` (125's avatar
  route), `package-status.guard` (099); `commerce` 094 promotions test is timing-flaky (passes on a re-run).
