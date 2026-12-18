# Data Model: Delivery Days and Checkout (133)

One migration: `db/migrations/20261218090000_delivery_days.sql`. Raw SQL, Goose Up/Down, PostgreSQL 16. It refuses to
run while any order exists (run `make purge-orders ENV=dev` first; research R15). Names in **bold** are new.

---

## 1. `delivery_settings` (one row, `id = 1`)

| Column | Type | Rule | Source |
|--------|------|------|--------|
| **`cutoff_time`** | `time` NOT NULL default `11:00` | 00:00-23:59 | FR-025 |
| **`daily_order_limit`** | `integer` NOT NULL default `1000` | 1-100000 | FR-003 |
| **`days_ahead`** | `integer` NOT NULL default `7` | 0-30 | FR-002 |
| **`attempts_limit`** | `integer` NOT NULL default `3` | 1-10 (used by spec C) | FR-025 |
| `closed_weekdays` (renamed from `standard_no_delivery_weekdays`) | `smallint[]` | ISO 1-7, never all seven | FR-025 |
| `courier_offered` (kept, research R6) | `boolean` NOT NULL default `false` | the courier switch | FR-012 |
| **`courier_estimate`** | `text` NOT NULL default `'usually 3-5 business days'` | trimmed, 1-80 chars | FR-015 |
| **`pricing_latitude`**, **`pricing_longitude`** | `numeric(9,6)` NOT NULL | lat −90..90, lng −180..180 | FR-027 |
| **`cost_driver_per_hour`**, **`cost_van_per_hour`** | `numeric(12,2)` NOT NULL default 36.00 / 18.00 | ≥ 0 | FR-027 |
| **`cost_drops_per_hour`** | `numeric(6,2)` NOT NULL default 5 | > 0 | FR-027 |
| `vehicle_check_required`, `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`, `checkin_overdue_min` | kept | spec C drops the last four (C-04) | - |
| `updated_by`, `updated_at` | kept | | |

**Dropped** (A-01): `hub_latitude`, `hub_longitude`, `sameday_prep_buffer_min`, `slot_hold_min`, `sameday_hub_turnaround_min`,
`effy_lookahead_days`, `courier_when_no_windows`, `courier_collection_default`, `legacy_orders_alert_days`, `asap_estimate`
and their checks. The pricing point is initialised from the hub coordinates in the same statement before they are dropped.

Every change is audited through the existing settings audit (admin) and shown in the settings' activity drawer.

## 2. **`delivery_closed_date`** (renamed from `delivery_non_delivery_date`)

| Column | Type | Rule |
|--------|------|------|
| `day` | `date` PK | on Effy's clock |
| `note` (renamed from `label`) | `text` | NULL or 1-200 chars |
| `created_by`, `created_at` | kept | |

## 3. `shop_closed_day`, `shop.paused_*` (unchanged)

Read by `days.ts` (a basket's warehouses) and, as now, by `shopSellingSql` (off sale while paused or closed today).

## 4. `delivery_fee_plan`

| Change | Detail |
|--------|--------|
| Drop `today_premium_amount` and its three checks | A-07 |
| **`max_parcel_grams`** `integer` | NULL for `effy`; NOT NULL and 1-100000 for `courier` (check `delivery_fee_plan_parcel_ck`); launch 22000 |
| `delivery_fee_plan_courier_shape_ck` | rewritten: courier has no small-order fields and a `max_parcel_grams`; effy has none |
| Activation gap (service rule) | courier: heaviest weight band `upper_grams` ≥ `max_parcel_grams` |

`delivery_distance_band`, `delivery_weight_band`: unchanged. One active plan per kind: unchanged (partial unique index).
Drop table `delivery_slot_premium`.

## 5. `delivery_zone_postcode` (the list; name kept, A-05)

| Change | Detail |
|--------|--------|
| Drop `zone_id` (and FK), `today_offered` | groups and the "today" switch go |
| Keep `postcode` (unique), `distance_km`, `distance_source` (`computed` / `manual`), `distance_review`, `review_only`, `added_by`, timestamps | |

Drop table `delivery_zone` (groups). `driver_zone_capability.zone_id` loses its FK in the same statement (`DROP TABLE …
CASCADE` drops only the constraint); the column and table go in C-04. Every row's `zone_id` is set NULL first, so a
clearance now reads "everywhere" until C (dev only).

## 6. `order`

| Column | Type | Rule |
|--------|------|------|
| **`delivery_date`** | `date` | NULL for courier; required when `status = 'paid' AND delivery_type = 'effy'` (`order_paid_effy_day_ck`); NULL when `delivery_type = 'courier'` (`order_courier_no_day_ck`) |
| **`delivery_choice`** | `text` | `next` \| `chosen`; NOT NULL exactly when `delivery_date` is NOT NULL (`order_delivery_choice_ck`) |
| `delivery_type` | kept | `effy` \| `courier`; set by checkout before payment; `order_paid_delivery_type_ck` kept |
| `courier_estimate` | kept | the wording sold; NOT NULL exactly for courier (`order_courier_estimate_ck` kept) |
| `delivery_fee_amount`, `delivery_fee_breakdown`, `delivery_discount_amount` | kept | breakdown loses window/premium keys |

**Dropped** (A-02, R8): `delivery_promise`, `asap_estimate`, `courier_service_id`, `courier_collection`,
`delivery_type_reason` and their checks (`order_asap_estimate_ck`, `order_courier_collection_ck`,
`order_delivery_promise_ck`, `order_delivery_promise_effy_ck`, `order_delivery_type_pair_ck`,
`order_delivery_type_reason_ck`).

**Index** (R2): `order_delivery_day_load_idx ON "order" (delivery_date) WHERE delivery_type = 'effy' AND status IN
('pending_payment','paid') AND review IS NULL`.

**Day load** (derived, never stored): count of orders matching that index's predicate for a date.

### State of an order's day

```
(no day)  --intent: Effy, day held under the day lock-->  pending_payment + delivery_date   (counts)
pending   --paid-->                                        paid + delivery_date              (counts)
pending   --abandoned (113) / failed-->                    failed | canceled                 (stops counting)
paid      --cancelled-->                                   canceled                          (stops counting)
paid      --staff change day / late payment (R3)-->        paid + new delivery_date          (counts on the new day)
```

## 7. `order_item`

| Column | Type | Rule |
|--------|------|------|
| **`to_buy_quantity`** | `integer` | NULL = size not counted (untracked) or not yet paid; else 0..`quantity` (`order_item_to_buy_ck`); written once, at payment |

## 8. **`order_delivery_day_change`** (append-only)

| Column | Type | Rule |
|--------|------|------|
| `id` | `uuid` PK | |
| `order_id` | `uuid` → `order` ON DELETE CASCADE | |
| `from_date`, `to_date` | `date` NOT NULL | differ |
| `actor_kind` | `text` | `staff` \| `checkout` (R3) |
| `actor_sub` | `text` | staff sub; NULL for checkout |
| `reason` | `text` | 1-500 chars for staff; NULL for checkout |
| `created_at` | `timestamptz` default now() | |

Index `(order_id, created_at)`. `REVOKE UPDATE, DELETE` from the service roles (append-only by grant). One writer:
`changeDeliveryDay` (`@effy/edge-shared/delivery`). Read by the order activity source and erasure's scan (the staff reason
is free text).

## 9. Functions

| Function | After |
|----------|-------|
| `coverage_for_postcode(p_postcode text, p_review boolean default false)` | returns `(kind text, reason text, distance_km numeric)`; `effy` when listed (and not `review_only` for a non-review customer), else `courier` when `courier_reaches_postcode` = `courier_offered`, else `none` |
| `courier_reaches_postcode(p)` | `unknown_postcode` (not in `locality`) \| `courier_off` \| `courier_not_ready` \| `courier_offered`; no exclusions |
| `courier_delivery_state()` | `courier_off` \| `courier_not_ready` (no active courier plan) \| `courier_offered`; no courier services |
| `coverage_computed_distance_km(p)` | haversine from `pricing_latitude/longitude` (was the hub) |
| `courier_parcel_collection` | **dropped** |

## 10. Dropped outright (A-03, A-04, A-08, R8)

Tables: `delivery_slot`, `delivery_slot_booking`, `delivery_slot_premium`, `order_package_delivery`, `courier_service`,
`courier_consignment`, `courier_consignment_event`, `carrier_handoff`, `order_courier_collection_change`,
`delivery_override`, `courier_excluded_postcode`, `delivery_zone`, `stock_hold`, `order_delivery_type_change`.

Column `housekeeping_settings.stock_hold_min` (114).

Points: `courier_override_compensation` is removed from `points_entry_reason_check` (no writer remains and the purge
leaves no row carrying it).

Notification types removed from the catalogue: `order_with_courier` (B-17 brings "Sent by courier" back with B's words).

## 11. Grants and roles

- `effy_shopper` (commerce, storefront): SELECT on `delivery_settings`, `delivery_closed_date`, `shop_closed_day`,
  `delivery_zone_postcode`, `delivery_fee_plan` + bands; INSERT/UPDATE on `order` as today; no access to
  `order_delivery_day_change` except INSERT through finalize's R3 path (commerce runs finalize).
- Staff services: as today; `order_delivery_day_change` INSERT + SELECT only.

## 12. Seed (`db/seeds/047_delivery_dev.sql`, rewritten; A-46)

Settings at the launch values (FR-041); pricing point = Effy's dev pricing location; the active Effy plan and courier plan
with the PRD's bands (courier step 0.50, floor 11.50, cap 150.00, `max_parcel_grams` 22000); the postcode list with computed
distances; `courier_offered = true`. No windows, runs, groups or courier services.
