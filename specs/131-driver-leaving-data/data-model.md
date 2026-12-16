# Data Model: A Driver's Data When They Leave (131)

One migration, `db/migrations/20261216100000_driver_retention.sql`.

## `public.driver` (changed)

| Column | Type | Notes |
|---|---|---|
| `left_on` | date NULL | set when offboarded (Effy's clock); back-filled from `status_changed_at` for existing leavers |
| `personal_erased_at` | timestamptz NULL | personal extras gone (database part) |
| `anonymised_at` | timestamptz NULL | 7-year stage done |
| `former_number` | integer NULL UNIQUE | from sequence `driver_former_number_seq`, given at anonymisation |

CHECKs: `left_on IS NOT NULL OR status <> 'offboarded'`; `personal_erased_at IS NULL OR status = 'offboarded'`;
`anonymised_at IS NULL OR personal_erased_at IS NOT NULL`; erased ⇒ the eight personal columns are NULL.

## `public.driver_erasure`

| Column | Type | Notes |
|---|---|---|
| `driver_id` | uuid → driver | |
| `stage` | text | `personal` \| `anonymise`; PK (`driver_id`, `stage`) |
| `requested_by` | text NULL | staff sub for an early erasure; NULL = the schedule |
| `requested_at` | timestamptz NOT NULL | |
| `signin_deleted_at` | timestamptz NULL | personal stage only |
| `analytics_accepted_at` | timestamptz NULL | personal stage only |
| `attempts` | integer NOT NULL DEFAULT 0 | |
| `last_error` | text NULL | an error class name, never a value |
| `done_at` | timestamptz NULL | |

## `public.driver_erasure_hold`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `driver_id` | uuid → driver | at most one with `released_at IS NULL` (partial unique index) |
| `reason` | text NOT NULL | 1-500 characters |
| `placed_by` / `placed_at` | text / timestamptz | |
| `released_by` / `released_at` | text / timestamptz NULL | |
| `reminded_at` | timestamptz NULL | last yearly reminder |

## Due rules (derived, in the job's SQL)

- Personal stage due: `status = 'offboarded' AND personal_erased_at IS NULL AND left_on + 90 ≤ today` (Effy's clock) and
  no open hold - or requested early.
- Anonymise due: `personal_erased_at IS NOT NULL AND anonymised_at IS NULL AND left_on + 7 years ≤ today` and no open hold.
- The 90 and 7 come from `@effy/shared-types/driver-retention.ts`, passed as parameters (never written in SQL twice).

## Deleted for the driver at the personal stage

`driver_pin`; `phone_session`, `phone_pin_attempt`, `phone_pin_grant` (the driver's rows); `device_token` (driver audience,
the driver's sub); `notification` (driver audience, the driver's sub) with its deliveries; `notification_settings` for the
sub. Audit `values` keys scrubbed: `contactPhone`, `emergencyContactName`, `emergencyContactPhone`, `licenceReference`,
`licenceClass`, `licenceExpiresOn`, `notes`, `avatar`. At anonymisation: `name`, `workEmail`.
