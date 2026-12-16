# HTTP contracts: Card Disputes (130)

Types live in `@effy/shared-types/disputes.ts` (one source, Principle II). Problems use the platform's error envelope.

## Staff gateway - `orders` service

### `GET /orders/v1/disputes` - admin, manager

List per 103: `parseListQuery` (whitelisted sort ending in the id, no fixed LIMIT).

Query: `q` (order number or customer name/email), `status` (`open` | `needs_answer` | `under_review` | `won` | `lost` |
`warnings` | `all`; default `open`), `sort` (`due` default, `opened`, `amount`), `dir`, `page`, `size`.

```ts
interface DisputeListRow {
  id: string;
  orderId: string | null;          // null = order not found
  orderNumber: string | null;
  customerName: string | null;
  amount: string;                  // "84.60"
  currency: string;
  reason: string;                  // provider code; words from DISPUTE_REASON_WORDS
  status: DisputeStatus;
  dueBy: string | null;            // ISO
  evidenceSubmitted: boolean;
  openedAt: string;
  endedAt: string | null;
}
```

### `GET /orders/v1/disputes/{disputeId}` - admin, manager

```ts
interface DisputeDetail extends DisputeListRow {
  providerUrl: string;             // the dispute in the provider's dashboard
  history: { at: string; from: DisputeStatus | null; to: DisputeStatus; evidenceSubmitted: boolean }[];
  movements: { at: string; direction: "taken" | "returned"; amount: string; fee: string; currency: string }[];
  heldRefunds: { refundId: string; amount: string; createdAt: string; reason: string }[];
  customer: { paidOrders: number; disputes: number } | null;
}
```
404 for an unknown id (uniform).

### `POST /orders/v1/disputes/{disputeId}/held-refunds/{refundId}` - admin, manager

Body `{ "action": "send" | "cancel", "expectedAmount": "12.40" }`. Allowed only when the dispute has ended. `send` submits
the held refund (customer told as for any refund); `cancel` marks it refused (`dispute_lost`). Answers the refund's new
status. 409 `dispute_open` while the dispute is open; 409 `refund_changed` if `expectedAmount` differs; 404 unknown.
Audited; announces `disputes` and `orders`.

### `GET /orders/v1/orders/{id}` (changed)

Gains `disputes: { id: string; status: DisputeStatus; dueBy: string | null; amount: string }[]` (empty when none). Returned
to every staff role.

### `GET /orders/v1/reports/money?report=disputes` (changed)

CSV columns: `Day, Order, Dispute, Movement, Amount, Fee, Currency, Status, Reason`. One row per movement on its day (Effy's
clock); a warning with no movement in the period is listed once on its opening day with `Movement` = `none`.

### `GET /orders/v1/orders/{id}/activity` (changed)

Dispute history entries: "Card dispute opened - Needs an answer, $84.60", "Card dispute: Under review", "Card dispute won".

## Refund problems (changed, all refund routes)

`409 payment_disputed` - detail is `DISPUTED_REFUND_SENTENCE`; body carries `disputeId`. Back-office routes only. The
customer's cancel answers its existing not-cancellable problem; the shop's refund answers success (held).

## Live

New kind `disputes` (`LIVE_KINDS`), announced only to `scope: "ops"`.
