# Contract: checkout and orders for review customers

No new route, no new response field, no app change. Research R6, R9, R10, R12.

## Quote and addresses

- `coverageForPostcode(q, postcode, { review })` - `review` is true only for a marked review customer
  (`isReviewCustomer(q, customerId)`). The quote, the payment intent and the customer's address list pass it; guests and
  staff never do. For anyone else the demo postcode answers `none`, and the refusal is `COVERAGE_REFUSAL_SENTENCE`.

## Payment intent (`commerce`)

For a review customer:

| Step | Ordinary order | Review order |
|---|---|---|
| `order.review` | NULL | `'order'`, fixed at insert |
| Points | the customer's choice | the whole total, whatever was sent |
| Short of points | card for the rest | **409 `review_points_only`**, nothing written |
| Window | judged and held | judged, **not held** |
| Stock | held (114) | **not held** |
| Promotions | recorded, uses held | recorded, **no use held** |
| Answer | `paidWithPoints` when points cover it | always `paidWithPoints: true` |

`review_points_only` detail (the one sentence, `REVIEW_POINTS_ONLY_SENTENCE` in `review-access.ts`): "This account pays
with points only, and the basket costs more than its points. Remove some items to continue." Clients show a 409's
`detail` as they do today (verified in tasks for both apps).

## Finalize (`@effy/edge-shared/payments` `finalizeSucceeded`)

`review = 'order'` takes `finalizeReviewOrder`: paid · `recordDeliveryType` · `spendHeld` · receipt dispatch ·
`order_paid` push · cart emptied. **Not** written: `shop_fulfillment`, bags, slot booking, stock, shop notifications,
promotion uses. `fleet/src/review/review.container.test.ts` asserts the absences.

## Customer reads (`commerce`, `customer`)

- Order list and order page: `review = 'demo_work'` is never returned (one condition in each query, from `sql.ts`).
- A review order with no packages reads as stage `confirmed`; after cancellation as an ordinary cancellation with points
  returned.
- Closure (122): open-order checks ignore `history` and `demo_work` orders (`realOrderSql`).
- `notify()`: a customer notification whose subject is a `demo_work` order (or one of its packages) writes nothing.

## Cancellation by the upkeep

`refundService.cancel({ orderId, customerId: null, actorKind: "system", actorSub: null })` (the refund table's system actor; `CancelInput.actorSub` may now be null) for each
`review = 'order'` order paid more than 24 h ago and not cancelled: a full refund, all of it points (`returnForRefund`).
