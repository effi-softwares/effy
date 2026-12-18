# Contract: back-office and customer changes - 134

## Admin service (staff gateway) - warehouses (B-02, B-15)

Paths keep `/admin/v1/shops…` (code name). Write = admin | manager, as today.

| Route | Change |
|-------|--------|
| `GET /admin/v1/shops` | rows gain `latitude`, `longitude` (string decimals or null); list labels say "warehouse" |
| `GET /admin/v1/shops/{shopId}` | gains `latitude`, `longitude` |
| `POST /admin/v1/shops` | body accepts `latitude`, `longitude` (both or neither); a new warehouse starts as it does today |
| `PATCH /admin/v1/shops/{shopId}` | accepts `latitude`, `longitude`; clearing them on an active warehouse → 422 `location_required_while_active` |
| `POST /admin/v1/shops/{shopId}/status` | to `active` without a location → 409 `location_required` ("Add the warehouse's location before activating it") |

Validation: decimal degrees, ≤ 6 places; latitude −44…−10, longitude 112…154 → else 422 `location_out_of_range` ("That
location is outside Australia - check latitude and longitude are not swapped"). Every change is in the warehouse's audit log
(existing `/audit`). Refusal messages say "warehouse".

## Orders service (staff gateway) - order page (B-08, B-11)

| Route | Change |
|-------|--------|
| `GET /orders/v1/orders/{orderId}` | each package: status from the 8-word list, `warehouseName`, `ready: boolean`, `cantSupply: {reason, note, staffName, at} \| null`, `courier: {sentAt, trackingUrl} \| null`; the order gains `cancelCause: "customer" \| "effy" \| "cant_supply" \| null` and `cantSupplyWarehouse: string \| null`; no `proposals` |
| `GET /orders/v1/orders` (list) | package status facet uses the 8 words |
| `GET /orders/v1/orders/{orderId}/activity` | entries "Couldn't supply - {warehouse} - {reason}", "Sent by courier", "Marked ready - {warehouse}", "Bag returned" |
| `POST /orders/v1/orders/{orderId}/proposals/{orderItemId}/dismiss` | **removed** |

## Commerce service (shared gateway) - the customer's order (B-09, B-17)

| Shape | Change |
|-------|--------|
| customer order DTO (`GET /commerce/v1/orders`, `/orders/{id}`) | `stage` may be `sent_by_courier`; gains `courierTracking: string[]` (links only; filled only when every courier part is sent; empty → "Tracking will follow by email"); no warehouse name, count or per-part status |
| `CommerceDto.kt` | regenerated (`commerce-contract:gen`) |

## Notifications (one catalogue, `@effy/edge-shared/notifications`)

| Type | Audience | Category | Title / body | Destination | Channels |
|------|----------|----------|--------------|-------------|----------|
| `order_not_supplied` **new** | customer | `important` (required, cannot be turned off) | "Order cancelled" / "We couldn't supply your order. We're refunding you in full." | the order | inbox, push, email (template `order-not-supplied`) |
| `order_sent_by_courier` **new** | customer | `important` | "Your order is on its way" / "It was sent by courier. Tap to track it." | the order | inbox, push, email (template `order-sent-by-courier`, with the links) |
| `shop_order_cancelled` **new** | shop staff of every other warehouse on the order | orders | "Order cancelled" / "Stop packing order {number}." | the order in the console | inbox, push |
| `order_items_unavailable` | - | - | **removed** (+ email template `order-items-unavailable`) | | |
| `shop_refund_proposed` | - | - | **removed** | | |
| `shop_out_of_stock` / `shop_low_stock` | shop | stock | titles → "None on shelf" / "Low on shelf"; bodies "A product has none on the shelf." / "A product is low on the shelf." | | |

Lock screens carry no amount, item, warehouse or reason (existing rule).

Category words (`notification-categories.ts` + fixtures): shop `orders` → "New orders to pack and orders cancelled."; shop
`stock` → "Products low or none on the shelf."; customer `important` description unchanged.
