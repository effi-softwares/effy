# Contract: back-office routes (135) - fleet, admin, orders, commerce, shop

Staff gateway, back-office authorizer, staff record authority (119). Types in `@effy/shared-types/runs.ts` (new; replaces
`dispatch.ts`) and `routing-settings.ts` (new). Problem shape `{code, message, fields?}`. Every write records an audit row
and announces ops `dispatch` (+ driver `work` for drivers affected) after commit.

Roles: read - `admin`, `manager`, `csa`; write (move, re-plan, end, settings) - `admin`, `manager`.

## fleet (new, 8)

### `GET /fleet/v1/runs?date=YYYY-MM-DD`
```ts
interface RunsDayDTO {
  date: string; isDeliveryDay: boolean;
  runs: Array<{
    runId: string | null;                      // null before the planner made today's rows
    runTime: string; isLast: boolean;
    status: "scheduled" | "planned" | "could_not_plan";   // reason incl. "missed"
    plannedAt: string | null; late: boolean; reason: string | null;   // words in RUN_WORDS
    routes: RouteSummaryDTO[];
    waiting: Array<{ orderId: string; orderNumber: string; postcode: string;
                     reason: WaitingReason; stillPacking: string[] /* warehouse names, back-office only */ }>;
  }>;
  driversWithoutRoute: Array<{ driverId: string; name: string;
    why: "no_van" | "van_payload_missing" | "vehicle_check" | "on_route" | "available";
    locationShared: boolean }>;                // false → "Location not shared"
}
interface RouteSummaryDTO {
  routeId: string; number: number; driver: { id: string; name: string };
  van: { id: string; registration: string; payloadKg: number; chilled: boolean; frozen: boolean };
  status: "planned" | "started" | "finished" | "ended";
  startKind: "quarters" | "location" | "last_stop";            // last_stop → "Location not shared"
  pickups: number; drops: number; done: number; failed: number;
  lengthKm: number; minutes: number; kg: number; chilled: boolean; frozen: boolean;
}
type WaitingReason = "waiting_for_rest" | "no_driver" | "no_van_can_carry" | "too_many_stops" | "shift_time" | "no_location";
```

### `GET /fleet/v1/routes/{routeId}` → `RouteDetailDTO`
Summary + `stops[]` (kind, warehouse name or order number + suburb + postcode, bags, status, arrived/finished times,
outcome incl. failure reason, proof available). No activity here (CLAUDE.md 104). Review routes → 404.

### `GET /fleet/v1/routes/{routeId}/activity` (+ the activity drawer's query: search, type, dates, paging, CSV)
Answered by `@effy/edge-shared` `activityResponse` over a route activity source (planned, moved, re-planned, stop
arrived/finished/failed, released, ended); opened from the route page's head with `ActivityLogDrawer`. Listed in
`activity.guard.test.ts`.

### `GET /fleet/v1/stops/{stopId}/proof` → `{url, method, capturedAt}` (signed, 5 min; audited `driver.proof.viewed`)

### `POST /fleet/v1/stops/{stopId}/move` → `RunsDayDTO`
`{toRouteId: string | null, reason?: string}` (`null` = back to waiting). Refusals: 409 `route_started` (either route),
409 `different_run`, 409 `move_breaks_van` `{fields: [{field: "payload" | "chilled" | "frozen" | "stops"}]}`,
409 `not_a_drop`.

### `POST /fleet/v1/runs/{runId}/replan` → `RunsDayDTO`
Re-plans a `planned` run's not-started routes and waiting orders, or plans a `could_not_plan` run ("Plan now").
Refusals: 409 `run_not_today`, 409 `run_scheduled` (its time has not come), 409 `quarters_not_set`.

### `POST /fleet/v1/routes/{routeId}/end` → `RouteDetailDTO`
`{reason: string}` (1-300). Refusals: 409 `route_settled`.

### `GET /fleet/v1/exceptions?date=YYYY-MM-DD&list=not_delivered|retrying|could_not_deliver` (+ `parseListQuery`)
```ts
interface ExceptionRowDTO {
  orderId: string; orderNumber: string; deliveryDate: string; customerSuburb: string;
  list: "not_delivered" | "retrying" | "could_not_deliver";
  reason: WaitingReason | "became_complete_late" | "run_not_planned" | null;   // not_delivered
  why: "failed_drop" | "route_ended" | "bag_missing" | null; // retrying
  attempts: number; attemptsLimit: number;                  // retrying, could_not_deliver
  bags: "returning" | "back" | "not_back" | null;           // retrying ("not_back" after 24 h)
  nextDate: string | null;                                   // retrying
  refund: { status: RefundStatus; amount: string } | null;  // could_not_deliver
}
```
Actions link to existing order routes: `POST /orders/v1/orders/{id}/delivery-day` (A; "Move to next delivery day"
pre-selects the next open day) and `POST /orders/v1/orders/{id}/cancel` (full refund incl. fee).

## admin (new, 2)

### `GET /admin/v1/delivery/routing` / `PUT /admin/v1/delivery/routing`
```ts
interface RoutingSettingsDTO {
  quarters: { address: string | null; lat: number; lng: number } | null;
  maxStopsPerRoute: number; averageSpeedKmh: number; minutesPerPickup: number; minutesPerDrop: number;
  roadFactor: number; balanceWeight: number; exceptionsAlertThreshold: number; locationFreshMinutes: number;
}
```
422 per field with its range (data-model.md). Audited; announces ops `dispatch`.

## admin (changed)

- `GET/PUT /admin/v1/delivery/settings` (A): + `runTimes: string[]` ("HH:MM"). 422 `run_times_invalid` (empty, > 8,
  duplicate), 409 `run_time_before_cutoff` (names the time) - also when the cut-off moves.
- `POST /admin/v1/delivery/coverage/postcodes`: 422 `postcode_location_unknown`.

## orders (changed)

- `POST /orders/v1/orders/{id}/delivery-day`: 409 `order_with_driver` while any package of the order is `with_driver`
  (refused by this staff route only; the retry writer is never refused); releases a planned drop.
- `POST /orders/v1/orders/{id}/cancel`: releases a planned drop; refused after pickup (as B's `already_left`).
- `GET /orders/v1/orders/{id}`: + `delivery: { route: {routeId, number, driverName, runTime} | null; attempts: number;
  attemptsLimit: number; couldNotDeliverAt: string | null }`; package rows carry `driverName` for `with_driver`.
- Order activity: route planned, picked up, delivered, failed (reason), returned, retry day, could not deliver, refund.

## commerce (changed - customer order DTO)

- `stage` + `could_not_deliver`; `attempt_failed` note reworded (words.md). No route, driver, attempt count or warehouse
  in the customer DTO.

## shop (changed)

- `POST /shop/v1/returns/scan`: also completes return stops, retries the order or marks it could not deliver (research
  R10) - same request and response.
- `GET /shop/v1/batch`: package `status.driverName` stays null for warehouses.
- Reopening a Ready package releases its order from a planned route (research R7).
