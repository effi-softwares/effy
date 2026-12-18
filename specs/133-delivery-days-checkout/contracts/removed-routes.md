# Contract: Routes removed and added by 133

Removed routes return nothing after their stack deploys (no stubs, no redirects). Each removal deletes its handler, its
`serverless*.yml` entry, its client method (`@effy/api-client` / app repositories), its screen and its tests.

## Staff gateway

| Stack | Removed | Added |
|-------|---------|-------|
| admin | `POST/PATCH/DELETE /admin/v1/delivery/coverage/groups[/{groupId}]` (3), `PUT …/coverage/courier` (1), `GET/POST/PUT /admin/v1/delivery/courier-services[/{id}]` (3), `POST/DELETE …/coverage/courier/exclusions[/{postcode}]` (2), `GET/POST/DELETE /admin/v1/delivery/collection-runs[/{runId}]` (3) - **12** | `POST /admin/v1/delivery/closed-dates`, `DELETE /admin/v1/delivery/closed-dates/{day}` - **2** |
| orders | `POST …/fulfillments/{id}/handoff`, `PUT …/consignment`, `POST …/consignment/events`, `POST …/consignment/label`, `GET/POST …/orders/{id}/delivery-move`, `POST …/orders/{id}/delivery-window`, `PUT …/orders/{id}/courier-collection`, `POST …/fulfillments/{id}/arrival`, `GET /orders/v1/handovers` (fed only the deleted Courier queue) - **10** | `POST /orders/v1/orders/{orderId}/delivery-day`, `GET /orders/v1/orders/{orderId}/delivery-day/options` - **2** |
| fleet | `GET /fleet/v1/hub/expected`, `POST …/hub/checkins`, `GET/POST/PATCH …/delivery-slots[/{slotId}]` (3), `GET/PUT …/delivery-days`, `POST/DELETE …/delivery-days/dates[/{day}]` (4), `GET/POST/DELETE …/drivers/{id}/capabilities[/{capabilityId}]` (3), `GET …/exceptions`, `POST …/exceptions/{id}/resolve`, `POST …/held-packages/{holdId}/resolve`, `GET …/dispatch/day`, `GET …/dispatch/windows`, `GET …/dispatch/rounds/{id}`, `POST …/dispatch/rounds/{id}/{reassign,unassign,reorder,waive-sequence}` (4), `POST …/dispatch/rounds/{roundId}/return`, `GET …/dispatch/packages/{packageId}/drivers`, `POST …/dispatch/packages/{packageId}/{assign,unassign}` (2), `GET …/coverage`, `GET …/readiness`, `GET /fleet/v1/overview` (read only collection runs; the Overview is rebuilt on orders, duty and settings) - **29**; the `plan-waves` schedule | - |

Staff gateway net: **−47 routes** (51 removed, 4 added; 202 / 300 after 133). `gateway-capacity.contract.test.ts` and
`docs/api/path-assignment.md` are updated with the new counts.

## Shared gateway

| Stack | Removed | Added |
|-------|---------|-------|
| driver | `GET /driver/v1/today`, `GET …/collection/runs/{runId}`, `GET …/collection/runs/{runId}/stops/{stopId}`, `POST …/collect`, `POST …/hub/checkin`, `GET …/delivery/runs/{runId}`, `POST …/delivery/runs/{runId}/{return,load}`, `GET …/delivery/drops/{dropId}`, `POST …/delivery/drops/{dropId}/{status,fail}`, `POST …/delivery/drops/{dropId}/proof/presign`, `POST …/delivery/drops/{dropId}/proof`, `GET /driver/v1/history`, `GET /driver/v1/history/{kind}/{id}` - **15** | - |
| shop | `POST /shop/v1/fulfillments/{id}/courier-handover` - **1**; `GET /shop/v1/today` loses its collection and courier blocks (fields removed, route kept) | - |
| commerce | - (quote and intent change shape) | - |

Changed during the build (2026-12-18): the drop proof and driver history routes were to stay for C, but both read the
work, round and window records the migration drops, so they went with them; the proof storage helpers stay and C rebuilds
delivery with proof (C-13, C-17) and history on its own records.

Kept on purpose: every duty, vehicle, phone, PIN, notification and avatar route; fleet drivers, vehicles, holdings, duty,
phones, review, reports, shops pack-scanning.

## Live updates (071)

`change-map.guard.test.ts`: the new delivery-day route announces `orders` (ops), the customer's order, and the order's
shops. Kinds only used by deleted routes (`slots`, `dispatch`, `hub`) leave `features/live/routes.ts` in back-office if no
remaining route announces them.
