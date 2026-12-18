# Contract: Staff change an order's day (orders, staff gateway)

## `POST /orders/v1/orders/{orderId}/delivery-day`

Roles: admin, manager, csa. Body:

```ts
interface ChangeDeliveryDayRequest {
  day: string;            // yyyy-mm-dd, Effy's clock
  reason: string;         // 1..500 chars, trimmed
  expectedDay: string;    // the day the page showed (stale-page guard)
}
```

200 → the order detail DTO (below). Refusals (409 problem `{ code }`, nothing written):

| `code` | When |
|--------|------|
| `day_change_not_allowed` | not a paid Effy order, or cancelled, delivered, or any package with a driver |
| `delivery_day_stale` | `expectedDay` ≠ the order's day now |
| `already_that_day` | `day` = the current day |
| `day_closed` | closed weekday, closed date, or a warehouse in the order closed or paused that day |
| `day_out_of_range` | before the earliest day F1 allows (fullness ignored) or more than 30 days ahead |

422 for a malformed day or reason. After commit: `announceOrder` (customer + ops + the order's shops) and
`notify(order_delivery_changed)` to the customer (push + inbox + email per their choices; a service notification).

## `GET /orders/v1/orders/{orderId}/delivery-day/options?from=&to=` → `{ days: { day: string; open: boolean; full: boolean }[] }`

The staff day picker: every day in the range with whether it can be chosen (`open`) and whether it is over the limit
(`full`, shown as information only). Range ≤ 31 days. *(One route; counts toward the staff gateway.)*

## Order detail DTO, delivery part (back-office)

```ts
interface StaffOrderDeliveryDTO {
  deliveredBy: "Effy driver" | "Courier";      // DELIVERED_BY_WORDS
  type: "effy" | "courier";
  day: string | null;                          // effy
  dayLine: string | null;                      // arrivesLine words as of now
  choice: "next" | "chosen" | null;
  courierEstimate: string | null;
  fee: { lines: DeliveryFeeLineDTO[]; totalAmount: string; breakdown: StoredFeeBreakdown };
  canChangeDay: boolean;
}
```

Removed from the staff order DTO and list: window, promise, ASAP estimate, courier service, collection mode, consignment,
hand-off, arrival, "due out", hub-late / courier-problem views and counts, `OrderDeliveryMoveDTO`, compensation preview.

## Activity

`order_delivery_day_change` rows appear in the order's activity drawer: "Delivery day changed from Fri 19 Dec to Mon 22 Dec
- {reason} - {staff name}" (or "- payment completed after the day" for `checkout`).
