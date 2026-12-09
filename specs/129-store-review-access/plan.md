# Implementation Plan: Store Reviewer Access

**Branch**: `129-store-review-access` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/129-store-review-access/spec.md` (corrected by research R0)

## Summary

Four review accounts (a customer and a driver per store, at the four approved plus-addresses) are marked in a new
back-office page, Settings › Review access, which also holds one switch with an end date (at most 30 days; on =
`ends_at > now()`, so it ends by itself).

- **Review drivers** sign in with a reusable six-digit code in the existing Cognito custom challenge. A grant mirrored
  into 035's DynamoDB table tells the trigger which accounts are review drivers and until when. No email is sent; the
  account has its own try limits; every use is recorded. While access is off, the driver service treats review drivers as
  signed out.
- **Demo work**: a 5-minute upkeep builds a demo set per review driver at a hidden demo shop: three orders, a chilled
  parcel and a two-bag parcel, a collection round and a delivery round through the planner's own writer. It keeps them
  open at any hour by moving their due times ahead, and replaces a set when it is finished, idle or reset. The planner
  ignores the demo shop and review drivers.
- **Review customers** check out with points only. A review order gets **no packages**, so no shop, driver, stock, window
  or label reader can see it. It is cancelled after 24 hours with the points returned. Prepared history orders at the
  demo shop and a daily points top-up give a reviewer something to look at.
- **Two predicates**, `realOrderSql` and `realPackageSql`, keep review data out of every business reader, enforced by a
  guard over a named reader list and by a container test.
- **The demo postcode** answers Effy only for review customers (`coverage_for_postcode(p, p_review)`).
- **Four store texts**, checked for length and addresses.

This needs **constitution v4.4.0** (drafted here: Principle IV's second bounded exception, and the four approved
addresses).

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, React 19 back-office), SQL (PostgreSQL 16), Terraform. No app
change (Kotlin untouched)

**Primary Dependencies**: none new. `node:crypto` (HMAC, `randomInt`), 124's signed DynamoDB calls (`lib/sigv4`),
the payments refund service, the points ledger, the planner's round writer

**Storage**: one migration - `review_access`, `review_access_change`, `review_account`, `review_driver_code`,
`review_demo_set`, `review_upkeep_state`; `order.review`, `shop.is_demo`, `delivery_zone_postcode.review_only`, a points
reason; `coverage_for_postcode` gains `p_review`. DynamoDB items in 035's table (data-model.md)

**Testing**: Vitest unit and container tests (local Postgres, per memory note), auth trigger unit tests, guards
(`review.guard`, `review-addresses.guard`, the existing coverage, availability, points and activity guards), back-office
component, tour and skeleton tests, `check-review-texts.mjs`, the gateway-capacity contract test

**Target Platform**: `auth` (triggers), `driver`, `fleet` (planner), new stack `fleet-review` (staff), `commerce`,
`customer`, `orders`, `shop`, `admin`, `admin-messages`, `notifications`, back-office, `docs/store-submission`

**Project Type**: monorepo - serverless backend + web console + store documents

**Performance Goals**: a code sign-in adds one DynamoDB read and one conditional update to the trigger (≤ 1.5 s budget,
the trigger's 5 s cap); fresh demo work within 10 minutes (5-minute pass); the upkeep pass well under its 60 s timeout
(at most 2 drivers, 2 customers)

**Constraints**: Cognito triggers have 5 s and no Postgres; no polling (071 - live kind `review`); one writer per fact
(grants, demo sets, points, refunds, delivery type, parcels); round opening derived only by `round_opens_at`; no new
customer wording beyond one review-only sentence; no app change; staff gateway ≤ 270; no code readable anywhere,
including logs and the activity log

**Scale/Scope**: 4 accounts, 2 demo sets, a handful of review orders a week; 9 staff routes, 1 scheduled function,
1 console page with 5 dialogs, about 25 reader files given a predicate

## Constitution Check

*Checked before Phase 0 and again after Phase 1. Constitution **v4.4.0 (proposed by this plan, awaiting the operator's
approval)**. Under 4.3.0 the feature fails IV and the identifier rule.*

| Principle | Check | Result |
|---|---|---|
| I. Spec-driven | spec (corrected by R0), plan, research, data model, contracts; tasks next | Pass |
| II. Shared contracts | `review-access.ts` in `@effy/shared-types` (slots, addresses, limits, the one sentence, DTOs); no Kotlin twin because no app reads it | Pass |
| III. One backend | new stack `fleet-review` from `fleet`'s source on the **staff** gateway (233 → 242); the upkeep is a scheduled function of it; no always-on compute; DynamoDB is 035's table. *Service: `fleet-review`, on the staff gateway - because back-office staff manage review access, and the domain is drivers' demo work and the accounts it serves.* | Pass |
| IV. Auth isolation | tokens still come only from the driver pool through Cognito; no auth proxy; the code is checked in 035's challenge with its own server-side limits, HMAC digest only, every use recorded; only two marked accounts, only while access is on (≤ 30 days); the email code is unchanged for every other driver; shop, admin and customer pools untouched | **Pass with v4.4.0** |
| V. Design | console shadcn as-is, one control size; `StaticTable` for capped sets; no cards; skeleton in the page's shape; tour; activity drawer; no app UI change | Pass |
| VI. Layered architecture | handler → service → repository in `fleet-review`; the one writers in `@effy/edge-shared/review` (`grants.ts`, `demo-work.ts`, `access.ts`, `sql.ts`); raw SQL; wiring by hand | Pass |
| VII. Observability | metrics `review_code_offered/closed/limited/failed`, `review_use_unrecorded`, `review_grant_unreadable`, `review_upkeep_failed`, `review_demo_built`, `review_orders_cancelled`; three alarms; no code or address in logs | Pass |
| Real-world identifiers | the four plus-addresses, approved by the operator 2026-12-09 for these accounts only, written into the constitution by v4.4.0; guarded (`review-addresses.guard.test.ts`); the demo postcode is operator-supplied and the seed refuses without it | **Pass with v4.4.0** |
| Quality gates | guards and container tests listed under Structure; capacity test updated; `check-review-texts.mjs` | Pass |

**Post-design re-check**: unchanged. Every new table has one writer, the two predicates are written once, no new runtime,
and no app change.

## Project Structure

### Documentation (this feature)

```text
specs/129-store-review-access/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/ review-access-api.md · auth-review-code.md · review-checkout.md · words.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source code

```text
.specify/memory/constitution.md                       # v4.4.0 (drafted in this plan, awaiting approval)
db/migrations/<ts>_store_review_access.sql
infra/envs/dev/                                       # fleet-review IAM via SSM ARNs; three alarms
packages/shared-types/src/review-access.ts (+ test)   # slots, addresses, limits, sentence, DTOs
apis/edge-api/shared/src/review/                      # NEW: @effy/edge-shared/review
├── access.ts        turn on/off, end, marks, codes (the one writer of review state)
├── grants.ts        the DynamoDB mirror (the one writer)
├── demo-work.ts     demo sets and history (the one writer of demo_work/history orders)
├── upkeep.ts        the pass and the daily part
├── sql.ts           realOrderSql, realPackageSql, realCustomerSql, isReview*Sql (written once)
├── activity.ts      review_access_change source (104)
├── review.guard.test.ts · review-addresses.guard.test.ts · review.container.test.ts
apis/edge-api/shared/src/payments/finalize.ts         # finalizeReviewOrder branch
apis/edge-api/shared/src/delivery/coverage.ts         # { review } option
apis/edge-api/shared/src/notifications/               # notify(): demo_work customer recipient → skipped
apis/edge-api/auth/src/otp/review.ts + functions/{create,verify}-auth-challenge.ts
apis/edge-api/driver/src/driver/                      # requireDriver: review driver while off → signed_out
apis/edge-api/fleet/serverless.review.yml + fleet/src/review/ (handlers, service, repository)
apis/edge-api/fleet/src/{planner,dispatch,hub,exceptions,overview,reports,sequence,deliverydays,drivers}  # predicates; candidates exclude review drivers
apis/edge-api/commerce/src/{checkout,orders}          # review intent; demo_work hidden
apis/edge-api/customer/src/{addresses,closure,erasure/photos.ts}   # review coverage; closure; 7-day demo photos
apis/edge-api/{orders,shop,admin,notifications}/src/…                # predicates (research R7 list)
apis/edge-api/shared/src/lib/serverless-stacks.ts     # lists fleet-review
apps/back-office/src/features/review-access/          # screen, dialogs, repo, queries, model
apps/back-office/src/features/{settings,tours,live,customers,drivers,shops}  # index row, tour RA, live route, labels
specs/107-backoffice-guided-tours/spec.md             # tour RA
docs/store-submission/review/{customer,driver}-{apple,google}.md
docs/store-submission/{before-submitting,review-notes,review-access}.md     # checklist lines, pointers
docs/api/path-assignment.md                           # fleet-review, staff 242/300
scripts/check-review-texts.mjs · scripts/review-seed.ts
Makefile                                              # edge-deploy fleet-review; review-seed; store-texts
CLAUDE.md · FEATURE-HISTORY.md                        # one paragraph each
```

**Structure Decision**: one new stack from an existing source (as 124 did with `fleet-phones`), one new shared module
because `auth`, `driver`, `commerce`, `customer`, `fleet` and `fleet-review` all ask "is this a review account?" and
the predicates must be written once.

## Stages and deploy order

- **Stage A - kept apart** (no behaviour for anyone real): migration, predicates in every reader, planner exclusions,
  finalize branch, coverage option, the demo shop seed. Shippable alone. With no marks nothing changes.
- **Stage B - review access**: `auth` → `driver` → `fleet-review` → back-office, then marks, codes, the switch.
- **Stage C - store texts**: the four files and the checklist lines; no deploy.

Order and steps in [quickstart.md](quickstart.md). `auth` before `fleet-review`, and `fleet` before demo work.

## Risks

- **The planner's round writer assumes planner context** (`commitWave` inside the pass lock). Demo sets take the same
  advisory lock. If `commitWave` cannot be reused as it is, `demo-work.ts` writes the round rows itself and is named as
  the second round writer in a guard. Recorded as a deviation if it happens.
- **Driver app details not yet read**: whether Today, check-in or drop screens read the slot booking or the shop's
  status in a way demo rows lack. Covered by a container test that runs a whole demo set through the driver service's
  own functions (`open.container.test.ts` style) before any deploy.
- **A 409 `detail` in the customer apps**: both are believed to show an unknown 409's detail. The tasks phase verifies,
  and if not, the notes tell the reviewer to turn on points (the sentence is then a safety net only).
- **Readers missed by the survey**: the guard's list is from a grep on 2026-12-09. The container test asserts the
  outcome (SC-004) through the routes, not the list, so a missed reader fails a test rather than leaking.
- **Constitution approval**: if v4.4.0 is not approved, Stage B cannot ship, and the driver app cannot be submitted.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| A reusable code for two internal accounts (Principle IV) | Google requires reusable reviewer credentials that bypass a one-time code; Apple requires a working demo account | A password (forbidden on internal audiences, and a new screen); registering the reviewer's phone for a PIN (a reviewer cannot be given an Effy phone) |
| Four new identifiers (plus-addresses on `hello@`) | Four separate review accounts, so overlapping reviews never share one | One shared account per app (two reviewers would finish each other's work) |
| An order with no packages (review orders) | The only way no shop, driver, stock or window reader can see it, without changing them | Hiding ordinary packages in every package reader (dozens; one missed reaches a real shop) |
| Demo rounds' due times moved ahead by the upkeep | Keeps `round_opens_at` the one derivation while demo work is open at any hour | A demo branch in `round_opens_at` (every real reader would then know about demo work) |
