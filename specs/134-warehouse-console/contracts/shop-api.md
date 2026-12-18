# Contract: warehouse (shop) service - 134

Shared gateway, shop pool authorizer, record-gated as every shop route (active staff, active shop; scope from the staff
record - no request carries a `shopId`). Roles: every route below is open to `shop_manager` **and** `shop_staff`. Types live
in `@effy/shared-types/shop-batch.ts` (new) and `shop-order.ts`. Errors are the platform's problem shape `{code, message}`.
A refusal is never 401/403 except the record gate. Every write announces after commit (R14).

## New

### `GET /shop/v1/batch?date=YYYY-MM-DD`
`date` defaults to today on Effy's clock; past days and up to today + `daysAhead` allowed, else 422 `date_out_of_range`.

```ts
interface ShopBatchDTO {
  date: string;                       // YYYY-MM-DD
  state: "preview" | "fixed";
  cutoffAt: string;                   // ISO instant of that day's cut-off
  fixedAt: string | null;             // = cutoffAt when fixed
  closed: { reason: "closed_day" | "paused" } | null;   // this warehouse that day
  counts: { total: number; byStatus: Record<PackageStatus, number>; effy: number; courier: number; waitingForRest: number };
  packages: ShopBatchPackageDTO[];    // order number ascending; never paged (≤ a day's limit)
}
interface ShopBatchPackageDTO {
  fulfillmentId: string;
  orderNumber: string;
  deliveredBy: "effy_driver" | "courier";        // words: DELIVERED_BY_WORDS / "Courier - send by hand"
  status: PackageStatusView;                       // forShop: driverName always null
  bagCount: number | null;                         // live bags once any is printed
  waitingForRest: boolean;
  change: null | { kind: "added_after_cutoff" } | { kind: "moved_away"; toDate: string } | { kind: "cancelled" };
}
```

### `GET /shop/v1/batch/buy-list?date=YYYY-MM-DD[&toBuyOnly=true]`

```ts
interface ShopBuyListDTO {
  date: string; state: "preview" | "fixed"; fixedAt: string | null;
  rows: Array<{
    variantId: string; productName: string; sizeLabel: string | null; sku: string | null;
    storage: "frozen" | "chilled" | "ambient";     // STORAGE_WORDS
    quantity: number; toBuy: number;               // toBuy over lines where it is known
    unknownLines: number;                          // > 0 → "Check the shelf"
  }>;                                              // frozen, chilled, ambient; then name
}
```

### `POST /shop/v1/fulfillments/{id}/cant-supply`
Body `{ reason: "supplier_out" | "damaged" | "discontinued" | "other"; note?: string }` (note required for `other`, ≤ 300).

- 200 `{ orderCancelled: true, refund: { status, amount } }` - the order is cancelled; every package `cant_supply`/`withdrawn`.
- 409 `already_cancelled` - the order was already cancelled (no second refund).
- 409 `already_left` - a package of the order has left a warehouse.
- 422 `reason_invalid`, `note_required`.
- 404 shape for another warehouse's package (as every scoped read).
Money: `refundService.cancel({ …, actorKind: "shop", cantSupply })` (R5). Disputed payment → order cancelled, refund `held`.

### `GET /shop/v1/courier`

```ts
interface ShopCourierDTO {
  toSend: Array<{ fulfillmentId: string; orderNumber: string; paidAt: string; bagCount: number;
                  recipientName: string; address: AddressDTO }>;   // oldest paid first
  sent: Array<{ fulfillmentId: string; orderNumber: string; sentAt: string; sentBy: string | null; trackingUrl: string | null }>;  // last 14 days
}
```
Packages listed in `toSend` are courier orders' packages in `ready_for_pickup`. Preparing courier packages are on the batch.

### `POST /shop/v1/fulfillments/{id}/courier-sent`
Body `{ trackingUrl?: string | null; changeId: string }`.
- From `ready_for_pickup` (courier order only) → `sent_by_courier`; hand-overs per live bag (`courier_handover`).
- On `sent_by_courier` → replaces the link (`tracking_changed`), no notification.
- 409 `not_courier`, `not_ready`, `already_cancelled`; 422 `tracking_url_invalid` (`https://`, ≤ 500).
- The customer is notified (`order_sent_by_courier`) once, when no courier package of the order is unsent.

### `POST /shop/v1/returns/scan`
Body `{ changeId: string; reads: LabelReadDTO[] }` (as 090's reads: `clientReadId`, `raw`, `method`, `outcome?`, `deviceAt?`).

```ts
interface ReturnScanResultDTO {
  reads: Array<{ clientReadId: string; outcome: ReadOutcome; orderNumber: string | null;
                 packageComplete: boolean }>;   // packageComplete: every live bag of that package is back
}
```
Outcomes: `accepted`, `already_counted` (repeat), `belongs_elsewhere` (another warehouse - "This bag belongs to another
warehouse"), `not_on_this_work` (not on its way back), `voided`, `cancelled`, `not_a_label`, `not_found`.

### `GET /shop/v1/returns`

```ts
interface ShopReturnsDTO {
  coming: Array<{ fulfillmentId: string; orderNumber: string; attempt: number; bagsExpected: number; bagsIn: number }>;
  recent: Array<{ fulfillmentId: string; orderNumber: string; attempt: number; returnedAt: string;
                  next: "retry" | "dispose" }>;     // last 14 days; "dispose" = could_not_deliver
}
```

## Changed

| Route | Change |
|-------|--------|
| `GET /shop/v1/pick-lists` | → **pack sheets**: query `date` (batch) **or** `fulfillmentId`; cursor `after`, `limit` ≤ 250 (default 250); returns `{ lists, next }`; no `more` count, no `MAX_PICK_LISTS`; includes packages `pending`, `received`, `picking`, `ready_for_pickup`, `returned`; each line gains `toBuy: number \| null` |
| `POST /shop/v1/fulfillments/{id}/status` | `to` ∈ `picking`, `ready_for_pickup` only (`unfulfillable` removed); ready gate unchanged |
| `GET /shop/v1/fulfillments`, `/fulfillments/{id}`, `/orders`, `/orders/{id}` | no `promise.readyBy`, `atRisk`, `unavailableCount`/`unavailableQuantity`; gain `deliveryDay: string` (batch day), `waitingForRest`, `cantSupply: {reason, note, by, at} \| null`, `courier: {sentAt, trackingUrl} \| null`; status words from the 8-word list |
| `POST /shop/v1/orders/{id}/picks` | body loses `unavailableQuantity`; a pick never empties the shelf |
| `GET /shop/v1/today` | rebuilt: `batch` summary (as `ShopBatchDTO` without `packages`), `courierToSend`, `bagsComing`, surviving sections; no collection runs, courier pickups or refund proposals |
| `GET /shop/v1/insights` | no run figures, no units-short figures |
| `GET /shop/v1/orders/{id}/activity` | sources `collection` and `arrival` gone; entries for ready, sent, can't supply, bag returned |

## Removed

`POST /shop/v1/orders/{orderId}/refunds` (Clarification 2).
