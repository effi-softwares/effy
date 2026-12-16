# Research: A Driver's Data When They Leave (131)

Checked against the code on 2026-12-16.

## R1. What a driver's record holds today, and where

| Kept for 90 days (personal extras) | Where |
|---|---|
| mobile, emergency contact name + phone, licence number / class / expiry, notes, avatar | `public.driver` columns |
| PIN | `public.driver_pin` (124) |
| phone sign-ins | `public.phone_session`, `phone_pin_attempt`, `phone_pin_grant` rows for the driver (124) |
| push registrations | `public.device_token` (`audience = 'driver'`, `subject_sub = driver.cognito_sub`) |
| notifications and their settings | `public.notification` (+ `notification_delivery`), `public.notification_settings` for the driver's sub (109, 123) |
| sign-in account | the driver Cognito pool user (disabled at offboarding today, `fleet/src/drivers/cognito.ts`) |
| usage analytics | PostHog person, distinct id = the driver's Cognito sub (`AppContainer.kt` `identify(sub)`) |
| old values in the audit log | `admin.audit_log.detail.values` - `notes`, `licenceClass`, `licenceExpiresOn`, `avatar` are not in `REDACTED_FIELDS` today |

| Kept for 7 years (work record) | |
|---|---|
| name, work email, start date, leaving date, status history | `public.driver`, audit log |
| hours | `driver_duty_session` |
| runs, deliveries, scans, hand-overs, vehicle checks, failures | `driver_round`, `package_handover`, `label_read`, … (linked by `driver_id`; names are read by join, never copied - checked: no `driver_name` column anywhere) |

Delivery photos and signatures belong to orders (122's rules) and are not touched.

## R2. When a driver "left"

- **Decision**: new column `driver.left_on date`, set (on Effy's clock) in the same transaction as a change to `offboarded`,
  cleared by a change back to `active` while personal details still exist. After personal erasure, a change back to `active`
  is refused (409 `driver_erased`, "This driver's personal details were erased. Add them again as a new driver.").
- Existing offboarded drivers: the migration back-fills `left_on` from `status_changed_at`.
- **Alternative**: read `status_changed_at` (rejected - any later status edit moves it).

## R3. One statement of the periods (FR-013)

- **Decision**: `@effy/shared-types/driver-retention.ts` - `PERSONAL_DAYS = 90`, `WORK_YEARS = 7`, the two item lists in
  words, and the in-app row's sentences. Kotlin twin `DriverRetentionWords.kt` in the driver app, pinned to
  `driver-retention.fixtures.json`. The clean-up imports the numbers. `legal-content`'s `documents.test.ts` asserts the
  driver privacy notice states both periods with the statement's words, so the notice cannot drift.
- The notice's `[DRIVER_RECORD_RETENTION]` is replaced by that wording, and the notice's effective date moves (128: a
  rewording moves the version or date).

## R4. The clean-up job

- **Decision**: a scheduled `fleet` function `driver-retention-scheduled`, daily at 17:00 UTC (3-4 am in Melbourne), no route.
  Each driver is one resumable unit, tracked on `public.driver_erasure` (one row per driver per stage):
  1. Database part, one transaction: null the columns, delete the rows in R1, scrub the audit values, stamp
     `driver.personal_erased_at`.
  2. Sign-in account: `AdminDeleteUser` on the driver pool (a missing user counts as done) → `signin_deleted_at`.
  3. Analytics: PostHog bulk delete for the sub → `analytics_accepted_at` (skipped, and left pending, where the environment
     has no PostHog key - the same rule as 122).
  `done_at` only when all three are stamped (FR-005). A failure leaves the row; the next run resumes.
- 7-year stage: name → `Former driver <n>` (`former_number`, a sequence), work email → `former-driver-<n>@erased.invalid`
  (the reserved `.invalid` name: never a real address), `started_on` / `left_on` truncated to 1 January of their year,
  audit `name`/`workEmail` values scrubbed, `driver.anonymised_at` stamped. The trigram search index then finds nothing.
- Holds (`driver_erasure_hold`, at most one open per driver) skip both stages.
- Metrics: `DriverPersonalErased`, `DriverAnonymised`, `DriverErasureFailures` (alarm ≥ 1 in a day → alerts topic).
- **Reuse, not copy** (Principle III): the PostHog client (`analyticsDeleter`) moves from `customer/src/erasure/analytics.ts`
  to `@effy/edge-shared/analytics-deletion`; the customer erasure imports it from there.

## R5. Staff actions and who may take them

- Routes on `fleet` (staff gateway), admin only (a new `guard` level `admin` over `hasStaffRole(sub, ["admin"])`):
  `POST /fleet/v1/drivers/{driverId}/erase-personal`, `POST /fleet/v1/drivers/{driverId}/erasure-hold`,
  `DELETE /fleet/v1/drivers/{driverId}/erasure-hold`. Staff gateway: 246 (after 130) → 249 / 300.
- Early erasure runs the database part in the request and the two outside parts after commit; a failure there is finished
  by the next daily run (the profile says "Erasing…" until done).
- A hold needs a reason (≤ 500 characters). Yearly reminder: the daily run emails the operational mailbox for holds that
  reach a whole year (`reminded_at`), template `staff-driver-data-hold`.
- Every action is audited (`driver.personal_erased`, `driver.anonymised`, `driver.erasure_held`, `driver.erasure_released`)
  with no values, and appears in the driver's activity drawer (104).

## R6. The driver app row (FR-012)

Account › Privacy and terms › **Your account and data**: a native page in the driver kit (`DriverRows`, no boxes), its words
from `DriverRetentionWords.kt`, offline. A link opens the in-app Driver Privacy Notice (128). The mailbox named is the
approved customer-facing `hello@` (already the notice's contact).

## R7. Audit log values

`notes`, `licenceClass`, `licenceExpiresOn` and `avatar` join `REDACTED_FIELDS` now, so new audit rows carry only their names.
The erasure scrubs older rows for that driver: `UPDATE admin.audit_log SET detail = detail #- '{values,<key>}'` per key,
`target_type = 'driver' AND target_id = <id>`. `admin.audit_log` has no append-only trigger (checked); this is the one
sanctioned rewrite, written only by the retention module (`retention.guard.test.ts`).
