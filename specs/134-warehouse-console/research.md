# Research: Warehouse Console (134)

Decisions taken while planning, against the tree as spec A (133) left it on 2026-12-18. Operator rule for every open
choice: **do what is simple**. Each decision names the PRD task(s) it serves.

## R0. What the tree has now (baseline for B)

| Area | State after A | B's job |
|------|---------------|---------|
| shop routes | `collection/*`, `POST fulfillments/{id}/courier-handover`, `lib/courier-pickup.ts`, the next-collection rule are **gone** (A, R1) | nothing more to delete for B-10 at the route level |
| `shop_fulfillment.status` | `pending, received, picking, ready_for_pickup, collected, delivered, unfulfillable, withdrawn`; `unfulfillable_reason` | new state list (R1) |
| `shared/src/status/*` | `packageStatus` still joins `driver_round`, `round_stop`, `round_package`, `hub_checkin`, `package_hold`, `delivery_attempt_failure`, `package_arrival` - tables spec C drops | status from the package's own state only (R1) |
| `shop/src/today/board.ts` | still reads collection rounds ("what the driver took") | rebuilt on the batch (R12) |
| `shop/src/insights/rollup.ts` | writes `shop_run_figures` from collection rounds | table and figure deleted (R12) |
| `shop/src/pick-lists` | `MAX_PICK_LISTS = 100`, only `pending`/`received` packages | pack sheets over the batch, no cap (R4) |
| `shop/src/fulfillments` | `unfulfillable` moves no money; "a person decides the refund" (`lib/refund-proposals.ts`, attention `refund_proposed`, `shop_refund_proposed`); short picks (`fulfillment_item.unavailable_quantity`) empty the shelf and tell the customer `order_items_unavailable`; `promise.ts` = ready within 60 min of payment, "at risk" | can't supply cancels and refunds (R5); short picks and the promise deleted (R8) |
| shop refunds | `POST /shop/v1/orders/{orderId}/refunds` (manager refunds lines of their share) | deleted (Clarification 2) |
| payments | `refundService.cancel` → `cancelOrder` locks the order, withdraws every package, releases promotion uses, refunds the remainder card + points; refuses while disputed; refuses after `collected`/`delivered` | reused for can't supply (R5) |
| labels | `recordReads` (steps incl. `return`, surface `shop_web`), `recordHandovers` (steps incl. `courier_handover`, `return`; actor `shop_staff`) | reused for Sent and the return scan (R6, R7) |
| words | shop-web title "Effy Shop", manifest "Effy Shop Console"; ~290 shop-web, ~500 back-office, ~40 driver-app user-facing "shop" strings; `check-shop-delivery-words.sh` | rename + one guard (R9) |
| back-office | `/shops`, `/shops/$shopId` (list, detail, opening panel, roster, stock panel); tours `shops`, `shop` | `/warehouses`; location fields (R10) |
| gateways | shared 186, staff 202, catalogue 45 of 300 (deployed 2026-12-18) | shared +6 (R13) |

## R1. A package's status is its own stored state (B-03, B-16)

**Decision**: `shop_fulfillment.status` becomes the single fact a package's status is read from. Its values:

| Stored state | Written by | Word |
|--------------|-----------|------|
| `pending`, `received`, `picking` | payment, shop | Preparing |
| `ready_for_pickup` | shop (Mark Ready) | Ready |
| `returned` | shop (return scan, R7) | Ready ("Back from a failed delivery") |
| `with_driver` | spec C (pickup) | With driver |
| `delivered` | spec C (drop) | Delivered |
| `returning` | spec C (failed drop) | Returning |
| `could_not_deliver` | spec C (attempts limit) | Could not deliver |
| `sent_by_courier` | shop (Sent, R6) | Sent by courier |
| `cant_supply` | shop (Can't supply, R5) | Cancelled ("Couldn't supply") |
| `withdrawn` | cancellation | Cancelled ("Cancelled by the customer" / "Cancelled by Effy" / "Another part couldn't be supplied") |

`collected` and `unfulfillable` are removed (B-03). `with_driver` and `could_not_deliver` are added now (not only the four
B-03 names) so B owns the whole state list and C only writes states; this replaces `collected` one-for-one.

`packageStatus` becomes a pure map of `(status, cancelReason)` → `PackageStatusView`; `PACKAGE_STATUS_FACTS` shrinks to the
package row plus the order's cancellation cause. Every join to round, hub, hold, attempt and arrival tables goes - which also
removes B's readers of tables C drops (C-04).

**Rationale**: one stored state is one writer per transition and one place to read; the derived-from-rounds design existed
because the hub model had several actors per package. **Alternatives**: keep facts-derived status and add the new facts
(rejected: keeps C's tables alive in B's code); a new status column (rejected: two facts for one thing).

The driver name on `with_driver` is null until C (C's route knows the driver). `bagsHeld` goes (C-04 drops `package_hold`).

## R2. The batch is derived, never stored (B-05)

**Decision**: a warehouse's batch for day D is computed at read time:
- **Effy packages**: `order.delivery_date = D`, order paid (or cancelled after being paid - shown as cancelled).
- **Courier packages**: the order was paid in `(cutoff(D − 1), cutoff(D)]` (the first cut-off after payment; FR-022).
- **Fixed** when `now ≥ cutoff(D)`; `fixedAt = cutoff(D)`. `cutoff(D)` comes from the one day module
  (`@effy/edge-shared/delivery` `days.ts` - a new exported `cutoffInstant(day, settings)`), never recomputed elsewhere.
- **Added after the cut-off**: paid after `cutoff(D)` (A's R3 late confirmation) or moved to D by a day-change record created
  after `cutoff(D)`.
- **Moved away**: a day-change record from D created after `cutoff(D)` - listed with "Moved to Fri 19 Dec" (rows come from
  `order_delivery_day_change`).

**Rationale**: no table, no job at the cut-off, no second copy of the day. A later change of the cut-off setting moves a past
batch's "fixed at" time - accepted (display only). **Alternatives**: a `batch` table written by a scheduled job at each
cut-off (rejected: a job, a writer and a reconcile for no behaviour the spec needs).

## R3. Buy list (B-06)

**Decision**: one SQL read over the batch's live order lines (packages not `cant_supply`/`withdrawn`), grouped by
`(variant_id)` with the line's own `product_name`, `variant_label`, `storage_class` as sold: `quantity = Σ oi.quantity`,
`toBuy = Σ oi.to_buy_quantity` over lines where it is known, `unknown = count(lines where to_buy_quantity IS NULL)` →
"Check the shelf". Sorted by storage (Frozen, Chilled, Room temperature - `STORAGE_WORDS`), then name. The list is read-only;
printing is the web page's print sheet. **Rationale**: `to_buy_quantity` was written at payment (A, R7); the buy list just sums
it. **Alternative**: recompute from today's shelf (rejected: the list would change under the person shopping).

## R4. Pack sheets = pick lists over the batch, no cap (B-07)

**Decision**: `GET /shop/v1/pick-lists` takes `date` (the batch) or `fulfillmentId` (one sheet) and a cursor (`after`,
`limit` ≤ 250); the console fetches every page and prints once. `MAX_PICK_LISTS` and the "N more not printed" reply are
deleted. A sheet covers every package of the batch still in the warehouse (`pending`, `received`, `picking`,
`ready_for_pickup`, `returned`); each line carries `toBuy` and the sheet marks it "Not on shelf - buy from supplier".
**Rationale**: the existing route already produces sheets; paging keeps one response well under the gateway limit at 1,000
packages (SC-002). **Alternative**: a new route (rejected: two sheet builders).

## R5. Can't supply goes through the one cancellation (B-08)

**Decision**: `POST /shop/v1/fulfillments/{id}/cant-supply {reason, note?}` (roles `shop_manager`, `shop_staff`) calls
`refundService.cancel` with a new optional `cantSupply: { fulfillmentId, shopId, staffId, reason, note }`. Inside
`cancelOrder`'s existing transaction (order row lock first, as today):
1. the package must belong to the caller's shop; the order must be `paid`;
2. **departed** widens to any package in `with_driver`, `delivered`, `sent_by_courier`, `returning`, `returned`,
   `could_not_deliver` → `NotCancellableError` (409 `already_left`);
3. this package → `cant_supply` with `cant_supply_reason` / `cant_supply_note` (one statement, CHECK-paired); every other
   live package → `withdrawn` (as today); `fulfillment_event` rows as today;
4. promotion uses released (as today); the refund row is the cancellation refund with `actor_kind = 'shop'` and reason
   `cant_supply`;
5. **disputed payment (130)**: for a `cantSupply` cancel the order is cancelled and the refund recorded `held` (130's shop
   rule) instead of throwing `PaymentDisputedError`.

An already-cancelled order answers 409 `already_cancelled` to the shop (spec US4 s6), never a second refund (the order row
lock and `AlreadyCancelledError` already guarantee one). Customer: new type `order_not_supplied` (replaces
`order_cancelled` for this cause; words "Order cancelled" / "We couldn't supply your order. We're refunding you in full.");
other warehouses: new `shop_order_cancelled` to the staff of every other shop on the order; announcements as `cancel` does
(`announceOrder`, shops + drivers + ops + customer).

Reasons: a fixed list in `@effy/shared-types/warehouse-words.ts` - `supplier_out`, `damaged`, `discontinued`, `other` (note
required for `other`).

**Rationale**: money logic lives once (Principle III / CLAUDE.md "Money logic lives once"); `cancelOrder` already has the
lock, the withdrawals, the points split and the promotion release. **Alternatives**: a shop-side cancel that calls refund
pieces (rejected: second cancellation path); keep `unfulfillable` and add auto-refund later (rejected: no legacy).

## R6. Courier: Sent with an optional link (B-09)

**Decision**: `GET /shop/v1/courier` - courier packages of the shop that are `ready_for_pickup` (to send, oldest paid first,
with recipient name, delivery address, bag count) plus those sent in the last 14 days. `POST
/shop/v1/fulfillments/{id}/courier-sent {trackingUrl?}`:
- from `ready_for_pickup` on a courier order → `sent_by_courier`, `courier_sent_at`, `courier_sent_by_staff_id`,
  `courier_tracking_url`; every live bag gets a `package_handover` row, step `courier_handover`, method `manual`, actor
  `shop_staff` (the one hand-over writer);
- on a package already `sent_by_courier` → replaces the link only (event `tracking_changed`), no notification;
- `trackingUrl`: absolute `https://` URL, ≤ 500 characters, else 422 `tracking_url_invalid`.

The customer is told once per order, when no courier package of the order is left unsent (per-order advisory lock, like
`notifyPackedWhenLast`): new type `order_sent_by_courier` ("Your order is on its way" / "It was sent by courier. Tap to track
it."). The customer order DTO gains `courierTracking: string[]` (links only, in send order; empty → "Tracking will follow by
email"), filled only when every part is sent (Clarification 1). **Alternative**: a carrier integration (rejected: D12).

## R7. Return scan (B-12; edge with C-15, C-20)

**Decision**: `POST /shop/v1/returns/scan {reads: LabelReadDTO[]}` records each read through `recordReads` (surface
`shop_web`, step `return`, a judge: the bag is live, belongs to a package of the caller's shop in `returning`, else
`belongs_elsewhere` / `not_on_this_work` / `not_found`), and each accepted bag through `recordHandovers` (step `return`,
actor `shop_staff`; a repeat `changeId`/bag records nothing new). When every live bag of a package has a `return` hand-over
newer than the package's last move to `returning`, the package moves to `returned` in the same transaction (event
`state_changed`) and the change is announced (shop `orders`, ops `orders` + `dispatch`) for C to act on. `GET
/shop/v1/returns` lists `returning` packages (bags expected, bags in) and those returned or `could_not_deliver` in the last
14 days, with the attempt number (count of the package's moves to `returning`) and the next step ("Will be retried" /
"Could not deliver - dispose of the goods").

Putting a package in `returning`, the retry day and `could_not_deliver` are C's (FR-030). In B they are produced only by test
fixtures. **Alternative**: a `bag_return` table (rejected: the hand-over record already is one, append-only and guarded).

## R8. Ready, completion, and what goes with short picks (B-11)

**Decision**: Mark Ready keeps its gate (every live bag printed, pack-scanned where required; `labels_not_printed`,
`bags_not_packed`). On success, when no live package of the order is still preparing, the order is complete: the existing
`announceMoves` tells shop + ops `orders`; B adds ops `dispatch` (fleet's kind) so C's planner and back-office hear it. No new
live kind (C-25 adds `routes`/`batch` if C needs them).

Deleted with "packed short" (spec correction 3): the pick's `unavailable_quantity` (column, DTOs, UI), `emptyShelfFromPick`,
`tellItemsUnavailable` and `order_items_unavailable` (+ email template), `lib/refund-proposals.ts`, attention kind
`refund_proposed`, `shop_refund_proposed`, the back-office per-order proposals panel. Picks keep `gathered_quantity` and the
pick note.

Deleted with the placement promise (spec correction 4): `fulfillments/promise.ts`, `DeliveryPromise.readyBy`, `atRisk`, the
queue's at-risk styling. The queue orders by delivery day (courier: batch day, R2), then order number.

## R9. "Warehouse" everywhere, held by one guard (B-01, B-14)

**Decision**:
- Every user-facing string in shop-web, back-office, `@effy/web-kit`, staff/customer emails, notification words, server
  refusal messages of the `shop`, `admin` and `orders` services, and the driver app says "warehouse". Identifiers, routes,
  table/column names, the Cognito pool, roles (`shop_manager`) and file names stay `shop`.
- shop-web: `<title>Effy Warehouse</title>`, manifest `name` and `short_name` "Effy Warehouse"; nav group "Warehouse".
- New guard `scripts/check-warehouse-words.sh` (run in CI with the other word guards): fails a string literal or JSX text,
  outside tests and comments, that contains a space and the word `shop`/`shops` (any case), or is exactly `Shop`/`Shops`;
  `shopping`/`shopper` never match. Scope: `apps/shop-web/src`, `apps/back-office/src`, `packages/web-kit/src`,
  `packages/emails/templates`, `apis/edge-api/shared/src/notifications`, `apis/edge-api/{shop,admin,orders}/src` (not
  tests), `apps/driver-mobile/shared/src/commonMain`. An allow-list file holds named exceptions with a reason each.
- Documents (128): `refunds-returns` v3 ("until we start preparing it" - a customer document never names a warehouse),
  `driver-privacy` v2 and `driver-terms` v2 ("warehouses"); `[GAP]`-free changes, published by `make legal-docs`. The
  driver **handbook** describes the hub operation throughout and is rewritten in spec C.
- `check-shop-delivery-words.sh` also fails "At hub", "Out for delivery", "With carrier", "collection run", "Next
  collection" on warehouse screens (B-16).

**Rationale**: a mechanical guard is how this repo keeps words (constitution Principle II, prior word guards).

## R10. Warehouse location (B-02, B-15)

**Decision**: `shop.latitude`, `shop.longitude` `numeric(9,6)`; CHECKs: both or neither; latitude −44 to −10, longitude 112
to 154 (Australia; a swapped pair falls outside); `status <> 'active' OR latitude IS NOT NULL`. The migration first fills
any missing location from the shop's postcode in `public.locality` (the platform's own place data, the same source A's
distances use), then adds the CHECKs - so it fails loudly if an active shop still has none. The admin create/update routes
take `latitude`/`longitude`; activating without one is 409 `location_required`; clearing an active one is 422. The 129 review
upkeep that creates demo shops writes a location from its postcode the same way. Back-office: `/warehouses`,
`/warehouses/$shopId`; the detail page's edit form gains a Location field pair (decimal degrees, paste-friendly "lat, lng").
**Alternative**: a geocoding service (rejected: D23).

## R11. Words and twins (B-16, B-17)

**Decision**:
- `@effy/shared-types/package-status.ts`: `PackageStatus` = `preparing, ready, with_driver, delivered, returning,
  could_not_deliver, sent_by_courier, cancelled`; `STATUS_WORD`, `STATUS_TONE` (`ready` warning, `with_driver`/`returning`
  brand... see contracts/words.md); `leastAdvanced` keeps "cancelled only when all are"; `problem` is gone.
- The driver app reads the server-sent `word` (as now); it has no word table of its own - its milestone enum in
  `Delivery.kt` loses removed values. No Kotlin status twin is added (the PRD's "Kotlin twins" is satisfied by the server
  word; simpler).
- Customer `OrderStage` gains `sent_by_courier` ("Sent by courier" / "On its way with the courier"); ranked with
  `on_the_way`; `order-stage.fixtures.json` + `OrderStageWords.kt` updated. `returning`/`could_not_deliver` map to
  `attempt_failed` until C words them.
- New `@effy/shared-types/warehouse-words.ts`: `WAREHOUSE_WORDS` ("Courier - send by hand", "Not on shelf - buy from
  supplier", "Can't supply", "Waiting for the rest of the order", "Not final", "Added after the cut-off", "Check the shelf",
  …), `CANT_SUPPLY_REASONS`, `cantSupplyConfirm`. Stock words: "None on shelf" / "Low on shelf" replace "Out of stock" /
  "Below reorder point" on warehouse and back-office screens and in `shop_out_of_stock` / `shop_low_stock` titles.

## R12. Today and Insights (B-13, B-18, B-04)

**Decision**: `GET /shop/v1/today` keeps its route and is rebuilt: today's batch summary (preview/fixed, `cutoffAt`, counts
by word, waiting-for-the-rest count, courier to send, bags coming back) + the sections that survive (new orders, team,
stock alerts). `today/board.ts`'s collection-run and courier-pickup blocks, `NeedsYou`'s refund proposals and Panels' run
rows are deleted. Insights: `shop_run_figures` dropped with its rollup step and the Service page's "ready when the driver
came" figure; short-pick figures (`shop_picker_day` units not found, quality "short picks") dropped with R8. Activity: the
"collection" and "arrival" sources go; new entries "Marked ready", "Sent by courier", "Couldn't supply", "Bag returned".

## R13. Gateway count (Principle III)

Shared gateway: **+7 −1 = +6** (new: `batch`, `batch/buy-list`, `fulfillments/{id}/cant-supply`, `courier`,
`fulfillments/{id}/courier-sent`, `returns/scan`, `returns`; − `orders/{orderId}/refunds`; the `pick-lists` and `today`
routes change in place). 186 → **192 of 300**. Staff gateway **−1** (the proposal dismiss route, R8): 202 → **201**.
Catalogue unchanged. `gateway-capacity.contract.test.ts`
and `docs/api/path-assignment.md` updated.

## R14. Live updates (071)

No new kind. Shop screens (batch, buy list, pack sheets, courier, returns, Today) re-read on the shop channel's `orders`
(and `stock` where they show shelf counts); back-office order pages on ops `orders`; C's planner/dispatch on ops `dispatch`.
Each new writer announces after commit; `change-map.guard.test.ts` gains the four new write routes.

## R15. Tours (106, 107)

shop-web (words pinned in `specs/106-guided-tours/spec.md`): **new** `batch`, `buy-list`, `pack-sheets`, `courier`,
`returns` (v1); **rewritten, version raised** `welcome`, `today`, `orders-queue`, `orders-table`, `order`, `availability`,
`insights-service`, `insights-stock`, `team`, `notifications`, `settings-notifications`, `settings-printing` - every tour
whose words say "shop". Back-office (pinned in `specs/107-backoffice-guided-tours/spec.md`): `shops` → `warehouses`, `shop`
→ `warehouse` (new keys, v1), plus every other tour whose words say "shop" (version raised). Exact words:
[contracts/words.md](contracts/words.md) §Tours.

## R16. Observability (Principle VII)

EMF (`Effy/Shop`): `CantSupply{reason}`, `CourierSent{link: yes|no}`, `BagsReturned{outcome}`, `PackSheetsPrinted`;
`OrdersCancelled{actor: shop}` comes from the refund service. No new alarm: a failed can't-supply refund is already caught by
the refund failure alarms. PostHog (shop-web taxonomy): `batch_opened`, `buy_list_printed`, `pack_sheets_printed`,
`cant_supply_confirmed {reason}`, `courier_sent {with_link}`, `return_scanned {outcome}`.

## R17. Data change and rollout (B-19)

One migration `20261219090000_warehouse_console.sql` (data-model.md): no order purge (state mapping is deterministic:
`collected` → `with_driver`, `unfulfillable` → `cant_supply` with reason `other`). Rollout (operator):
**migration → shop → commerce → orders → admin → customer-web → shop-web → back-office → driver app and customer app
builds → `make legal-docs ENV=dev`**. The shop stack must follow the migration at once (it reads the new states); commerce
carries the customer's new stage and tracking links; the apps take the new words.
