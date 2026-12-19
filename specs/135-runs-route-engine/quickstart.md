# Quickstart: validating 135 (Runs, Routes and Failed Deliveries)

What proves the feature works, locally and then in dev. Shapes: [contracts/](contracts/); schema:
[data-model.md](data-model.md); decisions: [research.md](research.md).

## 1. Local checks (Claude runs these; no AWS)

```bash
pnpm --filter @effy/shared-types test                       # order-stage + fixtures, route/runs DTOs
pnpm --filter @effy/shared-types driver-contract:check      # contract-driver regenerated for routes
pnpm --filter @effy/shared-types commerce-contract:check
pnpm --filter @effy/edge-shared test                        # routing engine, guards (routing, routes-writer, release, labels, change-map)
pnpm --filter @effy/edge-fleet test && pnpm --filter @effy/edge-driver test
pnpm --filter @effy/edge-shop test && pnpm --filter @effy/edge-orders test && pnpm --filter @effy/edge-admin test
pnpm --filter @effy/edge-commerce test && pnpm --filter @effy/edge-notifications test && pnpm --filter @effy/edge-customer test
pnpm --filter @effy/back-office test && pnpm --filter @effy/customer-web test && pnpm --filter @effy/legal-content test
pnpm -r typecheck
bash scripts/check-driver-delivery-words.sh && bash scripts/check-warehouse-words.sh && bash scripts/check-shop-delivery-words.sh
bash scripts/check-no-refresh-timers.sh && bash scripts/driver-guard.sh && bash scripts/mobile-guard.sh
(cd apps/driver-mobile && ./gradlew :shared:testAndroidHostTest :shared:compileKotlinIosSimulatorArm64)
(cd apps/customer-mobile && ./gradlew :shared:testAndroidHostTest)    # OrderStageWords pinned to the fixture
pnpm --filter @effy/edge-shared exec vitest run src/lib/gateway-capacity.contract.test.ts   # shared 201, staff 211
```

### Engine unit tests (`shared/src/routing/*.test.ts`, C-06)
- one warehouse; two warehouses with a mixed order → one route picks up at both, one drop (FR-009)
- van full → leftovers `no_van_can_carry`; chilled/frozen only on capable vans (SC-004)
- one driver; no driver → every order `no_driver`
- a postcode block bigger than a van → split by whole orders, the only shared direction (SC-003)
- second-route start: location / last stop / quarters (SC-013)
- **same input twice → identical output**, incl. ties and shuffled input order (SC-002)
- **500 drops, 2 warehouses, 20 drivers in < 3 s** (SC-005)
- property test over 200 random cities: slices never interleave; every order on one route or one leftover (SC-001, SC-003)

### Container tests (local Postgres, per the repo's container-test notes)
- `fleet/runs/planner.container.test.ts`: test clock at 12:59 / 13:00 / 13:07 (late); rows made once; a run claimed once
  under two concurrent planners; complete vs waiting (`waiting_for_rest` names the warehouse); quarters missing →
  `could_not_plan` + Plan now; the last run time passed (planned or not) → "Not delivered today" + one
  `order_running_late` per order (SC-009); a run still scheduled at midnight → `missed`, never planned the next day;
  unstarted routes released at midnight and when their driver goes off duty; start points from quarters, a fresh
  location, a stale location (→ last stop) and no location (→ last stop) (SC-013).
- `fleet/runs/actions.container.test.ts`: move a drop (refused on a started route, over payload); re-plan keeps started
  routes; end route releases unpicked drops and returns picked bags without an attempt.
- `driver/route/steps.container.test.ts`: pickup with every bag / one unaccounted (409) / one missing (order off, other
  bags returning, return stop, `shop_bag_missing`); deliver before pickups → 409; deliver → packages `delivered`, proof,
  hand-overs once (SC-006); fail → attempt, `returning`, return stop; **20 duplicate fails → one attempt, one refund**
  (SC-008); end duty refused with bags.
- `shop/returns/returns.container.test.ts` (new): two-warehouse order moves day only when both are back, actor
  `retry`, customer told (SC-007); could-not-deliver packages → `could_not_deliver`; return stop done → route finished.
- `shared/payments/refunds.container.test.ts` (extended): `couldNotDeliver` refunds item lines only, fee kept, held under a
  dispute, once; commerce's reconciler step issues it for every marked order and never twice.
- `customer/erasure/erasure.container.test.ts`: the new tables' text columns covered (attempt notes, proof).
- `fleet/review/review.container.test.ts`: a demo route per review driver; real runs exclude review drivers/orders.
- Migration Up and Down on a copy of dev data.

## 2. Operator steps (none run by Claude)

```bash
make purge-orders ENV=dev DRY_RUN=1 && make purge-orders ENV=dev   # optional: dev orders are dummy
make db-up-one ENV=dev                                              # 20261220090000_runs_routes.sql
make seed-delivery ENV=dev                                          # run times, routing defaults, dev quarters
make plan ENV=dev && make apply ENV=dev                             # planner failure alarm (background-functions.tf)
make edge-deploy-all ENV=dev                                        # every stack: the dropped round tables had readers in many (as in 133)
git push   # back-office, customer-web (Amplify)
make legal-docs ENV=dev                                             # driver-handbook v2, driver-privacy v3
make dm-apk                                                         # driver app; iPhone per docs/runbooks/mobile-builds.md
make gateway-usage ENV=dev                                          # expect shared 201, staff 211
make review-ready ENV=dev SET=both && make review-check ENV=dev SET=both
```

Set the real quarters in back-office › Settings › Routing before the first run (a run refuses to plan without them).

## 3. The walk (dev)

1. Settings › Delivery days: run times 13:00, 15:00 (refuse 10:30). Settings › Routing: quarters, defaults.
2. Two drivers on duty with vans (one chilled), location allowed on one, refused on the other.
3. Six orders before 11:00 across two warehouses, one two-warehouse order, one with a frozen item; pack all but one.
4. 13:00: Dispatch shows two routes in different directions, the frozen order on the capable van, one order "Waiting for
   the rest of the order (Warehouse West)"; drivers told "Your route is ready".
5. Driver 1: pickups at both warehouses scanning every bag (try a wrong bag - refused); the customer gets "On the way";
   deliver with a photo. Driver 2: fail one drop ("Nobody home", photo) → return stop; hand bags in; the warehouse scans
   them → the order moves to tomorrow and the customer is told.
6. Driver 1 finishes; at 15:00 their second route starts "From driver's location"; driver 2's from "Location not shared".
7. Leave one order unpacked past 15:00 → Exceptions "Not delivered today", customer "Your order is running late"; Move to
   next delivery day.
8. Fail the same order on three days (or with attempts limit 1) → "Could not deliver", items refunded within 5 minutes,
   fee kept, Returned bags says dispose.
   Time a 10-bag pickup (< 2 min) and a photo drop (< 1 min) on a phone (SC-010).
9. Re-plan a not-started run; move a drop; end a started route.
10. Review driver (each set): a demo route, worked to the end; nothing in real Dispatch.
