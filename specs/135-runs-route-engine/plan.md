# Implementation Plan: Runs, Routes and Failed Deliveries

**Branch**: `dev` (no feature branch; the user commits) | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/135-runs-route-engine/spec.md` (clarified 2026-12-18: return stops at the end
of the same route; the customer told at an exception; later routes start from the driver's location). Backlog: PRD
`docs/prd/2026-12-warehouse-prd.md` tasks C-01 to C-29. Starts from the tree specs A (133) and B (134) left;
[research.md](research.md) R0 lists what they already did.

## Summary

Make packed orders reach customers. Run times (Settings › Delivery days) fire a **one-minute planner** in the fleet stack
that claims each due run once (R4) and plans every complete Effy order through a **pure, deterministic route engine** in
`@effy/edge-shared/routing` - postcode blocks, a sweep into non-overlapping slices around the warehouses, van limits,
nearest-next with 2-opt, boundary improvement (R1, R2). One writer stores runs, routes and stops (R5). Drivers work routes
in a rebuilt driver app: pickups with every bag scanned, then drops with proof, or a failure with a photo that adds a
**return stop** (R9, R10). B's return scan completes the return, moves the order to its next delivery day, or - at the
attempts limit - marks it **Could not deliver** with the items refunded through the one refund service (R10). Back-office
gets **Dispatch** (move a drop, re-plan, end a route), **Exceptions** (derived, R11) and **Settings › Routing**. A later
route starts from the driver's location, reported by the app while on duty (R6). The old operation's tables, wire shapes,
app screens and words are deleted (R12, R13). One migration; no new service, gateway, pool or live kind.

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, React 19, Next.js 16); Kotlin 2.4.0 / Compose Multiplatform 1.11.1
(driver app rebuilt in part; customer app words only); SQL (PostgreSQL 16).

**Primary Dependencies**: Serverless Framework v3 (`apis/edge-api` stacks), `pg` raw SQL, Goose; TanStack
Router/Query/Table, `@effy/design-system`, `@effy/web-kit` (data-table, tour, activity-log, patterns skeletons,
`PackageStatusPill`); `@effy/shared-types` (+ regenerated `contract-driver/` and `CommerceDto.kt`); `packages/emails`;
`packages/legal-content`. Driver app: existing `core/scan`, offline queue, proof outbox, `MapLauncher`; platform location
APIs (Android `LocationManager`, iOS `CLLocationManager`) - **no new library**.

**Storage**: PostgreSQL 16, `public` schema. One migration `20261220090000_runs_routes.sql` ([data-model.md](data-model.md)).

**Testing**: Vitest (unit, property, guards, contract), container tests on a local Postgres (repo notes), Kotlin host
tests, the word guards, tour tests (spec 107 tables), `driver-contract:check`, `commerce-contract:check`, `legal:check`.

**Target Platform**: AWS Lambda behind the shared and staff gateways (`ap-southeast-2`); a scheduled Lambda (EventBridge,
one minute); back-office (Vite SPA), customer-web (SSR); driver and customer apps (Android, iOS).

**Project Type**: Monorepo - serverless backend + web apps + two KMP apps.

**Performance Goals**: 500 drops / 2 warehouses / 20 drivers: the engine in < 3 s (SC-005, unit-timed) and the whole run
read, planned and written in one transaction well inside the planner's 60 s timeout; a pickup of 10 bags in one request.

**Constraints**: No always-on compute or new gateway (Principle III). No compatibility fields; the driver app and server
move together (no installed builds). Foreground location only (R6). Operator runs migration, Terraform, deploys,
`make legal-docs`, app builds. Effy's clock (`OPERATING_TZ`) for run times, days and "today".

**Scale/Scope**: ~1,000 orders/day, 1-5 warehouses, ~5-25 drivers, 2 runs/day. Routes: shared +9 (192 → 201), staff +10
(201 → 211, 70%). Back-office: 3 new pages + Delivery days edit, 4 new tours; driver app: route, pickup, drop, fail,
return, today, history screens rebuilt, three features deleted; ~6 tables added, 13 dropped.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 (below).*

| Principle | How this plan complies |
|-----------|------------------------|
| **I. Spec-driven** | Spec clarified (3 answers). Tasks will cite C-xx IDs and R-numbers; what A/B already did is not re-tasked (R0). |
| **II. Shared contracts** | New `@effy/shared-types` `route.ts` (driver), `runs.ts` (staff, replaces `dispatch.ts`), `routing-settings.ts`; `order-stage.ts` + fixtures; `driver-contract.ts` rewritten and `contract-driver/` regenerated; `OrderStageWords.kt` pinned. Words in one place per audience ([contracts/words.md](contracts/words.md)). |
| **III. One serverless backend** | Routes only in existing stacks: `driver` (shared), `fleet` and `admin` (staff); a scheduled function in `fleet`. Shared 201, staff 211 of 300. No new compute. Money stays in `@effy/edge-shared/payments` (`refundService.couldNotDeliver`, R10), called only by **commerce's** existing refund reconciler - no new service moves money or holds the payment secret (the three money-moving services stay commerce, orders, shop). |
| **IV. Auth isolation** | Driver routes on the driver pool with 124's phone signature; refusals never 401/403. Fleet/admin on the back-office authorizer with the staff record's role (writes: admin, manager). Location is the driver's own, stored only while on duty (R6). |
| **V. Native-feel, design** | Driver app: storefront identity, unboxed lists (`DriverRows`), sheets not dialogs, fat targets, the existing scanner; permission rationale in a `DriverSheet`. Back-office: `DataTable`/`StaticTable` lists, a named board for routes (no card layout - routes are rows with a stop list), skeletons in each page's shape, tours on every page, Effy toasts. |
| **CLAUDE.md 104 (activity logs)** | A route's activity is `GET /fleet/v1/routes/{id}/activity` through `activityResponse`, shown in `ActivityLogDrawer`; no inline log. |
| **VI. Layered architecture** | Handler → service → repository. One writer per fact: routes/stops/runs (`routing/store.ts`), driver steps (`routing/steps.ts`), returns completion (`routing/returns.ts`), the day (`changeDeliveryDay`), hand-overs/reads (labels), refunds (payments), notifications (`notify()`). A pure engine with no I/O. Guards: `routing.guard`, `routes-writer.guard`, `release.guard`, `labels.guard`. |
| **VII. Observability** | EMF `Effy/Fleet` and `Effy/Driver` metrics; alarms on run-plan failure and exceptions over threshold (stack resources) and the planner's failed invocations (`background-functions.tf`); PostHog events in the driver app and back-office (R16). |
| **Real-world identifiers** | None added. Quarters is business data entered by staff; a run refuses to plan while it is unset (fail loudly). The dev seed copies the pricing point already in dev. |

**Result: PASS.** Complexity Tracking lists accepted consequences; no principle exception.

## Project Structure

### Documentation (this feature)

```text
specs/135-runs-route-engine/
├── spec.md, checklists/requirements.md
├── plan.md              # this file
├── research.md          # R0-R17
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── driver-api.md    # driver service: route, stops, location, history
│   ├── staff-api.md     # fleet runs/routes/exceptions, admin routing settings, orders/commerce/shop changes
│   └── words.md         # customer stages, notifications, driver app and back-office words, tours
└── tasks.md             # /speckit-tasks
```

### Source Code (what changes, by area)

```text
db/
├── migrations/20261220090000_runs_routes.sql                 NEW  (C-01..C-04, R12)
├── seeds/047_delivery_dev.sql                                 EDIT (no timing settings; run times, routing, dev quarters)
└── seeds/062_capability_dev.sql                               DELETE
scripts/
├── check-driver-delivery-words.sh, driver-guard.sh            EDIT (round/collection/hub words; R13)
├── purge-orders.sh, reset-drivers.sh, review-tools.sh         EDIT (new tables; demo routes)
infra/envs/dev/background-functions.tf                         EDIT (planner failure alarm)

packages/shared-types/src/
├── route.ts, runs.ts, routing-settings.ts (+ tests)           NEW
├── driver.ts                                                  REWRITE (round DTOs out; kept: me, duty, vehicle, proof types)
├── dispatch.ts, run-stage.ts (+ tests)                        DELETE
├── order-stage.ts (+ fixtures), order-admin.ts, delivery-settings DTO   EDIT
├── notification-*.ts (driver destinations, categories)        EDIT
└── driver-contract.ts → contract-driver/                      REWRITE / REGENERATE

apis/edge-api/shared/src/
├── routing/{engine,geo,sweep,route,improve}.ts (+ unit, property, timing tests, routing.guard)   NEW (C-05, C-06)
├── routing/{store,steps,returns,release,inputs}.ts (+ routes-writer.guard, release.guard)        NEW (R5, R7, R9, R10)
├── delivery/day-change.ts                                     EDIT (actor `retry`; release on change; 409 after pickup)
├── payments/refunds/{service,state,repository}.ts             EDIT (couldNotDeliver, reason, system actor)
├── labels/{handovers,reads,parcels}.ts                        EDIT (route_id; steps; holds deleted from parcels)
├── lib/driver-duty.ts                                         EDIT (route_unfinished; clear location)
├── lib/custody.ts, lib/round-ordering.ts (+ tests)            DELETE
├── live/{dispatch,order-moves}.ts                             EDIT (route words)
├── notifications/{catalogue,customer-notices,thread,messages/audience}.ts   EDIT (R14)
├── phones/roster.ts, review/{demo-work,demo-routes}.ts        EDIT / NEW (R17)
└── index.ts                                                   EDIT

apis/edge-api/fleet/src/
├── runs/{planner,repository,service}.ts + runs-planner-scheduled, runs-v1-get, runs-replan-v1-post   NEW (C-07, C-08, C-10)
├── routes/{repository,service}.ts + routes-v1-id-get, routes-activity-v1-get, routes-end-v1-post, stops-move-v1-post, stops-proof-v1-get   NEW
├── activity/sources.ts                                        EDIT (route activity source)
├── exceptions/{repository,service}.ts + exceptions-v1-get     NEW (C-22)
├── shared/audit.ts, lib/live.ts, reports/*, review/*          EDIT (rounds → routes)
└── serverless.yml (+7 routes, 1 schedule, 2 alarms), serverless.review.yml   EDIT
apis/edge-api/driver/src/
├── route/{repository,service}.ts + 9 handlers                 NEW (C-13, C-14)
├── devices/catch-up.ts, driver/*                              EDIT (routes; me)
└── serverless.yml (+9 routes)                                 EDIT
apis/edge-api/admin/src/delivery/{routing.*, service, coverage.service}   NEW / EDIT (C-01, FR-053)
apis/edge-api/orders/src/{orders,activity,delivery-day,delivery-details}/*   EDIT (route on the order page; release)
apis/edge-api/shop/src/{returns,fulfillments}/*                EDIT (afterReturnScan; release on reopen)
apis/edge-api/commerce/src/orders/*                            EDIT (stage could_not_deliver; no round reads)
apis/edge-api/commerce/src/{refunds reconcile service, functions/refund-reconcile-scheduled.ts}   EDIT (could-not-deliver step; R10)
apis/edge-api/customer/src/erasure/*                           EDIT (attempt notes, proof on stops)
apis/edge-api/notifications/src/worker/*                       EDIT (order-not-delivered email; no round reads)
packages/emails/templates/order-not-delivered/                 NEW
packages/legal-content/src/documents/{driver-handbook/v2,driver-privacy/v3}.md   NEW (R15)
apis/edge-api/shared/src/lib/gateway-capacity.contract.test.ts, docs/api/path-assignment.md   EDIT

apps/back-office/src/
├── features/dispatch/{DispatchScreen,RouteDetailScreen,MoveDropDialog,...}.tsx (+ skeletons, tests)   NEW (C-21)
├── features/exceptions/ExceptionsScreen.tsx (+ tests)         NEW (C-22)
├── features/delivery/{RoutingScreen.tsx, DeliveryDaysScreen.tsx}   NEW / EDIT (C-23, run times)
├── features/orders/* (route, attempts on the order page), features/drivers/* (no clearances)   EDIT
├── routes/*, nav, features/live/routes.ts, lib/telemetry.ts   EDIT
└── features/tours/tours.ts (+ tests), specs/107 tables         EDIT (4 new, 2 raised)
apps/customer-web/                                             EDIT (could_not_deliver stage words)
apps/customer-mobile/.../OrderStageWords.kt                    EDIT (pinned)
apps/driver-mobile/
├── shared/.../features/route/**                               NEW (C-19)
├── shared/.../features/{today,history}/**                     REWRITE
├── shared/.../core/location/** (+ android/ios actuals)        NEW (R6)
├── shared/.../features/{collection,delivery,manifest}/**, core/map/RunMap*   DELETE (C-18)
├── shared/.../app/{AppContainer,DriverShell,App}.kt, core/{offline,opening}/**   EDIT
├── androidApp/src/main/AndroidManifest.xml, iosApp/iosApp/Info.plist   EDIT (location permission)
└── shared/src/commonTest/**                                   EDIT (guards, words)
```

**Structure Decision**: Monorepo as built. The engine and the writers go in `@effy/edge-shared` (used by fleet, driver,
shop and the review upkeep); HTTP slices follow handler → service → repository in `fleet/src/{runs,routes,exceptions}` and
`driver/src/route`. The driver app gets one `features/route` slice in place of three.

## Work Streams (for `/speckit-tasks`)

Ordered by dependency. Each cites PRD tasks and the research decision.

1. **Database** (C-01..C-04, R3, R12): the migration (settings, six tables, re-pointed hand-overs/reads/proof, order
   column, refund reason/actor, day-change actor, notification types, `postcode_point`, drops); Down; seeds; scripts.
2. **Shared types** (R13, R14): `route.ts`, `runs.ts`, `routing-settings.ts`, `driver.ts` rewrite, deletions, order stage
   + fixtures, notification destinations; regenerate `contract-driver/` and the commerce contract.
3. **Route engine** (C-05, C-06, R1, R2): pure modules, unit/property/timing tests, `routing.guard`.
4. **Shared writers** (R5, R7, R9, R10): `store`, `steps`, `returns`, `release`, `inputs`; refund `couldNotDeliver`;
   `changeDeliveryDay` (retry, release, refuse after pickup); labels `route_id`; duty refusal + location clearing;
   notifications (R14); delete `custody`, `round-ordering`; every remaining round reader rewritten (R0 list).
5. **Fleet** (C-07, C-08, C-10, C-26, R4, R8, R11): planner schedule, runs/routes/exceptions routes, alarms, review
   demo routes (C-24, R17), audit/live/reports.
6. **Driver service** (C-13..C-17, R6, R9): route, stops, proof, location, history routes; catch-up; me.
7. **Admin, orders, shop, commerce, customer, notifications** (C-01, C-15, C-16, C-28): routing settings + run times +
   coverage rule; order page; return scan hook and reopen release; customer stage; erasure; email.
8. **Back-office** (C-21..C-23): Dispatch, Route detail, Exceptions, Routing, Delivery days run times, order page, drivers
   wording, live keys, telemetry, tours (+ spec 107).
9. **Driver app** (C-18..C-20, R13): route feature, today, history, location, offline kinds, opening destinations,
   deletions, manifest/Info.plist, words and guards, host tests.
10. **Customer surfaces and documents** (R14, R15): customer-web and app stage words; driver handbook v2, driver
    privacy v3; `legal:gen`.
11. **Platform** (C-25, C-27, R16): live mappings (no new kind), gateway count + `path-assignment.md`, metrics, PostHog.
12. **Verification and hand-off** (C-29): every guard, unit, container test and app build; dead-word sweep for C's scope;
    FEATURE-HISTORY entry; CLAUDE.md (driver operations rewritten for routes, feature list); quickstart §2 to the
    operator with the deploy order.

## Post-Design Constitution Re-check

Re-checked after data-model and contracts: no new service, gateway, pool, live kind, colour or always-on compute; one
scheduled function. Every new fact has one writer (routes/stops/runs in `store.ts`; steps in `steps.ts`; attempts by the
fail step; the retry day through `changeDeliveryDay`; the refund through payments). Customer contracts carry no route,
driver, attempt count or warehouse. Location is held as one row per driver, only on duty. The refund stays in commerce;
route activity goes through the one drawer. Shared 201, staff 211. **PASS** (re-checked after analysis, 2026-12-18).

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|------|------------|--------------------------------------|
| A scheduled function every minute (fleet) | Run times are clock events (D20); a run row makes "exactly once" a lock | One EventBridge rule per run time would be rewritten on every settings change outside the database transaction |
| The driver app reports location while on duty (foreground) | Clarification 3: a later route starts where the driver is | Background location needs store declarations and a heavier privacy notice; the last-stop fallback covers the gap |
| Exceptions are derived, not stored (R11) | Resolving one is changing the order (day or cancel) | A stored exception needs its own writer and a reconcile with every order change |
| Old hand-over/read rows with steps `collect`, `checkin`, `load` are deleted by the migration | The steps no longer exist and their rows point at dropped rounds | Keeping them needs the round tables (no legacy; dev data is dummy) |
