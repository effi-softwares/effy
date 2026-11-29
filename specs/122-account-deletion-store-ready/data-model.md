# Data Model: Account Deletion, Ready for the Stores

One migration: `db/migrations/20261130090000_account_deletion_store_ready.sql`, additive, with a Down.

## customer_closure_request (034, 113)

| Column | Type | Rule |
|---|---|---|
| `completion_email_at` | timestamptz NULL | **new.** Stamped in the erasure transaction before the last email, or by `reapply-erasures`. Non-null = no completion email is sent |

States, unchanged: live → cancelled (restored) or erased.

## delivery_proof (049)

| Column | Type | Rule |
|---|---|---|
| `media_removed_at` | timestamptz NULL | **new.** The file was deleted 180 days after the delivery, for an erased customer |

- `delivery_proof_photo_media_check` / `_signature_media_check`: `media_key IS NOT NULL OR media_removed_at IS NOT NULL`.
- **new** `delivery_proof_removed_ck`: `media_removed_at IS NULL OR media_key IS NULL`.
- One writer of `media_removed_at`: the customer service's erasure.

## analytics_deletion (new)

| Column | Type | Rule |
|---|---|---|
| `customer_id` | uuid PK → customer | the tombstone row |
| `requested_at` | timestamptz NOT NULL default now() | written in the erasure transaction |
| `accepted_at` | timestamptz NULL | the provider accepted it |
| `attempts` | integer NOT NULL default 0 | |

Index on `(requested_at) WHERE accepted_at IS NULL`. No rights for `effy_shopper`. Removed on a purge 400 days after `accepted_at`.

## Erased-account list (outside the database)

`s3://effy-<env>-erasure-ledger/YYYY/MM/<closure id>.json` → `{ "customerId", "closureId", "eraseAfter" }`. No personal detail.

## Housekeeping counts (`account_erasure`)

Adds `photosRemoved`, `analyticsRequested`, `analyticsPending` (a count above zero makes the run `partial`). Words in
`HOUSEKEEPING_JOBS`; no CHECK changes.

## Client state (customer app)

```text
Restoring → Guest | Authenticated | Unreachable | Closing | Barred
Authenticated --delete--> Closed --Back to shopping--> Guest
Authenticated --403-----> Closing | Barred (R1)
Closing --Restore--> Restored --Start shopping--> Authenticated
Closing --Sign out--> Guest
Barred --Delete my account--> (review, code) → Closed
```
