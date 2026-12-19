# Data Model: Runs, Routes and Failed Deliveries (135)

One migration: `db/migrations/20261220090000_runs_routes.sql` (research R12). Effy's clock (`OPERATING_TZ`) for every date.

## Settings - `delivery_settings` (one row)

| Column | Type | Default | Rule |
|--------|------|---------|------|
| `run_times` | `time[]` | `{13:00,15:00}` | 1-8 entries, sorted, distinct (CHECK); each > `cutoff_time` (admin validation, R4 - a cross-column CHECK would refuse the tests' 23:59 cut-off) |
| `quarters_address` | `text` | NULL | ≤ 200 chars, display only |
| `quarters_latitude`, `quarters_longitude` | `numeric(9,6)` | NULL | both or neither; Australia bounds; a run refuses to plan while NULL |
| `max_stops_per_route` | `int` | 25 | 1-100 (counts drops) |
| `average_speed_kmh` | `numeric(5,1)` | 30 | 5-120 |
| `minutes_per_pickup`, `minutes_per_drop` | `numeric(4,1)` | 5, 4 | 0-60 |
| `road_factor` | `numeric(3,2)` | 1.30 | 1.00-3.00 |
| `balance_weight` | `numeric(4,2)` | 0.50 | 0-10 |
| `exceptions_alert_threshold` | `int` | 10 | 0-1,000 |
| `location_fresh_minutes` | `int` | 15 | 1-120 |

Dropped: `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`, `checkin_overdue_min`. Kept and read:
`attempts_limit` (A), `vehicle_check_required`, `cutoff_time`.

## `delivery_run`

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `run_date` | date | |
| `run_time` | time | unique (`run_date`, `run_time`) |
| `status` | text | `scheduled` → `planned` \| `could_not_plan`; `could_not_plan` → `planned` (Plan now) |
| `planned_at` | timestamptz | set on `planned` |
| `late` | boolean | planned > 5 min after its time |
| `reason` | text | `could_not_plan` only: `quarters_not_set` \| `settings_missing` \| `failed` \| `missed` (still scheduled at midnight) |
| `planned_by_sub` | text | NULL = the schedule; staff sub for re-plan / Plan now |

The day's last run = the row with the greatest `run_time` for that date.

## `delivery_run_waiting`

What a run could not place, and why. PK (`run_id`, `order_id`). `reason` ∈ `waiting_for_rest`, `no_driver`,
`no_van_can_carry`, `too_many_stops`, `shift_time`, `no_location`. Rewritten for a run on re-plan.

## `route`

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `run_id` | uuid FK `delivery_run` NULL | NULL only for a demo route: CHECK `run_id IS NOT NULL OR review_set IS NOT NULL` |
| `number` | int | 1..n within the run (display "Route 3") |
| `driver_id` | uuid FK `driver` | |
| `vehicle_id` | uuid FK `vehicle` | |
| `status` | text | `planned` → `started` (first arrive/pickup) → `finished`; `planned` → deleted on re-plan, on its driver going off duty, or at midnight (its drops released); `planned \| started` → `ended` (back-office) |
| `start_kind` | text | `quarters` \| `location` \| `last_stop` |
| `start_latitude`, `start_longitude` | numeric(9,6) | |
| `length_km`, `minutes` | numeric(7,2), int | as planned (re-computed on a move) |
| `grams` | int | |
| `chilled`, `frozen` | boolean | carries such goods |
| `review_set` | text NULL | `apple` \| `google` for a demo route (R17); NULL for real work |
| `started_at`, `finished_at`, `ended_at` | timestamptz | |
| `ended_reason`, `ended_by_sub` | text | `ended` only (reason required) |

Index: one live route per driver - unique (`driver_id`) WHERE `status IN ('planned','started')`.

## `route_stop`

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `route_id` | uuid FK `route` ON DELETE CASCADE | |
| `seq` | int | order on the route; unique (`route_id`, `seq`) deferrable (re-sequencing) |
| `kind` | text | `pickup` \| `drop` \| `return` |
| `shop_id` | uuid FK `shop` | `pickup`, `return` |
| `order_id` | uuid FK `order` | `drop` |
| `status` | text | `pending` → `arrived` → `done`; drop: → `failed`; drop/pickup: → `removed` (released, R7/R8) |
| `removed_reason` | text | `reopened` \| `cancelled` \| `day_changed` \| `moved` \| `bag_missing` \| `route_ended` \| `driver_off_duty` \| `day_over` |
| `arrived_at`, `finished_at` | timestamptz | |
| `change_id` | uuid | the step that finished it (idempotency) |

Checks: kind ↔ (`shop_id` / `order_id`) present. Index: one live drop per order - unique (`order_id`) WHERE
`kind = 'drop' AND status IN ('pending','arrived')`; one open return stop per (route, shop).

**Bags on a route** are not stored separately: the bags a pickup expects are the live `package_parcel` rows of the route's
drop orders' packages at that stop's warehouse; their state follows `package_handover` rows with `route_id` (`pickup`,
`deliver`, `return`).

## `delivery_attempt` (replaces `delivery_attempt_failure`)

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `order_id` | uuid FK `order` | |
| `stop_id` | uuid FK `route_stop` | unique (one failure per drop stop) |
| `driver_id` | uuid FK `driver` | |
| `reason` | text | `nobody_home` \| `wrong_address` \| `customer_refused` \| `access_blocked` \| `other` |
| `note` | text | required for `other`; ≤ 500; cleared by customer erasure |
| `photo_key` | text | `proof/<stopId>/…`; required unless `other` |
| `failed_at` | timestamptz | device time if given, else now |
| `change_id` | uuid | unique |

An order's attempts = `count(*)` of its rows. Append-only by grant.

## `delivery_proof` (re-created on `route_stop`)

`id`, `stop_id` (FK `route_stop`, unique), `method` (`photo` \| `signature` \| `code` \| `contactless`), `media_key`,
`note`, `captured_by_driver_id`, `captured_at`, `change_id`. Photos and signatures under `proof/<stopId>/`; 122's 180-day
erasure keeps working on the prefix.

## `driver_location`

`driver_id` PK FK `driver`, `latitude`, `longitude` numeric(9,6), `accuracy_m` int NULL, `recorded_at` timestamptz.
One row per driver (upsert). Written only while on duty; deleted when duty ends and at a driver's departure erasure (131).

## Changed tables

- `order`: + `could_not_deliver_at timestamptz` (set once, by the fail writer). Attempts are derived.
- `order_delivery_day_change.actor_kind`: + `retry` (a failed order back in its warehouses).
- `package_handover`: `round_id` → `route_id` (FK `route`); step ∈ `pack, pickup, courier_handover, deliver, return`.
- `label_read`: `round_id` → `route_id`; step ∈ `pack, pickup, deliver, return, lookup`.
- `refund`: reason + `could_not_deliver`; actor kind + `system`.
- `fulfillment_event.event_type`: + `bag_missing`, `picked_up`.
- `notification.type`: − the eleven driver types in research R14 (incl. `driver_runs_today`); + `route_assigned`, `route_changed`, `route_withdrawn`,
  `driver_routes_today`, `order_not_delivered`, `shop_bag_missing`.
- `notification_preference` / driver settings rows for deleted kinds: deleted.

## Package state edges written by C (B's `LEGAL_TRANSITIONS`, unchanged)

```
ready_for_pickup | returned ──pickup──▶ with_driver ──deliver──▶ delivered
                                          │
                                          └──fail / bag missing elsewhere / route ended──▶ returning ──return scan (B)──▶ returned
returned ──(order could not deliver)──▶ could_not_deliver
ready_for_pickup ──bag missing at this stop──▶ picking   (B's reversal)
```

## Order lifecycle seen by routes

```
paid + every package packed ─▶ planned (live drop) ─▶ on the way (every package with_driver) ─▶ delivered
        │                           │                        │
        │ not planned by last run   │ released (R7)          └─▶ failed ─▶ returning ─▶ back ─▶ next day ─▶ planned …
        ▼                           ▼                                   └─(attempts = limit)─▶ could not deliver (refund)
 "Not delivered today" (derived)   waiting
```

## Dropped

Tables `driver_round`, `round_stop`, `round_package`, `round_sequence_waiver`, `dispatch_wave`, `hub_checkin`,
`delivery_collection_run`, `driver_zone_capability`, `assignment_exclusion`, `package_hold`, `delivery_attempt_failure`,
`package_arrival`, `parcel_return`; function `round_opens_at`; the four timing settings.

## New SQL function

`public.postcode_point(p text) RETURNS TABLE(latitude numeric, longitude numeric)` - the postcode's locality with
coordinates, most addresses first, then name (R3); `coverage_computed_distance_km` calls it.
