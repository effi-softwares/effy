# Data Model: Shared Driver Phones (124)

One migration, `db/migrations/<timestamp>_shared_driver_phones.sql` (a NEW file; never edit a committed one). Raw SQL,
`public` schema. One writer for every table below: `@effy/edge-shared/phones` (`phones.guard.test.ts` fails an
`INSERT`/`UPDATE`/`DELETE` on them anywhere else).

## shared_phone - a registered Effy phone

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text NOT NULL | 1–40 characters, trimmed |
| `public_key` | bytea NOT NULL | SPKI DER, P-256; set at registration, never changed |
| `platform` | text NOT NULL | `android` \| `ios` |
| `model` | text | as the phone reports it ("Samsung Galaxy A35"), display only |
| `os_version`, `app_version` | text | refreshed by every signed request |
| `registered_at` | timestamptz NOT NULL | |
| `registered_by` | uuid NOT NULL → `admin.staff(id)` | |
| `last_seen_at` | timestamptz NOT NULL | every verified signed request, at most once a minute |
| `removed_at`, `removed_by`, `removed_reason` | timestamptz, uuid, text | reason `lost` \| `retired` \| `other`; all three or none (`shared_phone_removed_ck`) |
| `revision` | int NOT NULL DEFAULT 1 | optimistic concurrency for rename/remove |

- `UNIQUE (lower(name)) WHERE removed_at IS NULL` - names unique among registered phones (FR-004).
- State: **registered** → **removed** (one way; a removed phone registers again as a new row with a new key).

## phone_registration_code - one code, one phone

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `phone_name` | text NOT NULL | chosen before the code (design) |
| `code_digest` | bytea NOT NULL UNIQUE | SHA-256 of the 9-character code (44 random bits, ten minutes); the code is shown once, never stored |
| `created_by` | uuid NOT NULL → `admin.staff(id)` | |
| `created_at`, `expires_at` | timestamptz NOT NULL | expires 10 minutes after creation |
| `used_at`, `phone_id` | timestamptz, uuid → `shared_phone` | set together when used |
| `cancelled_at` | timestamptz | |

- Code alphabet: 9 characters from `23456789ABCDEFGHJKMNPQRSTVWXYZ` (no 0/O/1/I/L/U), shown `K7P 4QX 2MN`; the QR code
  carries `effy-phone:1:<code>`. The name is checked again at use (a phone may have taken it meanwhile → `409
  phone_name_taken`, and back-office asks for another name).
- State: **waiting** → **used** | **cancelled** | **expired** (expired is `expires_at < now()`, never stored).

## driver_pin - one per driver

| Column | Type | Notes |
|---|---|---|
| `driver_id` | uuid PK → `driver(id)` | |
| `pin_hash`, `pin_salt` | bytea | NULL when cleared (`driver_pin_hash_ck`: both or neither) |
| `changed_at` | timestamptz | |
| `failed_count` | int NOT NULL DEFAULT 0 | wrong PINs in a row, any phone |
| `locked_at` | timestamptz | set by the fifth wrong PIN; cleared by unlock or a new PIN |
| `locked_phone_id` | uuid → `shared_phone` | where the fifth wrong PIN was entered (back-office words) |

- States: **none** (no row or no hash) → **set** ⇄ **locked**; **set/locked** → **none** (cleared by staff).

## phone_session - a driver signed in on a registered phone

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `phone_id` | uuid NOT NULL → `shared_phone` | |
| `driver_id` | uuid NOT NULL → `driver` | |
| `method` | text NOT NULL | `pin` \| `email_code` |
| `started_at`, `ends_at` | timestamptz NOT NULL | `ends_at` = next 03:00 on Effy's clock |
| `ended_at`, `end_reason` | timestamptz, text | reason `end_shift` \| `switch_driver` \| `overnight` \| `phone_removed` \| `driver_suspended` \| `pin_tries` |

- Index `(phone_id, started_at DESC)` (the record page, the roster's 30 days) and a partial index on open sessions
  `(phone_id) WHERE ended_at IS NULL`.
- A new session on a phone ends any open one on it with `switch_driver` (the app's hand-over should already have).

## phone_sign_in_ticket - the bridge to Cognito (R1)

Not in Postgres: a DynamoDB item in 035's OTP table, `pk = "pin#<poolId>#<sub>"`, `windowStart = 0`, attributes
`digest`, `expiresAt` (TTL), `offered`. Written by the driver service, offered once by CreateAuthChallenge (conditional
`offered = false`); VerifyAuthChallengeResponse only compares.

## phone_pin_attempt / phone_pin_grant / phone_request_nonce

- `phone_pin_attempt (phone_id, at, driver_id NULL)` - wrong PINs only; read for the 10-in-15-minutes pause; purged
  after a day.
- `phone_pin_grant (driver_id, phone_id, at)` - a PIN sign-in the server granted; decides a session's `method` and whether
  a token may choose a PIN without the old one (R7). A history, never one overwritten value.
- `phone_request_nonce (phone_key_digest, nonce, seen_at)`, PK `(phone_key_digest, nonce)` - replay refusal (R2).
- All three are purged after a day by `fleet-phones`' hourly `phoneSessionsClose`.

## Changes to existing tables

- `driver.signed_out_before timestamptz` - the guard refuses tokens with an earlier `auth_time` (R5). Set by phone
  removal and by suspension/offboarding (fleet's existing status writer calls `endDriverSessions`).
- `device_token` - unchanged (R9).
- `notification_type_check` - three driver types (`driver_pin_set` / `_changed` / `_cleared`).

## Activity (104)

One activity source, `phone_activity` (raw SQL over the tables above + `admin.audit_log` entries written by the
`fleet-phones` service): registered, renamed, removed, code created/cancelled, PIN cleared, PIN unlocked, PIN locked
(system). Driver PIN events also appear in the driver's existing Change history source.

## Erasure

`driver_pin`, `phone_session`, `phone_pin_attempt` hold a driver's data; drivers are employees and are offboarded, not
erased - no customer erasure change. `erasure.container.test.ts` scans customer data only; nothing to add.
