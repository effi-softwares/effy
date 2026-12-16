# Research: Card Disputes (130)

All decisions below were checked against the code on 2026-12-16 (`dev`, after 129 B).

## R1. Where the provider's messages arrive

- **Decision**: extend the one webhook (`commerce` `POST /commerce/v1/stripe/webhook`, `commerce/src/webhook/handler.ts`).
  `toWebhookEvent` (`shared/src/payments/gateway.ts`) learns `charge.dispute.created | updated | closed | funds_withdrawn |
  funds_reinstated` and returns a `dispute` object; the handler routes it inside the same `stripe_event` transaction.
- **Rationale**: the endpoint already verifies signatures, deduplicates on `stripe_event.event_id` in the handling
  transaction and lets the provider retry on any failure - exactly FR-002's "idempotent".
- **Today**: a dispute event has `paymentIntentId === ""` and no `refundId`, so it is acknowledged as `ignored` and
  recorded nowhere (`gateway.test.ts` asserts that shape).
- **Operator step**: the endpoint's enabled events are set in the provider's dashboard (070 SIGNOFF lists the five today);
  the five dispute events must be added there, per environment. Without them nothing arrives.
- **Alternatives**: a second endpoint for disputes (a second signing secret and route for no gain); polling the provider
  (constitution: no timers; also late).

## R2. Order-proofing (FR-002)

- **Decision**: every dispute event carries the whole Dispute object. Upsert on `provider_dispute_id`; apply the object only
  when the event's `created` is not older than the row's `last_event_at`. History rows are keyed on the provider event id.
- **Rationale**: the provider does not guarantee order; the full object makes the newest event self-sufficient, and the
  timestamp stops a late `updated` rolling `won` back to `under_review`.
- **Alternative**: a status rank (rejected - `warning_*` → formal and back are both legal moves).

## R3. Statuses and their words

The provider's statuses, all kept: `warning_needs_response`, `warning_under_review`, `warning_closed`, `needs_response`,
`under_review`, `won`, `lost`, `prevented`. Ended = `warning_closed | won | lost | prevented`. Open-and-formal (blocks
refunds) = `needs_response | under_review`. Warnings (inquiries) do not block refunds - the provider allows refunding an
inquiry and it often ends it. Words and the closed status→tone mapping live once in `@effy/shared-types/disputes.ts`
(`DISPUTE_STATUS_WORDS`, `DISPUTE_REASON_WORDS`, `disputeTone`): needs an answer → warning; under review → brand;
won → success; lost → destructive; closed / prevented → muted.

## R4. Money movements (FR-018, corrected spec US4)

- **Decision**: record each of the Dispute object's `balance_transactions` once (unique on its id): `amount < 0` → taken,
  `> 0` → returned; `fee` kept; `created` is its day. The disputes export lists movements by that day.
- **Rationale**: the provider withdraws the amount plus fee when a formal dispute opens and reinstates them if won. Those
  are the lines on a payout; an export by "day lost" would never reconcile (SC-005). The spec's US4 was corrected.
- **Alternative**: adding columns to the sales-by-day export (rejected - it groups by the day an order was placed).

## R5. Refunds on a disputed payment (FR-016, FR-017)

- **Decision**: one check inside `recordRefundIn` (`shared/src/payments/refunds/repository.ts`), the one place every refund
  is recorded under the payment lock. Its input gains `onDispute: "refuse" | "hold"` (default `refuse`).
  - `refuse` → `PaymentDisputedError` (409 `payment_disputed`, words `DISPUTED_REFUND_SENTENCE`) for back-office refunds,
    cancellations (staff and customer), and courier-move compensation. The customer's cancel answers its existing
    "can't be cancelled" problem - the customer is never told why (FR-021).
  - `hold` → the shop's refund route and 113's unplaced refund: the row is written `status = 'held'` and not sent. The shop
    sees the same answer as a submitted refund (FR-020): its response already strips the split; `held` is reported as
    `submitted` to the shop. Held rows count against the ceiling, so nothing is refunded twice.
  - Ending: `won | warning_closed | prevented` → held refunds are submitted automatically (`submitRecorded` after commit)
    and the customer is told then. `lost` → they stay held; staff choose **Send** or **Cancel** on the dispute
    (cancel = `refused` with `failure_reason = 'dispute_lost'`, which never counts against the ceiling).
- **After a loss** the card ceiling is reduced by the lost amount (`PaidContext.cardPaidCents - lostCents`), so a refund can
  never return money the bank already took back.
- **Rationale**: the provider refuses a refund on a disputed charge anyway; refusing first gives the reason (US5) and
  avoids a `refused` row per attempt. Holding the shop's refund keeps disputes invisible to shops.

## R6. Telling staff (FR-005–FR-008)

- **Email**: a new email-kit template `staff-dispute` (audience `back-office`, `sentBy: platform`, `swallow`), one template
  with `kind: opened | warning | reminder | outcome`. Sent to the operational mailbox read from SSM
  `/effy/<env>/ses/reply_to_internal` (= `workspace-admin@`, derived in Terraform - no third address is possible). Carries
  order number, customer's name, amount, reason words, deadline on Effy's clock (`OPERATING_TZ`), and a back-office link.
  No card or contact details (FR-008).
- **Alarm**: metric `DisputesOpened` (commerce namespace, no dimensions) with a CloudWatch alarm in
  `infra/envs/<env>/commerce-alarms.tf` → the alerts topic, threshold ≥ 1 in 5 minutes, `treat_missing_data = notBreaching`.
- **Once only**: `opened_emailed_at`, `reminded_3d_at`, `reminded_1d_at`, `outcome_emailed_at` columns are set in the same
  statement that claims the send (`UPDATE … WHERE … IS NULL RETURNING`), so a redelivery or two reminder runs never email twice.
- **Reminders**: a scheduled `commerce` function `dispute-reminders-scheduled` every 30 minutes (no route). Picks
  `needs_response | warning_needs_response` disputes with `evidence_submitted = false` and `evidence_due_by` within 3 days /
  1 day whose flag is unset.

- **Built differently (2026-12-16)**: the emails (opening, warning, outcome and reminders) are claimed and sent by a
  scheduled `admin` function, `disputeMail`, every 5 minutes, not from the webhook: adding the email package to `commerce`
  re-resolved shared AWS SDK versions and broke another service's types. The alarm still fires from the webhook at once.

## R7. Back-office

- **Service**: `orders` (staff gateway) - it owns refunds, order detail, the activity log and the money exports. Three new
  routes; staff gateway 243 → 246 of 300 (82%, under the 270 stop line).
- **List**: `@effy/web-kit/data-table` over `parseListQuery` (103): search order number / customer, filter status
  (open, needs an answer, under review, won, lost, warnings), sort by deadline (default: open first, nearest deadline),
  amount, opened. Route `/orders/disputes`, nav under Orders. Admin and manager (`requireWriter`); csa sees only the order
  page's notice.
- **Detail** `/orders/disputes/$disputeId`: status, deadline, reason, amount, "Open in Stripe" (dashboard URL built from
  `livemode`: `https://dashboard.stripe.com/[test/]disputes/<id>`), history, money movements, held refunds (Send/Cancel), and
  the evidence facts - drawn from the existing order detail query (lines, receipt, address, delivery proof, hand-overs) so no
  fact is re-implemented, plus the customer's count of paid orders and disputes.
- **Order page**: `GET /orders/v1/orders/{id}` gains `disputes[]` (id, status, dueBy, amount); a notice row above Payment.
- **Activity**: dispute history entries join the order's activity source (`orders/src/activity/order.ts`).
- **Live**: new live kind `disputes`, announced to the `ops` scope only (`announce([{ scope: "ops", kind: "disputes" }])`),
  mapped in `features/live/routes.ts` to `["orders"]` and `["disputes"]`. Never the customer's or a shop's channel.
- **Tour**: one tour for the list (106/107 rules), words in this feature's `contracts/tour.md`.

## R8. Environments (FR-022)

Each environment's endpoint is registered in its own provider mode. The row stores `livemode`; the handler ignores (and
logs) an event whose `livemode` differs from the environment's expected mode (`STRIPE_LIVEMODE` from SSM, `false` in dev).

## R9. Data and erasure

A dispute row holds no personal data of its own (ids, amounts, provider words). Linked to the order, which 113/122 keep
stripped for tax. `erasure.container.test.ts` scans text columns: the new tables' text columns are provider codes; they are
listed there as non-personal.
