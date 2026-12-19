# Research: Runs, Routes and Failed Deliveries (135)

Decisions for [plan.md](plan.md). Each cites the spec (FR/SC), the PRD task (C-xx) and, where it matters, the code as it
stands after specs A (133) and B (134). Tree read 2026-12-18.

---

## R0. What A and B left (the starting point)

| Area | State now | C's action |
|------|-----------|-----------|
| Old operation's **tables** | `driver_round`, `round_stop`, `round_package`, `round_sequence_waiver`, `dispatch_wave`, `hub_checkin`, `delivery_collection_run`, `driver_zone_capability`, `assignment_exclusion`, `package_hold`, `delivery_attempt_failure`, `package_arrival`, `parcel_return`, function `round_opens_at`, settings `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`, `checkin_overdue_min` - all still in the database, nothing writes them | Drop (C-04, R12) |
| Tables that **point at rounds** but stay | `delivery_proof.stop_id → round_stop`, `label_read.round_id`, `package_handover.round_id → driver_round` | Re-point at routes (R12) |
| Remaining **readers** of dropped tables | `shared/labels/parcels.ts` (reads and writes `package_hold`, scoped by `roundId`; its `expectedParcels`/`accountFor` serve C's pickup), `shop/src/returns/repository.ts` (its attempt count, below), `commerce/orders/repository.ts`, `driver/devices/catch-up.ts`, `shared/phones/roster.ts`, `shared/review/demo-work.ts`, `shared/live/order-moves.ts`, `shared/lib/custody.ts`, `shared/notifications/{catalogue,customer-notices,messages/audience}.ts`, `orders/{activity/order,delivery-details/service,delivery-day/service,orders/repository}.ts`, `fleet/{shared/audit,lib/live,reports/repository}.ts`, `notifications/worker/email-sender.ts`, `customer/erasure/{repository,photos}.ts`; shared-types `driver.ts`, `dispatch.ts`, `run-stage.ts`, `order-admin.ts`; back-office `lib/telemetry.ts` | Rewrite on routes or delete (R12) |
| fleet / driver **routes** | A deleted every planner, dispatch, hub, slots, capability, readiness, sequence route (C-09) and every driver work route incl. proof upload and history (C-12) | Nothing to delete; build the route versions (R8, R9) |
| fleet / shared **modules** | A deleted `fleet/src/{planner,hub,slots,deliverydays,capabilities,sequence,readiness,dispatch,assignments,coverage,exceptions}` and shared `hub-checkin`, `hub-sort`, `round-stage`, `shop-collection`, `collection-deadline`, `driver-work`, `held` (C-11). Left: `shared/lib/custody.ts`, `shared/lib/round-ordering.ts` | Delete the two (R12) |
| Seeds | `db/seeds/047_delivery_dev.sql` inserts the four timing settings; `db/seeds/062_capability_dev.sql` seeds `driver_zone_capability` | Edit 047, delete 062 |
| Kept on purpose | `fleet/src/{duty,holdings,vehicles,vehicle-checks,drivers,phones,review,reports,retention}`; `driver/src/{driver,phone,vehicle,devices}`; `shared/labels/*` (parcels, reads, hand-overs); `shared/lib/proof-prefix.ts`; `shared/lib/driver-duty.ts` | Keep (FR-031) |
| Settings | `delivery_settings.attempts_limit` (A, edited on Settings › Delivery days), `vehicle_check_required`, `pricing_latitude/longitude` | Read; add run times and routing (R2) |
| Package states (B) | 12 stored states; `LEGAL_TRANSITIONS` in `shop/src/fulfillments/types.ts` already lists C's edges (`ready_for_pickup → with_driver`, `with_driver → delivered | returning`, `returning → returned`, `returned → with_driver | could_not_deliver`) | Write them (R10) |
| Return scan (B) | `shop/src/returns/repository.ts` moves a package `returning → returned` when its live bags are back and announces | Call C's one completion function in the same transaction (R10) |
| Ready signal (B) | `announceMoves` adds ops `dispatch` when an order becomes complete | Dispatch page listens; planning reads states at run time (R7) |
| Live kinds | `dispatch` (ops) and `work` (driver) exist | Reuse; no new kind (R14) |
| Driver app | Untouched: `features/{collection,delivery,manifest,today,history}`, `core/map/RunMap*`, offline queue, scanner, proof flow; generated `contract-driver/` describes rounds | Rebuild on routes (R13) |
| Documents | `driver-privacy/v2.md` says "The app does **not** track your location"; `driver-handbook/v1.md` describes the hub; `delivery-policy/v2.md` states the attempts rule with a `[GAP]` | driver-privacy v3, driver-handbook v2 (R15) |

---

## R1. Where the route engine lives: a pure module in `@effy/edge-shared/routing`

**Decision**: `apis/edge-api/shared/src/routing/engine.ts` (+ `geo.ts`, `sweep.ts`, `route.ts`, `improve.ts`) exports one
pure function `planRoutes(input: PlanInput): PlanOutput`. No I/O, no clock, no randomness (FR-018). Everything it needs is in
`PlanInput`: orders (id, number, postcode point, grams, needs chilled/frozen, warehouse ids), warehouses (id, point), drivers
(id, start point, shift minutes left or null, van id, payload grams, chilled, frozen), settings (road factor, speed, minutes
per pickup/drop, max stops, λ). The writer (R5) builds the input from the database and writes the output.

**Rationale**: the PRD (C-05/C-06) and SC-002/SC-005 need the engine testable alone; `@effy/edge-shared` is where every
"one rule" lives (`delivery/days.ts`, `delivery/engine.ts`). A guard (`routing.guard.test.ts`) fails an import of `db`,
`Date.now`, `new Date(` or `Math.random` inside `routing/engine*`.

**Alternatives**: in the fleet service (rejected: the driver service and the review upkeep plan too); an OR-tools style
solver library (rejected: a new dependency, not deterministic across versions, and F4 is the operator's chosen rule).

## R2. The engine, step by step (F4 made exact)

Points are `{lat, lng}`. `dist(a,b) = haversine_km(a,b) × roadFactor`. Directions use an equirectangular offset from `C`:
`east = (lng − C.lng) × cos(C.lat)`, `north = lat − C.lat`, `θ = atan2(east, north)` in [0, 2π).

1. **Points.** An order's point is its postcode's point (R3). Orders without one → leftover `no_location`.
2. **Blocks.** Group orders by postcode; inside a block orders sort by order number. A block heavier than the largest
   available van's payload (or with more drops than max stops) is cut, in order-number order, into chunks that fit.
3. **Count.** `m = min(D, max(⌈Σgrams / avgPayload⌉, ⌈drops / maxStops⌉, ⌈Σtime / avgShiftLeft⌉))`, at least 1 when there
   is an order and a driver. `Σtime = drops × minDrop + W × minPickup + Σ_blocks dist(C, block) / speed`. Drivers with no
   stated shift end are left out of `avgShiftLeft`; with none stated the time term is 0. `D` = available drivers (R6).
4. **Sweep.** `C` = mean of the points of the warehouses with a package in this run. Blocks sort by `(θ, postcode, first
   order number)`. The cut starts after the largest circular gap between consecutive `θ`. Blocks are dealt into `m`
   contiguous arcs by cumulative load `w = drops/totalDrops + grams/totalGrams`, cutting at `k/m` of the total, each arc
   at least one block.
5. **Assign.** Arcs sort by grams desc (then first `θ`); drivers' vans by payload desc (then driver id). Each arc takes the
   first remaining van that can carry its cold goods; between vans with the same payload and capability, the driver whose
   start point is nearest the arc's centroid (then driver id). An arc no remaining van can carry gives its orders to
   leftovers (`no_van_can_carry`).
6. **Route.** Pickups: every warehouse the arc's orders need, nearest-next from the driver's start point. Drops:
   nearest-next from the last warehouse (ties: order number). Then 2-opt on the drop sequence (first improvement, scanning
   `i < j` in index order, until a full pass finds none, at most 50 passes).
7. **Improve.** For each neighbouring pair of arcs `(i, i+1)` (not across the cut), try: move the last block of `i` to
   `i+1`, move the first block of `i+1` to `i`, swap the two. Accept a change only if both routes stay feasible (payload,
   cold storage, max stops, shift) and `score = Σ length_km + λ × (max time_min − min time_min)` strictly falls. Re-route the
   two changed arcs (step 6). Repeat passes until none improves, at most 50 passes.
8. **Feasibility.** A route still over payload, stops or shift gives its farthest blocks' orders (by drop sequence end) to
   leftovers (`no_van_can_carry` for weight/cold, `too_many_stops`, `shift_time`). If `m` was capped by `D`, orders not
   placed are `no_driver`.
9. **Output**: routes `{driverId, vanId, startPoint, stops[{kind, warehouseId|orderId}], lengthKm, minutes, grams, chilled,
   frozen}` + leftovers `{orderId, reason}`. `time(r) = length/speed × 60 + pickups × minPickup + drops × minDrop`.

**Determinism** (FR-016, SC-002): every sort has a total order ending in an id; no `Map` iteration over unsorted keys
leaks into output; floating point is the same code path for the same input. **Slices** (SC-003): steps 4 and 7 keep arcs
contiguous; the property test checks that the angular intervals of different routes' blocks do not interleave (except
chunks of one split postcode). **Speed** (SC-005): 2-opt on ≤ 25 drops per route and bounded improve passes keep 500 drops,
20 drivers well under 3 s; a unit test times it.

**Alternatives**: savings (Clarke-Wright) or k-means clustering (rejected: drivers' areas interleave, breaking "no two
drivers the same direction"; k-means is not deterministic without a fixed seed and still overlaps).

## R3. A postcode's point: the locality with the most addresses, one SQL function

**Decision**: `public.postcode_point(p text) RETURNS (latitude, longitude)` - the `locality` row of that postcode with
coordinates, most `address_count` first, then name: the rule `coverage_computed_distance_km` (133) already uses, which is
rewritten to call it. Adding a postcode to the Effy list is refused (422 `postcode_location_unknown`) when it has none
(FR-053). Warehouses use their own `latitude/longitude` (134).

**Rationale**: D23 (no geocoding); one rule for fee distance and routing. **Alternative**: storing a point per listed
postcode (rejected: a second copy of the locality fact to keep in step).

## R4. Runs: a row per run time per day, planned by a one-minute schedule

**Decision**: `delivery_settings.run_times time[]` (sorted, distinct, 1-8 entries, each after `cutoff_time`; CHECK; launch
`{13:00,15:00}`). Validation in the admin settings service also refuses a cut-off at or after the first run time (409
`run_time_before_cutoff`). A new scheduled function **`runPlanner`** in the fleet stack (`rate(1 minute)`):

1. On a delivery day (`judgeDay` says open for the business; a closed weekday/date has no runs), insert today's
   `delivery_run` rows (`run_date`, `run_time`) for each run time, `ON CONFLICT DO NOTHING`.
2. Claim due runs: `run_date = today AND status = 'scheduled' AND run_time <= now` (Effy's clock), `FOR UPDATE SKIP
   LOCKED`; plan each (R5). `late = now − due > 5 min`. A run of an earlier date is never planned (FR-002 "that day");
   one left `scheduled` past midnight is marked `could_not_plan` (`missed`).
3. When the day's last run TIME has passed - whatever that run's state - raise "Not delivered today" for what is left
   (R11): the running-late notice once per order, the exception metrics.
4. Midnight pass (first tick after 00:00): every route still `planned` (never started) is released through `releaseRoute`
   (R7) so its orders become exceptions (FR-030a).

A run time removed from settings after today's rows exist: unplanned rows for it are deleted; planned ones stay. A run
that fails (exception, quarters missing) → `status = 'could_not_plan'`, `reason`, metric `RunPlanFailed` (alarmed);
"Plan now" re-plans it (R8).

**Rationale**: run times are clock events; one minute is the PRD's (C-07) and matches 113/129's scheduled pattern. A row per
run gives Dispatch a state to show and makes "planned exactly once" a row lock, not a hope (FR-002).
`delivery_run.reason` gains `missed`. **Alternatives**: EventBridge rules per run time (rejected: rules rewritten on every settings change, outside the database
transaction); planning on Ready (rejected: D20 fixes run times).

## R5. One writer of routes: `routing/store.ts`

**Decision**: `@effy/edge-shared/routing` `store.ts` is the only code that inserts or changes `route`, `route_stop`,
`delivery_run`, `delivery_run_waiting` (guard `routes-writer.guard.test.ts`, like `labels.guard`). Functions:
`planRun(tx, runId, now)` (build input → `planRoutes` → write; used by the planner, re-plan and Plan now),
`moveDrop(tx, stopId, toRouteId | null, actor)`, `endRoute(tx, routeId, reason, actor)`, `releaseOrder(tx, orderId, cause)`
(R7), and the driver step writers in `steps.ts` (R9). Every write runs in the caller's transaction; announcements and
pushes happen after commit (`announceDispatch` + driver `work`), notifications through `notify()` inside it.

`planRun` input: orders with `delivery_type = 'effy'`, `delivery_date = run_date`, `status = 'paid'`, `review IS NULL`,
`could_not_deliver_at IS NULL`, not on a live drop stop, every live package in `PACKED_IN_WAREHOUSE`
(`ready_for_pickup | returned`); orders with a package still preparing → `waiting_for_rest`. Drivers per R6. Orders are
locked `FOR UPDATE SKIP LOCKED` (an order being cancelled at that instant is simply left for the next run).

**Rationale**: Principle VI (one writer per fact); the review upkeep and replan reuse the same path.

## R6. Who is available, and where a route starts (clarification 3)

**Decision** (FR-013a, FR-017): a driver is available to a run when: on duty (open `driver_duty_session`), holding a van
(open `vehicle_holding`) whose `status` is active and `payload_kg` is set, vehicle check cleared today when
`vehicle_check_required`, driver `active`, not a review driver, and no route `planned | started`. Shift minutes left =
`expected_end_at − now` (null → unlimited). Start point: the quarters for the driver's first route that day; otherwise the
driver's `driver_location` if recorded within `location_fresh_minutes` (Routing setting, default 15); otherwise the point of
the last stop they finished (warehouse point or drop postcode point). The start kind is stored on the route
(`quarters | location | last_stop`) and Dispatch shows "Location not shared" for `last_stop`.

**Driver location** (FR-064-FR-066): the app reports `{lat, lng, accuracyM, at}` with **every driver step** (an optional
`location` field) and by `POST /driver/v1/location` when the app comes to the foreground and every 2 minutes while it is in
the foreground and the driver is on duty. Stored as one row per driver (`driver_location`, upsert, latest only), refused
quietly (204, nothing stored) when off duty, deleted when duty ends (the one duty writer) and by 131's departure erasure.
**Foreground ("while using the app") permission only.** The app asks at every duty start while permission is missing,
and shows a "turn it back on" prompt (never blocking) if sharing is switched off on duty. Dispatch shows "Location not
shared" for any on-duty driver without a fresh location, with or without a route.

**Rationale**: a driver who has just finished a route is either looking at Today (foreground, reporting) or at their last
stop (the fallback is that exact place), so the latest foreground fix or the last stop is always a good start point.
**Alternatives**: background location with a silent push asking for a fix (rejected: Android background-location and iOS
"Always" permissions carry store-review declarations and a heavier privacy notice for no gain over the fallback); a
location trail (rejected: FR-066).

## R7. Leaving a route before pickup: one function, called by every writer that changes an order

**Decision**: `releaseOrder(tx, orderId, cause)` sets the order's live drop stop `removed` (cause recorded) and removes any
pickup stop no longer needed, when **no bag of the order has been picked up on that route**; it tells the driver
(`route_changed` / `route_withdrawn` when nothing is left). Callers, each in its own transaction: the warehouse's reopen
(`ready_for_pickup → picking`, B), the one cancellation (`cancelOrder`, incl. can't supply), the one day writer
(`changeDeliveryDay`), and back-office's move to waiting. After pickup: B's can't-supply already refuses (`already_left`);
the **staff** delivery-day route (`orders/delivery-day/service.ts`) refuses 409 `order_with_driver` while any package of
the order is currently `with_driver` (the retry path - actor `retry` - is never refused; `changeDeliveryDay` itself stays a
plain writer); reopening is impossible (the package is `with_driver`). Guard: the reopen, the cancellation and the day
writer call `releaseOrder` (`release.guard.test.ts`); the fleet move joins the guard's list when it is built (US5).

`releaseRoute(tx, routeId, cause)` releases every drop of a route that has not started (all drops `removed`, route
deleted, driver told `route_withdrawn`): called by the duty writer when a driver goes off duty with a `planned` route
(FR-030a) and by the planner's midnight pass.

**Missing bag at pickup** (spec edge case): the pickup step's `missing[]` takes the whole order off the route in the same
transaction - none of its bags at this stop are handed over; its package here goes `ready_for_pickup → picking` (event
`bag_missing`; warehouse notification `shop_bag_missing`); its packages already picked at earlier stops go
`with_driver → returning` and a return stop is added (R10). Not an attempt (FR-036).

## R8. Back-office actions: move a drop, re-plan, end a route

**Decision** (FR-043-FR-046): `moveDrop` only between routes of the same run whose `status = 'planned'` (no stop arrived,
no bag picked up), or to waiting; the receiving route gets any missing pickup (inserted in nearest-next order from its
start) and its drops re-sequenced by step 6 of R2; the source route loses any pickup it no longer needs (as `releaseOrder`); payload, cold storage and max stops checked → 409 `move_breaks_van`
(`fields` name which). **Re-plan** (`POST runs/{id}/replan`): in one transaction, routes of the run still `planned` are
deleted (their drivers told `route_withdrawn` or `route_changed`), then `planRun` runs over the run's unplanned orders with
available drivers; `could_not_plan` runs use the same route ("Plan now"). **End route**: `status = 'ended'` with reason;
drop stops not yet picked up → `removed` (back to waiting; next run plans them, or R11); bags with the driver →
`returning` (not an attempt) and the order retried as in R10. Every action writes `admin.audit_log` through fleet's
`recordAudit` and is listed in the route's activity.

## R9. Driver steps

**Decision** (FR-019-FR-030): routes on the driver service (shared gateway), each `changeId`-idempotent (FR-027) like the
deleted work routes were:

- `GET /driver/v1/route` - today's routes (current first, finished after), the next run time or "No more runs today".
- `POST /driver/v1/stops/{id}/arrive`.
- `POST /driver/v1/stops/{id}/pickup` `{changeId, reads[], missing[]}` - reads judged through `recordReads` (surface
  `driver_app`, step `pickup`: accepted only for a live bag of a package of this route at this stop's warehouse in
  `ready_for_pickup | returned`; else `belongs_elsewhere | not_on_this_work | already_counted | not_found`); the stop
  completes only when every expected bag is accepted or listed missing (else 409 `parcels_unaccounted` with the codes);
  hand-overs through `recordHandovers` (step `pickup`, route id); packages → `with_driver`; when every package of an order
  is `with_driver`, the customer is told `order_out_for_delivery`.
- `POST /driver/v1/stops/{id}/proof/presign` (the deleted 049 upload, under `proof/<stopId>/…`).
- `POST /driver/v1/stops/{id}/deliver` `{changeId, proof}` - refused while a pickup of the route is unfinished (409
  `pickups_first`); hand-overs (step `deliver`), packages `delivered`, `delivery_proof` row, customer `order_delivered`.
- `POST /driver/v1/stops/{id}/fail` `{changeId, reason, note?, photoKey?}` - R10.
- `POST /driver/v1/location`; `GET /driver/v1/history`, `GET /driver/v1/history/{routeId}` (FR-032).

Each step accepts an optional `location`. Refusals are 409/422, never 401/403 (124's rule for the app's HTTP client).
**End duty / switch driver / hand over phone** refuse with 409 `route_unfinished` while the driver has a `started` route
with bags on board or an open return stop (FR-030), in the one duty writer (`shared/lib/driver-duty.ts`) and phones'
session end; with a `planned` route they succeed and release it (`releaseRoute`, FR-030a).

**Announcements** (after commit, every step): `announceOrder` for the customer's order page, `announceMoves` for the
packages (warehouse `orders`, ops `orders` + `dispatch`), the driver's own `work`. `change-map.guard.test.ts` lists the
new routes.

## R10. Failed drop, return stops, retry, could not deliver

**Decision**:
- **Fail** (FR-033, FR-034a): in one transaction - lock the order row; insert `delivery_attempt` (reason from the existing
  five, note required for `other`, photo key required unless `other`); drop stop `failed`; every package `with_driver →
  returning`; add a `return` stop for each warehouse with bags on board unless the route already has an open one for it
  (placed after the last drop, nearest-next from the last drop); attempts = count of the order's `delivery_attempt` rows.
  If attempts ≥ `attempts_limit` → `order.could_not_deliver_at = now()` (the refund follows, below); else customer
  `order_delivery_failed`.
- **Return completes** (FR-035, FR-040): B's return scan calls `routing/returns.ts` `afterReturnScan(tx, packageIds, now)`
  in its transaction: (1) a package that just became `returned` whose order is `could_not_deliver` → `could_not_deliver`
  (B's edge `returned → could_not_deliver`); (2) when every live package of a not-could-not-deliver order is `returned`, the
  order moves to `nextDeliveryDay(now, inputs, {ignoreLimit: true})` through the one day writer `changeDeliveryDay` with a
  new actor kind `retry` (which tells the customer `order_delivery_changed`); (3) each open return stop at this warehouse
  whose route's returning bags there are all back → `done`; a route with every stop settled → `finished`.
- **Could not deliver refund** (FR-038): a new method `refundService.couldNotDeliver(orderId)` - kind `item`, every line's
  unrefunded quantity, reason `could_not_deliver`, actor kind `system`, `onDispute: 'hold'`, `skipStockReturn: true`
  (goods are disposed), idempotency key `cnd:<orderId>`; the delivery and small-order fee lines are not refunded. It tells
  the customer `order_not_delivered` (with the amount in the email) instead of `tellRefunded`. **Called only by commerce's
  existing `refund-reconcile-scheduled` job** (every 5 minutes): a new step issues it for each order with
  `could_not_deliver_at` set and no `could_not_deliver` refund. The driver and fleet stacks hold no payment secret and
  stay that way - the platform's three money-moving services (commerce, orders, shop) are unchanged. A crash anywhere
  leaves the order marked and the next pass refunds it. 20 duplicate fails → one attempt row (changeId) and one refund
  (key) (SC-008).
- **Returned bags' attempt number** (B): `shop/src/returns/repository.ts` counted an attempt per move into `returning`;
  C moves packages to `returning` without an attempt too (route ended, bag missing), so the list reads the order's
  `delivery_attempt` count, and its next step ("Will be retried" / "dispose") reads `order.could_not_deliver_at`.

**Rationale**: the attempt count is derived (one fact, rows); the order's state change is a timestamp, not a new
`order.status` value, because `order.status` is the payment lifecycle read by every money path.
**Alternatives**: `order.delivery_attempts` counter (rejected: two places for one count); refund when the bags are back
(rejected in the spec's Assumptions).

## R11. Exceptions are derived, not stored

**Decision** (FR-006, FR-048): a "Not delivered today" exception is an Effy, paid, not-cancelled, not-review order with
`delivery_date ≤ today`, `could_not_deliver_at IS NULL`, no live drop stop and no package `with_driver | delivered |
returning | returned`, whose day's last run TIME has passed (whatever that run's state) or whose date is past. Its reason
is its latest `delivery_run_waiting` row (or `waiting_for_rest` / `became_complete_late` / `run_not_planned`). "Retrying" =
not delivered, not could not deliver, and at least one attempt OR any package `returning | returned` from a route; its
"why" is `failed_drop` (latest attempt) or the drop stop's `removed_reason` (`route_ended`, `bag_missing`). Customers of
a no-attempt return get no failure notice; the retry day's `order_delivery_changed` tells them. "Bags not back" when a
package has been `returning` > 24 h. "Could not deliver" = `could_not_deliver_at` set, with
the refund's status. The planner, after the last run, calls `tellRunningLate` once per order (`notify` dedupe scope
`late:<orderId>:<date>`), emits `ExceptionsOpen` and `ExceptionsOverThreshold` (count > `exceptions_alert_threshold`).
Staff actions reuse existing routes: `POST /orders/v1/orders/{id}/delivery-day` (A) and `POST /orders/v1/orders/{id}/cancel`.

**Rationale**: resolving an exception is changing the order (its day or its cancellation); a stored exception row would be
a second copy to close. **Alternative**: an `delivery_exception` table (rejected: needs its own writer and reconcile).

## R12. One migration, and what it drops

**Decision**: `db/migrations/20261220090000_runs_routes.sql`; dev order data may be purged first (operator), but the
migration does not need it: the dropped tables have no live writers.
- **Add** (`route.run_id` is nullable only for a review set's demo route: CHECK `run_id IS NOT NULL OR review_set IS NOT
  NULL`): `delivery_settings.run_times`, quarters (`quarters_address` nullable, `quarters_latitude/longitude` nullable -
  a run refuses to plan without them), `max_stops_per_route` 25, `average_speed_kmh` 30, `minutes_per_pickup` 5,
  `minutes_per_drop` 4, `road_factor` 1.3, `balance_weight` 0.5, `exceptions_alert_threshold` 10, `location_fresh_minutes`
  15; tables `delivery_run`, `delivery_run_waiting`, `route`, `route_stop`, `delivery_attempt`, `driver_location`;
  `order.could_not_deliver_at`; function `postcode_point`; refund reason `could_not_deliver`, actor kind `system`;
  `order_delivery_day_change.actor_kind` + `retry`; notification types (R14); fulfillment event `bag_missing`.
- **Re-point**: `label_read.round_id` → `route_id`, `package_handover.round_id` → `route_id` (FK to `route`); hand-over and
  read steps become `pack, pickup, courier_handover, deliver, return` (+ `lookup` for reads) - `collect`, `checkin`, `load`
  go; existing rows with old steps are deleted (dev data is dummy). `delivery_proof` is dropped and re-created on
  `route_stop` (methods `photo, signature, code, contactless`; the old CHECK lacked `code`).
- **Drop**: every R0 table, `round_opens_at`, the four timing columns, the eleven old driver notification types (R14) and
  their rows.
- **Down**: re-creates the dropped tables empty (shape only), reverses columns and checks.

## R13. The driver app

**Decision**: `features/route/` (data, domain, presentation: `RouteScreen`, `PickupScreen` on the existing `core/scan`
panel, `DropScreen`, `FailSheet`, `ReturnStopScreen`; `ProofFlow` and `SignaturePad` moved from `features/delivery`),
`features/today/` rebuilt (next run, "No route yet", the route's summary), `features/history/` on routes, `core/location/`
(`expect`/`actual` `LocationProvider`: Android `LocationManager` current location, iOS `CLLocationManager`
when-in-use; permission rationale in a `DriverSheet`). Deleted: `features/collection`, `features/delivery`,
`features/manifest`, `core/map/RunMap*`, every "hub", "collection", "round", "At hub", "Out for delivery" string.
Offline: the `PendingAction` kinds become `arrive | pickup | deliver | fail | location`; the proof outbox keeps working
with stop ids. The wire contract `contract-driver/` is regenerated from the rewritten `driver-contract.ts`.
`AndroidManifest.xml` gains `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`; `Info.plist` gains
`NSLocationWhenInUseUsageDescription`. Guards: `driver-guard.sh`, `check-driver-delivery-words.sh` (adds "round",
"collection", "hub"), `check-warehouse-words.sh` (already covers the app).

## R14. Notifications and live updates

**Decision** - driver (push + inbox): `route_assigned` ("Your route is ready" / "{n} drops - first pickup {warehouse}"),
`route_changed`, `route_withdrawn`, `driver_routes_today` (catch-up; replaces `driver_runs_today`); destination `route`
(replaces `run` in the driver destination list and the app's `Opening`). Deleted (eleven): `run_assigned`, `run_changed`,
`run_withdrawn`, `run_opens_soon`, `run_open`, `run_overdue`, `run_go_ahead`, `returns_due`, `delivery_report_closed`,
`package_hold_settled`, `driver_runs_today` (+ their settings rows, words, thread rules). Customer: `order_out_for_delivery` (title "On the way"),
`order_delivered`, `order_delivery_failed` ("We couldn't deliver your order today" / "We'll try again on the next delivery
day."), `order_delivery_changed` (retry day, A's), `order_running_late` ("Your order is running late" / "We'll be in
touch."), new `order_not_delivered` (important, email: "We couldn't deliver your order" / "We're refunding your items.").
Warehouse: new `shop_bag_missing`. Customer stage gains `could_not_deliver` ("Couldn't be delivered" / "We're refunding
your items"); `attempt_failed`'s note is reworded.

**Live**: no new kind. Back-office Dispatch and Exceptions map `dispatch` (ops) to their query keys; the driver app
re-reads its route on `work`; warehouse screens keep `orders`. PRD C-25's `routes`/`batch` are covered by these (an update
carries only a kind; a second kind for the same screens adds nothing).

## R15. Documents

`driver-handbook/v2.md` (routes, quarters, pickups with every bag, drops, fails and return stops, attempts, location),
`driver-privacy/v3.md` (location while on duty, latest only, cleared at shift end, used to plan a later route, foreground
only - replaces v2's "does not track your location"), `delivery-policy/v2.md` and terms keep A's attempts wording
(`[GAP]`s stay for legal review). `make legal-docs ENV=dev` publishes (operator).

## R16. Gateways, telemetry, alarms

- Routes: driver (shared) +9 → **192 → 201**; fleet (staff) +8 (incl. the route activity drawer's
  `GET /fleet/v1/routes/{id}/activity`, answered by `activityResponse` - CLAUDE.md 104), admin (staff) +2 → **201 → 211**
  (70%). Under 75%: no
  move (C-27). `path-assignment.md` updated.
- Metrics: `Effy/Fleet` `RunPlanned{late}`, `RunPlanFailed`, `RunDrops`, `RunLeftovers{reason}`, `PlanMillis`,
  `ExceptionsOpen`, `ExceptionsOverThreshold`; `Effy/Driver` `PickupCompleted`, `DropDelivered`, `DropFailed{reason}`,
  `CouldNotDeliver`, `LocationReported{fresh}`.
- Alarms: `RunPlanFailed > 0` and `ExceptionsOverThreshold > 0` (fleet stack resources); the planner's failed invocations
  in `infra/envs/dev/background-functions.tf` (required by `background-alarms.contract.test.ts`; operator `make apply`).
- PostHog: driver app `route_opened`, `pickup_completed`, `drop_delivered`, `drop_failed{reason}`,
  `location_permission{granted}`; back-office `dispatch_drop_moved`, `run_replanned`, `route_ended`, `exception_resolved`.

## R17. Review sets (C-24)

`review/demo-routes.ts` (in `@effy/edge-shared/review`): for each review driver of a set that is on, while the driver has
no `planned | started` demo route, the upkeep makes demo orders (review orders already have no packages - 129 - so demo
routes are built from **demo packages** created for the route only, at the set's demo warehouse, with bags) and writes a
route (`route.review_set`) through `store.ts` with one pickup and three drops in the demo postcode. Demo steps go through
the same step writers; for a `review_set` route, fail/deliver tell nobody, refund nothing and skip the attempts rule.
Real `planRun` excludes review drivers, review orders and review routes; Dispatch and Exceptions filter them out
(`realOrderSql`, a new `realRouteSql`). `review-ready`, `review-check` (asserts a demo route per driver) and `seed-fleet`
updated; idle demo routes are replaced after `REVIEW_DEMO_IDLE_HOURS`.
