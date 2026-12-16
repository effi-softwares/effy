# Data Model: Card Disputes (130)

One migration, `db/migrations/20261216090000_payment_disputes.sql`. Raw SQL, Goose.

## `public.payment_dispute`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `provider_dispute_id` | text NOT NULL UNIQUE | `dp_…` |
| `payment_intent_id` | text NOT NULL | as the provider reports it |
| `payment_id` | uuid NULL → `payment(id)` | NULL = "Order not found" (FR-004) |
| `order_id` | uuid NULL → `order(id)` | |
| `amount` | numeric(12,2) NOT NULL | disputed amount (≥ 0), may be less than the payment |
| `currency` | char(3) NOT NULL | as reported, never converted |
| `reason` | text NOT NULL | provider reason code |
| `status` | text NOT NULL | CHECK in the eight statuses (research R3) |
| `evidence_due_by` | timestamptz NULL | NULL once ended or when the provider gives none |
| `evidence_submitted` | boolean NOT NULL DEFAULT false | provider's `has_evidence` / submission count > 0 |
| `livemode` | boolean NOT NULL | |
| `opened_at` | timestamptz NOT NULL | provider's `created` |
| `ended_at` | timestamptz NULL | set when status becomes ended; CHECK `(ended_at IS NULL) = (status NOT IN ended)` |
| `last_event_at` | timestamptz NOT NULL | order-proofing (R2) |
| `opened_emailed_at`, `reminded_3d_at`, `reminded_1d_at`, `outcome_emailed_at` | timestamptz NULL | once-only sends (R6) |
| `created_at`, `updated_at` | timestamptz | |

Indexes: `(order_id)`, `(status, evidence_due_by)` partial `WHERE ended_at IS NULL`.

## `public.payment_dispute_event` (append-only)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `dispute_id` | uuid NOT NULL → `payment_dispute(id)` | |
| `provider_event_id` | text NOT NULL UNIQUE | |
| `occurred_at` | timestamptz NOT NULL | the event's `created` |
| `from_status` | text NULL | NULL on the first |
| `to_status` | text NOT NULL | |
| `evidence_submitted` | boolean NOT NULL | |

A row is written only when status or `evidence_submitted` changed. `UPDATE`/`DELETE` refused by a trigger, like
`label_read` (096).

## `public.payment_dispute_movement` (append-only)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `dispute_id` | uuid NOT NULL → `payment_dispute(id)` | |
| `provider_txn_id` | text NOT NULL UNIQUE | `txn_…` |
| `direction` | text NOT NULL | `taken` \| `returned` (sign of the provider amount) |
| `amount` | numeric(12,2) NOT NULL | ≥ 0, excluding fee |
| `fee` | numeric(12,2) NOT NULL | ≥ 0 |
| `currency` | char(3) NOT NULL | |
| `occurred_at` | timestamptz NOT NULL | the transaction's `created` |

## `public.refund` (changed)

- `status` CHECK gains `held`. `held` counts against the ceiling (`COUNTS_AGAINST_CEILING`).
- `refund_failure_has_reason_ck` unchanged; a cancelled held refund is `refused` with `failure_reason = 'dispute_lost'`.

## Derived (never stored)

- **Lost card cents** for an order: `SUM(amount)` of its disputes with `status = 'lost'` - subtracted from the card ceiling.
- **Blocks refunds**: any dispute on the order with `status IN ('needs_response','under_review')`.
- **Customer history** (detail page): paid orders and disputes by the same customer.

## State transitions

```
warning_needs_response → warning_under_review → warning_closed (ended)
warning_* → needs_response (the inquiry became a dispute)
needs_response → under_review → won | lost (ended)
needs_response → lost (deadline passed with no answer)
(new) → prevented (ended, no money)
```
Any provider-reported move is accepted if newer (R2); the platform never sets a status itself.
