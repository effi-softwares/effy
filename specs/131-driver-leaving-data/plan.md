# Implementation Plan: A Driver's Data When They Leave

**Branch**: `dev` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/131-driver-leaving-data/spec.md`

## Summary

Offboarding records a leaving date. A daily `fleet` job erases a departed driver's personal extras at 90 days (database
columns and rows, audit values, the Cognito user, PostHog) and anonymises the work record at 7 years, resumably, unless an
administrator has placed a hold; administrators can also erase early. The periods are stated once in
`@effy/shared-types/driver-retention.ts`, which the job, the back-office profile, the driver app's new "Your account and
data" page (Kotlin twin) and a test over the Driver Privacy Notice all read. The PostHog deletion client moves to the shared
library so customer and driver erasure share it.

## Technical Context

**Language/Version**: TypeScript 5 (Lambdas, back-office), Kotlin 2.4 / Compose Multiplatform 1.11 (driver app)
**Primary Dependencies**: Serverless v3, `@aws-sdk/client-cognito-identity-provider`, PostHog REST (bulk delete), email-kit
**Storage**: PostgreSQL 16, raw SQL, Goose (one migration)
**Testing**: vitest + container tests (local Postgres), back-office vitest, Kotlin host tests
**Target Platform**: AWS Lambda (staff gateway), driver app Android + iOS
**Project Type**: web service + console + mobile
**Performance Goals**: an early erasure answers in under 3 s; the daily run handles any realistic number of leavers
**Constraints**: resumable, idempotent; reports' totals unchanged; no erased value left in any log
**Scale/Scope**: tens of drivers; 1 migration, 3 routes, 1 scheduled function, 1 email template, 1 app page

## Constitution Check

| Principle | Check | Result |
|---|---|---|
| I Spec-driven | spec → plan → tasks | ✅ |
| II Shared contracts | periods and words once in shared-types, Kotlin twin pinned by fixtures; profile DTO extended there | ✅ |
| III One backend | extends `fleet` (3 routes, **staff gateway 246 → 249 / 300**, under 270; 1 scheduled function). PostHog client moved to `@effy/edge-shared`, not copied | ✅ |
| IV Auth isolation | admin-only actions read the staff record (`hasStaffRole`), never the token; deleting the driver-pool user is the fleet service's existing permission widened to `AdminDeleteUser` | ✅ |
| V Design | profile uses existing detail rows; confirm via the shadcn AlertDialog with typed name; driver app page in the driver kit (`DriverRows`, hairlines, no boxes) | ✅ |
| VI Layered | job → service → repository; Cognito and PostHog behind small ports for tests | ✅ |
| VII Observability | three metrics, a Terraform alarm on failures; logs carry ids and error classes only | ✅ |
| Real-world identifiers | anonymised email uses the reserved `.invalid` name; reminder to `workspace-admin@` via SSM | ✅ |
| Documents (128) | the notice's gap is filled and its effective date moves | ✅ |

No violations.

## Project Structure

### Documentation (this feature)

```text
specs/131-driver-leaving-data/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/http-and-words.md
└── checklists/requirements.md
```

### Source Code

```text
db/migrations/20261216100000_driver_retention.sql

packages/shared-types/src/driver-retention.ts (+ .fixtures.json, + test)
packages/shared-types/src/fleet*.ts                        # AdminDriverProfile.retention
packages/legal-content/src/documents/driver-privacy/v1.md  # gap filled, date moved
packages/legal-content/src/documents.test.ts               # the notice states the periods
packages/emails/templates/staff-driver-data-hold/ + catalog

apis/edge-api/shared/src/analytics-deletion.ts             # moved from customer/src/erasure/analytics.ts
apis/edge-api/customer/src/erasure/analytics.ts            # imports the shared client
apis/edge-api/fleet/src/retention/{repository,service,job}.ts
apis/edge-api/fleet/src/retention/{retention.container.test,retention.guard.test}.ts
apis/edge-api/fleet/src/functions/driver-retention-scheduled.ts
apis/edge-api/fleet/src/functions/driver-erase-personal-v1-post.ts
apis/edge-api/fleet/src/functions/driver-erasure-hold-v1-post.ts
apis/edge-api/fleet/src/functions/driver-erasure-hold-v1-delete.ts
apis/edge-api/fleet/src/drivers/{service,repository}.ts    # left_on; restore refused; profile retention block
apis/edge-api/fleet/src/drivers/cognito.ts                 # deleteDriverUser
apis/edge-api/fleet/src/shared/audit.ts                    # REDACTED_FIELDS + notes, licence class/expiry, avatar
apis/edge-api/fleet/src/shared/handler-support.ts          # guard level "admin"
apis/edge-api/fleet/serverless.yml                         # 3 routes, schedule, IAM, PostHog env

infra/envs/dev/…alarms                                      # DriverErasureFailures

apps/back-office/src/features/drivers/…                     # retention block, Erase now, Keep for now / Release
apps/driver-mobile/shared/src/commonMain/…/account/YourDataScreen.kt + DriverRetentionWords.kt
```

**Structure Decision**: existing `fleet` service and stack; no new stack.

## Deploy order

`db-up` → `apply` → `customer` (shared analytics client) → `fleet` → back-office → `legal-docs` → driver app build.

## Complexity Tracking

None.
