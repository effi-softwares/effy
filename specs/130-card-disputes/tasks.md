# Tasks: Card Disputes (130)

**Input**: `specs/130-card-disputes/` - plan.md, spec.md, research.md, data-model.md, contracts/
**Tests**: included - the platform's money paths always carry unit, container and guard tests (constitution Quality Gates).

Paths: `EA` = `apis/edge-api`, `BO` = `apps/back-office/src`, `ST` = `packages/shared-types/src`.

## Phase 1: Setup

- [x] T001 Write migration `db/migrations/20261216090000_payment_disputes.sql` per data-model.md: `payment_dispute`, `payment_dispute_event` (append-only trigger like 096's `label_read`), `payment_dispute_movement` (append-only), indexes, the ended CHECK, and `refund.status` CHECK + `held` (drop and re-add `refund_status_check`); Goose Down reverses
- [x] T002 [P] Create `ST/disputes.ts` - `DISPUTE_STATUSES`, `DisputeStatus`, `ENDED_DISPUTE_STATUSES`, `REFUND_BLOCKING_STATUSES`, `DISPUTE_STATUS_WORDS` (FR-015 words), `DISPUTE_REASON_WORDS` (provider reason codes → plain words), `disputeTone()` (research R3), `DISPUTED_REFUND_SENTENCE`, DTOs `DisputeListRow`, `DisputeDetail`, `OrderDisputeSummary` per contracts/http.md; export from `ST/index.ts`; tests in `ST/disputes.test.ts`
- [x] T003 [P] Add `"disputes"` to `LIVE_KINDS` in `ST/live.ts` and update any live kind fixture/contract test that lists every kind

## Phase 2: Foundational (blocks every story)

- [x] T004 Extend `EA/shared/src/payments/gateway.ts`: event constants for the five `charge.dispute.*` events; `WebhookEvent.dispute` per contracts/webhook-and-email.md; `toWebhookEvent` maps the Dispute object (amount, currency, reason, status, `evidence_details.due_by`, `has_evidence`/`submission_count`, `livemode`, `created`, `payment_intent`, `balance_transactions` → movements) and the event's `created`; update `gateway.test.ts` (the existing `charge.dispute.created` expectation changes)
- [x] T005 Create the one writer `EA/shared/src/payments/disputes.ts`: `recordDisputeEvent(tx, evt)` - match payment/order by intent, upsert by `provider_dispute_id` applying only when `eventCreatedAt >= last_event_at` (R2), history row on status/evidence change keyed by event id, movements `ON CONFLICT DO NOTHING`, set/clear `ended_at`; returns `{ disputeId, orderId, firstSight, ended, newStatus, claims }` where claims are the once-only email kinds claimed with `UPDATE … WHERE <col> IS NULL RETURNING` (opened/warning on first sight, outcome on end); `claimReminder(tx, id, "3d"|"1d")`; export from `EA/shared/src/payments/index.ts`
- [x] T006 [P] Guard `EA/shared/src/payments/disputes.guard.test.ts`: no `INSERT`/`UPDATE`/`DELETE` on `payment_dispute*` outside `disputes.ts` and the migration (source scan over every service, like `refund-append-only.guard.test.ts`)
- [x] T007 Container test `EA/shared/src/payments/disputes.container.test.ts` (local Postgres per the cleanup-programme method): first sight, redelivery (one row, one claim), out-of-order (older event ignored), warning → dispute, closed won/lost, unmatched intent ("order not found"), movements once

**Checkpoint**: disputes can be recorded from verified events.

## Phase 3: User Story 1 - Staff told the moment a dispute arrives (P1) 🎯 MVP

**Goal**: a dispute arriving at the webhook is recorded, emails the operational mailbox once and fires the alarm.
**Independent test**: a test-mode `…0259` payment → one dispute row, one email, alarm once; resend the event → nothing more.

- [x] T008 [P] [US1] Email template `packages/emails/templates/staff-dispute/template.tsx` + `messages.en.json` (kinds opened / warning / reminder / outcome, subjects per contracts/webhook-and-email.md, fixtures for each kind, no card or contact details); add `"staff-dispute"` to `packages/emails/src/catalog.ts` (audience back-office, platform, swallow); run `pnpm --filter @effy/emails email:gen`
- [x] T009 [US1] `EA/commerce/src/disputes/mail.ts` - `sendDisputeEmail(kind, disputeId)`: reads the dispute + order number + customer name, formats the deadline on `OPERATING_TZ`, link `${BACK_OFFICE_URL}/orders/disputes/<id>`, sends `staff-dispute` to `MAIL_REPLY_TO_INTERNAL` (refuse to send, log, when unset), never throws; metric `DisputeEmails{kind,outcome}`
- [x] T010 [US1] Route dispute events in `EA/commerce/src/webhook/handler.ts`: inside the `stripe_event` transaction call `recordDisputeEvent`; ignore (log + `ignored`) an event whose `livemode` ≠ `STRIPE_LIVEMODE === "true"`; after commit: claimed emails, `DisputesOpened` metric on first sight of a formal dispute or warning, `announce([{ scope: "ops", kind: "disputes" }, { scope: "ops", kind: "orders" }])`; update the handler's dependencies in `EA/commerce/src/lib/wiring.ts`
- [x] T011 [US1] `EA/commerce/serverless.yml`: `MAIL_*` keys (all of `MAIL_ENV_KEYS`), `BACK_OFFICE_URL`, `STRIPE_LIVEMODE: ${ssm:/effy/${sls:stage}/stripe/livemode}`, `ses:SendEmail` on the identity + configuration set; keep `config.contract.test.ts` passing (update its list)
- [x] T012 [P] [US1] (dev only; prod has no commerce root yet - in before-submitting.md) Terraform: SSM `/effy/dev/stripe/livemode` (`"false"`) and the `DisputesOpened` alarm (≥ 1 in 5 min, notBreaching, alerts topic) in `infra/envs/dev/commerce-alarms.tf`; same in `infra/envs/prod/` only if that root already declares commerce alarms (otherwise note it in the prod list)
- [x] T013 [US1] Tests `EA/commerce/src/webhook/handler.test.ts`: dispute event routed, duplicate → `duplicate`, wrong livemode → ignored, after-commit email/metric/announce called once, nothing after a rollback

## Phase 4: User Story 2 - Back-office shows every dispute (P1)

**Goal**: Orders › Disputes list and page, order page notice, live updates.
**Independent test**: disputes in several states show with words and deadlines; detail opens the provider's dashboard.

- [x] T014 [US2] `EA/orders/src/disputes/repository.ts` - list (via `parseListQuery`: `q`, `status`, sort `due|opened|amount` ending in id), detail (history, movements, held refunds, customer's paid orders and disputes counts), order summaries for an order
- [x] T015 [US2] `EA/orders/src/disputes/service.ts` - maps rows to DTOs; `providerUrl` = `https://dashboard.stripe.com/${livemode ? "" : "test/"}disputes/<id>`
- [x] T016 [US2] Routes `EA/orders/src/functions/disputes-v1-get.ts` and `dispute-v1-get.ts` (`requireWriter`), wired in `EA/orders/serverless.yml` (`GET /orders/v1/disputes`, `GET /orders/v1/disputes/{disputeId}`)
- [x] T017 [US2] Order detail gains `disputes: OrderDisputeSummary[]` in `EA/orders/src/orders/repository.ts` / `service.ts` and its shared DTO
- [x] T018 [P] [US2] Container test `EA/orders/src/disputes/disputes.container.test.ts` (list filters/sort/search, detail, order summaries, unknown id 404)
- [x] T019 [US2] Back-office feature `BO/features/disputes/` - `repo.ts`, `queries.ts` (keys under `["disputes"]`), `list.ts` (list model per 103), `DisputesScreen.tsx` (DataTable: order, customer, amount, reason, status pill by `disputeTone`, deadline + time left, evidence sent; open first by default; page skeleton), `DisputeDetailScreen.tsx` (status, deadline, reason, amount, "Open in Stripe", history, movements, evidence facts from the order detail query - lines, address, delivery proof photo, hand-overs - and the customer's counts; `DetailPageSkeleton`), `access.ts` (admin/manager)
- [x] T020 [US2] Routes `/orders/disputes` and `/orders/disputes/$disputeId` in `BO/routes/orders.tsx` (+ the router tree file), nav entry "Disputes" under Orders in `BO/components/shell/nav.ts` (admin/manager)
- [x] T021 [US2] Order page notice in `BO/features/orders/OrderDetailScreen.tsx`: "Payment disputed · <status words> · <n> days left" linking to the dispute (link for admin/manager, text for csa)
- [x] T022 [US2] Live: `BO/features/live/routes.ts` maps `disputes` → `["disputes"]`, `["orders"]`
- [x] T023 [US2] Tours: add `DS - Disputes` and `DD - Dispute` tables to `specs/107-backoffice-guided-tours/spec.md` (words from contracts/tour.md, admin/manager marks), codes in `BO/features/tours/codes.ts`, tours in `BO/features/tours/tours.ts`, `data-tour` marks on the screens, `useTourPage` on both
- [x] T024 [P] [US2] Back-office tests: `BO/features/disputes/DisputesScreen.test.tsx`, `DisputeDetailScreen.test.tsx` (words, deadline, provider link, skeleton shape), the tours and skeleton guards pass

## Phase 5: User Story 3 - The status follows the provider (P2)

**Goal**: history in the activity log, outcome email, reminders.
**Independent test**: take a test dispute to won and to lost; reminders sent at 3 and 1 days, once each.

- [x] T025 [US3] Order activity: dispute history entries in `EA/orders/src/activity/order.ts` ("Card dispute opened - <status>, <amount>", "Card dispute: <status>", "Card dispute won/lost…")
- [x] T026 [US3] Reminders (tested by the shared container test, `claimReminders`) `EA/commerce/src/disputes/reminders.ts` (select open needs-answer disputes without evidence, due within 3 d / 1 d, `claimReminder`, send `reminder`) + `EA/commerce/src/functions/dispute-reminders-scheduled.ts`; schedule `rate(30 minutes)` in `EA/commerce/serverless.yml`; failures alarmed like the other commerce scheduled functions
- [x] T027 [P] [US3] Tests: `EA/commerce/src/disputes/reminders.test.ts` (window edges on Effy's clock, evidence submitted → none, ended → none, second run → none); activity entries in the orders activity test

## Phase 6: User Story 4 - Disputed money in the exports (P2)

**Goal**: a disputes money export.
**Independent test**: export a period with taken and returned movements and a warning.

- [x] T028 [US4] Add `disputes` to `MONEY_REPORTS` in `EA/orders/src/reports/money.ts` (columns per contracts/http.md, movements by their day on Effy's clock, warnings with `none`); extend `money.container.test.ts`
- [x] T029 [US4] Back-office Exports: a "Disputes" option in `BO/features/reports/exports/ExportsScreen.tsx` and the RX tour's money step text in the 107 spec + `tours.ts` (mention disputes; raise the RX tour `version`)

## Phase 7: User Story 5 - Refunds on a disputed payment (P3)

**Goal**: staff refunds refused with the reason; shop refunds held; held refunds settled when the dispute ends.
**Independent test**: refund/cancel on a disputed order refused; shop refund held; won → sent; lost → staff Send/Cancel.

- [x] T030 [US5] `EA/shared/src/payments/refunds/errors.ts` `PaymentDisputedError(disputeId)`; `respond.ts` maps it to 409 `payment_disputed` with `DISPUTED_REFUND_SENTENCE`
- [x] T031 [US5] `recordRefundIn` in `EA/shared/src/payments/refunds/repository.ts`: input `onDispute: "refuse" | "hold"` (default refuse); under the payment lock read blocking disputes → refuse throws, hold writes `status = 'held'`; `COUNTS_AGAINST_CEILING` includes `held`; `PaidContext.cardPaidCents` less lost dispute amounts; `held` card part never submitted by `issue` (return `submitted`-shaped result for the shop)
- [x] T032 [US5] (113's unplaced refund left as is: its order was never placed, so no dispute can block it in practice) Repository functions (the only place refund rows change): `heldForOrder`, `releaseHeld(refundId)` (`held` → `submitting`, then `submitRecorded`), `cancelHeld(refundId)` (`held` → `refused`, `failure_reason = 'dispute_lost'`); the shop route `EA/shop/src/functions/order-refund-v1-post.ts` passes `onDispute: "hold"` and reports `held` as `submitted`; 113's `recordUnplacedRefund` passes `hold`
- [x] T033 [US5] Customer cancel (`EA/commerce/src/functions/order-cancel-v1-post.ts` path) maps `PaymentDisputedError` to its existing not-cancellable answer; `EA/shared/src/delivery/override.ts` compensation refuses with it; back-office refund and cancel error text in `BO/features/orders/refundErrorText.ts` / `errorText.ts` show the sentence with a link to the dispute
- [x] T034 [US5] On end in `disputes.ts`: won / warning closed / prevented → held refunds of that order moved to `submitting` in the event transaction and submitted after commit by the webhook (`submitRecorded`); lost → left held
- [x] T035 [US5] Route `EA/orders/src/functions/dispute-held-refund-v1-post.ts` (`POST /orders/v1/disputes/{disputeId}/held-refunds/{refundId}`, `requireWriter`, body `{action, expectedAmount}`, 409 `dispute_open` / `refund_changed`, audit, announce) in `EA/orders/serverless.yml`; Send / Cancel buttons with confirm on the dispute page (`BO/features/disputes/HeldRefunds.tsx`)
- [x] T036 [P] [US5] Tests: `refunds.container.test.ts` cases (refuse, hold, ceiling counts held, lost reduces card ceiling, release, cancel), shop route reports held as submitted, `refund-append-only.guard.test.ts` still passes, the held-refund route

## Phase 8: Polish

- [x] T037 [P] Add the new tables' text columns as non-personal in the erasure scan (`EA/customer/src/erasure/erasure.container.test.ts`) if it flags them
- [x] T038 [P] `gateway-capacity.contract.test.ts` - staff gateway 246 / 300; `change-map.guard.test.ts` / `customer-announce.guard.test.ts` pass (disputes announce to ops only)
- [x] T039 [P] Docs: `CLAUDE.md` feature list + a short Disputes note under Money; `FEATURE-HISTORY.md` entry (built, not deployed; operator steps from quickstart.md); `docs/store-submission/before-submitting.md` prod list: add the five dispute events to the live webhook endpoint
- [x] T040 Run the suites: `pnpm --filter @effy/shared-types test`, `@effy/emails test`, `@effy/edge-shared` (unit + container), commerce, orders, shop, back-office typecheck + test; fix what fails

## Dependencies

- Phase 1 → Phase 2 → US1 (MVP). US2 needs Phase 2 (rows) only; US3 needs US1's mail; US4 needs Phase 2; US5 needs Phase 2 and US2's detail page for the buttons.
- Within US5: T030 → T031 → T032/T033/T034 → T035.

## Parallel examples

- Phase 1: T002 and T003 beside T001.
- US1: T008 and T012 while T009–T011 are written.
- US2: T018 and T024 once their code exists; back-office (T019–T023) in parallel with T014–T017 against the contract.

## Implementation strategy

MVP = Phases 1-3 (staff are told). Then US2 (see and work them), US5 (refund safety), US3, US4. Each phase leaves the
platform working; deploy order in plan.md.
