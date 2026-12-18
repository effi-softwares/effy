# Data Model: Warehouse Console (134)

One migration: `db/migrations/20261219090000_warehouse_console.sql` (Goose, one transaction, with a Down). No order purge:
existing dev rows are mapped deterministically. Code names stay `shop`; users read "Warehouse".

## Changed: `public.shop` (warehouse) - B-02

| Column | Type | Rule |
|--------|------|------|
| `latitude` | `numeric(9,6)` NULL | −44 ≤ lat ≤ −10 |
| `longitude` | `numeric(9,6)` NULL | 112 ≤ lng ≤ 154 |

CHECKs: `shop_location_pair_ck` (both or neither), `shop_location_au_ck` (the bounds), `shop_active_location_ck`
(`status <> 'active' OR latitude IS NOT NULL`).

Migration order: add columns → fill missing locations from the shop's `postcode` (most-addressed `public.locality` row with
a point, as `coverage_computed_distance_km` picks it) → add the CHECKs (fails loudly if an active shop still has none).

## Changed: `public.shop_fulfillment` (package) - B-03, B-08, B-09

**Status** (`shop_fulfillment_status_check` replaced):

```
pending · received · picking · ready_for_pickup · returned · with_driver · delivered · returning ·
could_not_deliver · sent_by_courier · cant_supply · withdrawn
```

Removed: `collected` (rows → `with_driver`), `unfulfillable` (rows → `cant_supply`, reason `other`, note = the old reason).

| Column | Change | Rule |
|--------|--------|------|
| `unfulfillable_reason` | **renamed** `cant_supply_reason`; values `supplier_out`, `damaged`, `discontinued`, `other` | `shop_fulfillment_cant_supply_ck`: `(status = 'cant_supply') = (cant_supply_reason IS NOT NULL)` |
| `cant_supply_note` | **new** `text` NULL | ≤ 300 chars, non-blank when set; required when reason `other` |
| `cant_supply_by_staff_id` | **new** `uuid` NULL → `shop_staff(id)` | set with the reason |
| `courier_sent_at` | **new** `timestamptz` NULL | `shop_fulfillment_sent_ck`: `status <> 'sent_by_courier' OR courier_sent_at IS NOT NULL` |
| `courier_sent_by_staff_id` | **new** `uuid` NULL → `shop_staff(id)` | set with `courier_sent_at` |
| `courier_tracking_url` | **new** `text` NULL | `^https://`, ≤ 500 chars |

**Transitions** (`fulfillments/types.ts` `LEGAL_TRANSITIONS`, the one table):

| From | To | Who |
|------|----|-----|
| `pending` | `received` (implicit on open) | shop |
| `received` | `picking` | shop |
| `picking`, `returned` | `ready_for_pickup` (ready gate) | shop |
| `ready_for_pickup` | `picking` (the one reversal) | shop |
| `ready_for_pickup` (courier order) | `sent_by_courier` | shop (Sent) |
| `pending`, `received`, `picking`, `ready_for_pickup` | `cant_supply` | shop - **only through Can't supply** (R5), never the status route |
| any not-departed | `withdrawn` | cancellation (`cancelOrder`) |
| `returning` | `returned` | shop (return scan, every live bag back) |
| `ready_for_pickup`, `returned` | `with_driver` | spec C |
| `with_driver` | `delivered`, `returning` | spec C |
| `returned` | `could_not_deliver` | spec C (attempts limit) |

`REQUESTABLE_TRANSITIONS` on `POST /shop/v1/fulfillments/{id}/status` = `picking`, `ready_for_pickup` (no longer
`unfulfillable`). **Departed** (blocks cancellation and can't supply) = `with_driver`, `delivered`, `sent_by_courier`,
`returning`, `returned`, `could_not_deliver`. **Still coming** (batch, buy list, pack sheets) = everything except
`cant_supply`, `withdrawn`.

## Changed: `public.fulfillment_item` - R8

Drop `unavailable_quantity` (and its CHECKs). "Packed short" no longer exists.

## Changed: `public.package_handover`, `public.label_read` - B-09, B-12

No schema change. Sent writes `package_handover(step 'courier_handover', handover_method 'manual', actor_kind
'shop_staff')` per live bag; the return scan writes `label_read(surface 'shop_web', step 'return')` and
`package_handover(step 'return', actor_kind 'shop_staff')`. `package_handover.step` drops `shop_pickup` (unused since A);
`collect`, `checkin`, `load` stay until spec C rewrites driver steps.

## Changed: `public.fulfillment_event` - activity

`event_type` gains `cant_supply`, `courier_sent`, `tracking_changed`, `bag_returned` (CHECK widened). Rows are
append-only, as today.

## Changed: `public.refund`

`reason` gains `cant_supply` (the cancellation refund caused by Can't supply; `actor_kind = 'shop'`, `actor_sub` = the
staff member's sub). A disputed payment writes it `held` (130).

## Dropped - B-04, B-18, R8, Clarification 2

| Object | Why |
|--------|-----|
| `public.shop_run_figures` | collection-run figures (B-04) |
| `shop_sales_hour.cant_supply_units` | units short from picks (R8); `cant_supply` (orders) stays, now counted from `cant_supply` packages |
| `shop_picker_day.cant_units` | units short from picks (R8) |
| `shop_attention_state.kind` value `refund_proposed` | proposals gone (CHECK narrowed; rows deleted) |
| `public.refund_proposal_dismissal` | proposals gone, with `POST /orders/v1/orders/{orderId}/proposals/{orderItemId}/dismiss` |
| notification types `order_items_unavailable`, `shop_refund_proposed` | rows deleted from `notification` (dev) and the type CHECK if one exists |

## Not stored (derived)

| Thing | How it is read |
|-------|----------------|
| **Batch** for (shop, day D) | Effy: `order.delivery_date = D`; courier: paid in `(cutoff(D−1), cutoff(D)]`; fixed when `now ≥ cutoff(D)` (`days.ts` `cutoffInstant`); "added after the cut-off" / "moved away" from `paid_at` and `order_delivery_day_change` (R2) |
| **Buy list** | Σ over the batch's still-coming order lines by variant: `quantity`, `to_buy_quantity`, unknown count (R3) |
| **Pack sheet** | a package's lines with `to_buy_quantity` (R4) |
| **Waiting for the rest** | this package `ready_for_pickup`/`returned` and another live package of the order still preparing |
| **Order complete** | every still-coming package `ready_for_pickup` or `returned` (Effy) |
| **Attempt number** | count of the package's `state_changed` events to `returning` |
| **Courier tracking (customer)** | `courier_tracking_url` of each courier package, in send order, only when none is unsent |

## Seeds and scripts

- `db/seeds/*shops*` / dev seed: every seeded warehouse gets a location (from its postcode's locality); seed names say
  "warehouse" where a name is shown.
- 129 review upkeep (`@effy/edge-shared/review`): a demo shop is created with a location from its postcode.
- `scripts/purge-orders.sh`, `reset-dev-data.sh`: drop `shop_run_figures` from their lists.

## Down

Restores the old status list (rows `with_driver` → `collected`, `cant_supply` → `unfulfillable` with the note as reason;
`returning`/`returned`/`could_not_deliver`/`sent_by_courier` → `ready_for_pickup`), re-adds `unavailable_quantity`,
`cant_supply_units`, `cant_units` (0) and an empty `shop_run_figures`, and drops the new columns and CHECKs.
