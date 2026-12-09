# Data Model: Store Reviewer Access

One migration, `db/migrations/<ts>_store_review_access.sql`. New tables, columns on existing tables, one changed
function and two new ones. Postgres is the source of truth; the DynamoDB grant (R1) is a mirror for the auth
triggers.

## New tables

### `review_access` (one row)

| Column | Type | Rule |
|---|---|---|
| `id` | smallint PK | `CHECK (id = 1)`; the row is inserted by the migration |
| `ends_at` | timestamptz NULL | NULL = off. Set only with `turned_on_at`; its date at most 30 days after `turned_on_at`'s on Effy's clock, ending 23:59 that day (`review_access_end_ck` allows up to 31 days) |
| `turned_on_at` | timestamptz NULL | |
| `turned_on_by` | text NULL | staff sub |
| `updated_at` | timestamptz | |

`public.review_access_on() RETURNS boolean` = `ends_at IS NOT NULL AND ends_at > now()`. The state is never stored;
the end needs no job.

### `review_access_change` (append-only)

`id`, `at`, `actor_sub` (NULL for the system), `kind` (`turned_on` | `end_changed` | `turned_off` | `ended_by_date` |
`marked` | `unmarked` | `code_set` | `demo_reset` | `history_reset`), `slot` (NULL for access changes), `ends_at`
(for the access kinds), `detail` jsonb (no code, ever). `ended_by_date` is written by the upkeep on its first pass after
the end (for the log only; the state was already off). Source of the page's activity drawer (104). Guarded append-only
like `points_entry` (no UPDATE/DELETE in code; `review.guard.test.ts`).

### `review_account`

| Column | Type | Rule |
|---|---|---|
| `slot` | text PK | `apple-customer` · `google-customer` · `apple-driver` · `google-driver` |
| `customer_id` | uuid NULL FK customer | set for the two customer slots only |
| `driver_id` | uuid NULL FK driver | set for the two driver slots only |
| `marked_at`, `marked_by` | | |

`review_account_target_ck`: exactly one of `customer_id` / `driver_id`, matching the slot's audience. Unique on each id.
The address check is in the service (the slot's address from `REVIEW_ACCOUNTS` equals the account's email). Unmarking
deletes the row (the change table keeps the history).

Two read helpers in `sql.ts`: `isReviewCustomerSql(c)`, `isReviewDriverSql(d)`, and `realCustomerSql(c)` = NOT the
first.

### `review_driver_code`

| Column | Type | Rule |
|---|---|---|
| `driver_id` | uuid PK FK driver | must be a marked review driver |
| `digest` | text | HMAC-SHA256 of `review:<code>` under the OTP HMAC key; `^[0-9a-f]{64}$` |
| `set_at`, `set_by` | | |

Never holds the code. Removed when the driver is unmarked.

### `review_demo_set`

| Column | Type | Rule |
|---|---|---|
| `id` | uuid PK | |
| `driver_id` | uuid FK driver | a review driver |
| `collection_round_id`, `delivery_round_id` | uuid FK driver_round | |
| `created_at` | timestamptz | |
| `last_touched_at` | timestamptz | the latest step on either round (read from the rounds, refreshed by the upkeep) |
| `ended_at` | timestamptz NULL | |
| `end_reason` | text NULL | `finished` · `idle` · `reset` · `unmarked` |

At most one open set per driver (unique partial index `WHERE ended_at IS NULL`).

### `review_upkeep_state` (one row)

`id = 1`, `last_pass_at`, `last_daily_at`, `last_outcome` jsonb - for the page's "last checked" line and so the daily part
runs once if both schedules fire.

## Changed tables

| Table | Column | Rule |
|---|---|---|
| `"order"` | `review text NULL` | `CHECK (review IN ('order','history','demo_work'))`. Set at insert; no UPDATE sets it (`review.guard.test.ts`; no trigger - the platform keeps triggers to analytics). Index `WHERE review IS NOT NULL` |
| `shop` | `is_demo boolean NOT NULL DEFAULT false` | unique partial index `WHERE is_demo` (at most one) |
| `delivery_zone_postcode` | `review_only boolean NOT NULL DEFAULT false` | a `review_only` postcode has no group (`zone_id IS NULL`) |
| `points_entry` | reason gains `review_top_up` | `points_entry_reason_check` replaced (one new value) |

## Changed function

`public.coverage_for_postcode(p_postcode text, p_review boolean DEFAULT false)`: a listed row with `review_only` answers
`effy` only when `p_review`; otherwise the function answers `none` / `unknown_postcode` (it does not ask the courier
rule for it). Every other answer is unchanged. The one-argument form is dropped and recreated with the default, so
existing SQL callers keep working.

## The DynamoDB mirror (035's OTP table, R1/R2)

| `pk` | `windowStart` | Attributes | Written by | Read by |
|---|---|---|---|---|
| `review#<pool>#<sub>` | 0 | `digest` (S, may be empty), `expiresAt` (N; 0 = closed) | `review/grants.ts` only | `CreateAuthChallenge` |
| `review-tries#<pool>#<sub>` | hour start / day start | `count` (N), TTL | `CreateAuthChallenge` | the same |
| `review-use#<pool>#<sub>` | epoch seconds | `client` (S), TTL 90 days | `VerifyAuthChallengeResponse` | `fleet-review` (Query) |

A grant exists exactly while the driver is marked. `expiresAt = epoch(ends_at)` while access is on and a code is set,
else 0.

## State and transitions

**Review access**: off → on (Administrator, end ≤ 30 days) → off (Administrator) or off-by-date (time passes). On → on
with a new end (Administrator). Every edge appends a change row and rewrites the grants.

**Review account (per slot)**: no account → account exists (ordinary creation) → marked → (driver) code set → code
replaced … → unmarked (code row and grant removed, open demo set ended `unmarked`, sessions ended).

**Review order** (`review = 'order'`): pending_payment → paid (points only, no packages) → cancelled by the upkeep
after 24 h (or by the customer), points returned.

**Demo set**: built (rounds open) → in progress → finished (all rounds completed) | idle (12 h) | reset | unmarked → a
new set on the next pass while review access is on.

## Validation rules (from the requirements)

- FR-001/002: the end date is at most 30 days after today (Effy's clock), ending 23:59 that day; on = `ends_at > now()`.
- FR-003: every write route requires the `admin` role from the staff record.
- FR-007: marking compares the slot's address with the account's email (citext); anything else → 422
  `not_a_review_address`.
- FR-011: a code is six digits from `crypto.randomInt`, shown once in the response, never stored.
- FR-029: a review order's points cover the total or 409 `review_points_only`.
- FR-032: cancelled when `placed_at < now() - 24 h` and still paid.
