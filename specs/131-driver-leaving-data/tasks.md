# Tasks: A Driver's Data When They Leave (131)

**Input**: `specs/131-driver-leaving-data/` - plan.md, spec.md, research.md, data-model.md, contracts/
**Tests**: included (erasure is irreversible: container tests and guards).

Paths: `EA` = `apis/edge-api`, `FL` = `apis/edge-api/fleet/src`, `BO` = `apps/back-office/src`, `ST` = `packages/shared-types/src`.

## Phase 1: Setup

- [x] T001 Migration `db/migrations/20261216100000_driver_retention.sql` per data-model.md: `driver.left_on`, `personal_erased_at`, `anonymised_at`, `former_number` + sequence, the CHECKs, back-fill `left_on` for offboarded drivers from `status_changed_at` on Effy's clock; `driver_erasure`, `driver_erasure_hold` (partial unique open hold); Down reverses
- [x] T002 [P] `ST/driver-retention.ts` - `DRIVER_PERSONAL_DAYS`, `DRIVER_WORK_YEARS`, `DRIVER_PERSONAL_ITEMS`, `DRIVER_WORK_ITEMS`, `DRIVER_RETENTION_SENTENCE`, `DriverRetention` DTO, back-office words; export; test
- [x] T003 [P] `AdminDriverProfile.retention: DriverRetention | null` and `personalErased: boolean` in `ST/driver.ts`

## Phase 2: Foundational

- [x] T004 Move the PostHog deletion client to `EA/shared/src/lib/analytics-deletion.ts` (`analyticsDeleter`, errors), exported from `@effy/edge-shared`; `EA/customer/src/erasure/analytics.ts` imports it; customer tests unchanged
- [x] T005 `FL/drivers/cognito.ts` `deleteDriverUser(email)` (missing user = done); IAM `cognito-idp:AdminDeleteUser` in `EA/fleet/serverless.yml`
- [x] T006 `REDACTED_FIELDS` + `notes`, `licenceClass`, `licenceExpiresOn`, `avatar` in `FL/shared/audit.ts`

## Phase 3: US1 - Personal extras erased at 90 days (P1) 🎯 MVP

- [x] T007 [US1] `FL/drivers/repository.ts` `setStatus`: `left_on` set on offboarding (Effy's clock), cleared on a return to active; `FL/drivers/service.ts` refuses `active` after personal erasure (409 `driver_erased`)
- [x] T008 [US1] `FL/retention/repository.ts` - due drivers (personal and anonymise, holds excluded, periods as parameters), `erasePersonalData(tx, id)` (columns, PIN, phone rows, device tokens, notifications and settings, audit scrub, stamps), `claimStage`, outside-step stamps, retention state for a profile
- [x] T009 [US1] `FL/retention/job.ts` - `runRetention(deps)`: database part per driver in its own transaction, then sign-in deletion and analytics, resumable; metrics `DriverPersonalErased`, `DriverAnonymised`, `DriverErasureFailures`; `FL/functions/driver-retention-scheduled.ts`; schedule `cron(0 17 * * ? *)` + PostHog env + secret read in `EA/fleet/serverless.yml`
- [x] T010 [US1] Profile: `getDriver` adds `retention` and `personalErased`; erased fields read as null
- [x] T011 [P] [US1] Container test `FL/retention/retention.container.test.ts` (due rule at 90 days, every deletion, audit scrub, reports unchanged, resume after an outside failure, restore refused)
- [x] T012 [P] [US1] Guard `FL/retention/retention.guard.test.ts` (only the retention module scrubs `admin.audit_log` or writes `driver_erasure*`)
- [x] T013 [P] [US1] Terraform: `driver-retention` in `infra/envs/dev/background-functions.tf`

## Phase 4: US5 - The privacy notice states the periods (P1)

- [x] T014 [US5] `packages/legal-content/src/documents/driver-privacy/v1.md`: replace `[DRIVER_RECORD_RETENTION]` with the two periods; add `## Your account and data`; move `effectiveDate`; test in `packages/legal-content/src/documents.test.ts` (both periods with `DRIVER_PERSONAL_DAYS` / `DRIVER_WORK_YEARS`, the section exists, no `[DRIVER_RECORD_RETENTION]`)

## Phase 5: US2 - Anonymised at 7 years (P2)

- [x] T015 [US2] `anonymise(tx, id)` in `FL/retention/repository.ts` (name, work email `former-driver-<n>@erased.invalid`, dates to 1 January, audit `name`/`workEmail` scrub, stamp) and its stage in the job; container cases

## Phase 6: US3 - Erase early, or hold (P2)

- [x] T016 [US3] `FL/retention/service.ts` `eraseNow`, `placeHold`, `releaseHold` (admin; audited without values; announce) and routes `FL/functions/driver-erase-personal-v1-post.ts`, `driver-erasure-hold-v1-post.ts`, `driver-erasure-hold-v1-delete.ts`; guard level `admin` in `FL/shared/handler-support.ts`; three routes in `EA/fleet/serverless.yml`
- [x] T017 [US3] Yearly hold reminder: email-kit template `staff-driver-data-hold` + catalog; sent by the job (claimed by `reminded_at`); `MAIL_*` / `BACK_OFFICE_URL` / `ses:SendEmail` in `EA/fleet/serverless.yml`
- [x] T018 [US3] Driver activity words for the four new audit actions (`FL/activity/sources.ts`)
- [x] T019 [US3] Back-office driver page: retention lines, "Erased" for erased fields, Erase personal details now (typed-name confirm), Keep for now / Release hold (admin only) in `BO/features/drivers/`

## Phase 7: US4 - The driver can see what Effy holds (P3)

- [x] T020 [US4] (design change from the plan: the page draws the privacy notice's own section, so no Kotlin twin of the words) Driver app: `features/account/YourDataScreen.kt` draws the privacy notice's "Your account and data" section (offline, `LegalDocumentBody`), row in Account › Privacy and terms, route in `app/DriverShell.kt`; host test for the section lookup

## Phase 8: Polish

- [x] T021 Gateway capacity (staff 246 → 249), change-map guard entries, docs (CLAUDE.md, FEATURE-HISTORY.md, before-submitting.md), run every touched suite

## Dependencies

Setup → Foundational → US1 → (US2, US3) ; US5 and US4 need only T002.
