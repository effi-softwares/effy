# Implementation Plan: Card Disputes

**Branch**: `dev` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/130-card-disputes/spec.md`

## Summary

The payment provider's dispute events, ignored today, are recorded by the one webhook into three new tables (dispute,
append-only history, append-only money movements) through one writer in `@effy/edge-shared/payments` (`disputes.ts`). Staff
are alarmed at once (`DisputesOpened`) and emailed (new `staff-dispute` template to the operational mailbox), including
reminders 3 and 1 days before the deadline, by a scheduled `admin` function (`disputeMail`, every 5 minutes - research R6), and see disputes in a new back-office Orders › Disputes list and page
(three new `orders` routes on the staff gateway) plus the order page and activity log. Every refund passes one new check in
`recordRefundIn`: refused for staff, held for shops. Lost money is a new disputes money export.

## Technical Context

**Language/Version**: TypeScript 5 (Node 22 Lambdas; React 19 back-office)
**Primary Dependencies**: Serverless Framework v3, `stripe` SDK (only in `shared/src/payments/gateway.ts`), email-kit,
TanStack Router/Query, `@effy/web-kit/data-table`, `@effy/web-kit/activity-log`
**Storage**: PostgreSQL 16, raw SQL, Goose (one migration)
**Testing**: vitest (unit + container tests on a local Postgres), back-office vitest + Testing Library
**Target Platform**: AWS Lambda (ap-southeast-2) behind the shared (webhook) and staff (back-office) gateways
**Project Type**: web service + web console
**Performance Goals**: staff emailed within 10 minutes of the provider's message (SC-001); webhook handling < 1 s
**Constraints**: no timers on screens (live kind `disputes`); idempotent and order-proof; shops and customers never told
**Scale/Scope**: a handful of disputes a month; 1 migration, 3 routes, 1 scheduled function, 1 email template, 2 screens

## Constitution Check

| Principle | Check | Result |
|---|---|---|
| I Spec-driven | spec → plan → tasks; spec corrected (US4, FR-016/018, FR-015) when research found the money moves at opening | ✅ |
| II Shared contracts | DTOs, status/reason words, tones, the refund sentence in `@effy/shared-types/disputes.ts` | ✅ |
| III One backend | extends `commerce` (webhook, reminders - shared gateway / no route) and `orders` (3 routes, **staff gateway 243 → 246 / 300**, under 270). One writer of dispute rows (`@effy/edge-shared/payments/disputes.ts`), one refund check (`recordRefundIn`). No new compute | ✅ |
| IV Auth isolation | staff routes behind the back-office authorizer; admin/manager via `requireWriter`; webhook stays signature-verified | ✅ |
| V Design | console list = DataTable; statuses on the closed tone mapping (needs answer → warning, under review → brand, won → success, lost → destructive, ended → muted); no cards; page-shaped skeletons; guided tour | ✅ |
| VI Layered | handler → service → repository per route; provider behind `PaymentGateway` | ✅ |
| VII Observability | `DisputesOpened`, `DisputeEmails{kind,outcome}`, `WebhookEvents{type}`; Terraform alarm to the alerts topic | ✅ |
| Real-world identifiers | email goes to `workspace-admin@` via the SSM value Terraform derives; no new address | ✅ |
| Money logic once | refunds still only in `@effy/edge-shared/payments`; disputes added there | ✅ |
| Live updates | announce after commit, `ops` scope only; no `refetchInterval` | ✅ |

No violations. Post-design re-check: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/130-card-disputes/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/http.md · contracts/webhook-and-email.md · contracts/tour.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code

```text
db/migrations/20261216090000_payment_disputes.sql

packages/shared-types/src/disputes.ts                 # statuses, words, tones, DTOs, DISPUTED_REFUND_SENTENCE
packages/shared-types/src/live.ts                     # + "disputes"
packages/emails/templates/staff-dispute/              # template + schema
packages/emails/src/catalog.ts                        # + "staff-dispute"

apis/edge-api/shared/src/payments/
├── gateway.ts                                        # toWebhookEvent: dispute events → WebhookEvent.dispute
├── disputes.ts                                       # ONE writer: recordDisputeEvent, claimEmail, releaseHeld, words for email
├── disputes.guard.test.ts                            # no other INSERT/UPDATE of payment_dispute*
└── refunds/repository.ts                             # recordRefundIn: onDispute refuse|hold; lost cents off the ceiling
apis/edge-api/shared/src/payments/refunds/errors.ts   # PaymentDisputedError
apis/edge-api/shared/src/payments/refunds/respond.ts  # 409 payment_disputed

apis/edge-api/commerce/src/webhook/handler.ts         # route dispute events; after-commit email/metric/announce/release
apis/edge-api/commerce/src/disputes/reminders.ts      # + functions/dispute-reminders-scheduled.ts
apis/edge-api/commerce/serverless.yml                 # schedule, SSM reply_to_internal + stripe livemode

apis/edge-api/orders/src/disputes/{repository,service}.ts
apis/edge-api/orders/src/functions/disputes-v1-get.ts
apis/edge-api/orders/src/functions/dispute-v1-get.ts
apis/edge-api/orders/src/functions/dispute-held-refund-v1-post.ts
apis/edge-api/orders/src/orders/…                     # order detail: disputes[]
apis/edge-api/orders/src/activity/order.ts            # dispute history entries
apis/edge-api/orders/src/reports/money.ts             # report "disputes"
apis/edge-api/orders/serverless.yml                   # 3 routes

apis/edge-api/shop/src/functions/order-refund-v1-post.ts  # onDispute: "hold"; held reported as submitted

infra/envs/dev/commerce-alarms.tf                     # DisputesOpened alarm
infra/envs/dev/…                                      # SSM /effy/dev/stripe/livemode = false

apps/back-office/src/features/disputes/               # list, detail, held-refund actions, queries, repo, model
apps/back-office/src/routes/orders.tsx                # /orders/disputes, /orders/disputes/$disputeId
apps/back-office/src/features/orders/OrderDetailScreen.tsx  # dispute notice
apps/back-office/src/features/live/routes.ts          # disputes → ["disputes"], ["orders"]
apps/back-office/src/features/tours/tours.ts          # tour `disputes`
apps/back-office/src/features/reports/exports/…       # Disputes export option
```

**Structure Decision**: existing services only (`commerce`, `orders`, `shop` touch-up) plus the shared payments library;
no new stack.

## Deploy order

`db-up` → `apply` → `commerce` → `orders` → `shop` → back-office → add the five events to the provider's endpoint.
The library change (`recordRefundIn`) reaches each refunding service on its own deploy; until `shop` is deployed a shop
refund on a disputed order is refused by the provider as today (no regression).

## Complexity Tracking

None.
