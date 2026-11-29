---
description: "Task list for 122 - Account Deletion, Ready for the Stores"
---

# Tasks: Account Deletion, Ready for the Stores

**Input**: `specs/122-account-deletion-store-ready/` - spec.md, plan.md, research.md (R1-R15), data-model.md, contracts/, quickstart.md,
design/account-deletion.html ("board N").

**Tests**: included. The plan makes the fixtures, container suites and host tests the proof.

**Organization**: by user story. **[P]** = different files, no dependency on an unfinished task.

Short paths:
- `CUS` = `apis/edge-api/customer/src` · `SH` = `apis/edge-api/shared/src` · `ST` = `packages/shared-types/src`
- `CW` = `apps/customer-web` · `CM` = `apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile`
- `CMT` = `apps/customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile`

---

## Phase 1: Setup

- [X] T001 Write `db/migrations/20261130090000_account_deletion_store_ready.sql` per data-model.md: `customer_closure_request.completion_email_at`; `delivery_proof.media_removed_at`, the two widened CHECKs and `delivery_proof_removed_ck`; `analytics_deletion` with its partial index and `REVOKE ALL … FROM effy_shopper`. Full Down (the Down deletes nothing but must fail loudly if a proof has a removed file). Run goose up / down / up on a scratch Postgres (`LANG=en_US.UTF-8 initdb --locale=en_US.UTF-8`).
- [X] T002 [P] Terraform: new `infra/envs/dev/erasure-ledger.tf` - private bucket `effy-<env>-erasure-ledger` (block public access, versioning, SSE, TLS-only policy, expiry 400 days and 1 day noncurrent), SSM `/effy/<env>/customer/erasure_ledger_bucket`. Name from `module.shared.name_prefix`.
- [X] T003 [P] Terraform: PostHog deletion config in `infra/envs/dev/variables.tf` (`posthog_project_id`, default `""`; the private API host is derived from `posthog_host`) and `infra/envs/dev/housekeeping.tf` - secret shell `<prefix>-posthog-private-key` (no value; seed command in the comment, 113's precedent) with SSM for its ARN, the project id and the host (SSM needs a non-empty value: store `none` when unset and document it).
- [X] T004 [P] Terraform alarms in `infra/envs/dev/housekeeping.tf`: `ClosureEmailFailed` ≥ 1 in an hour; `AnalyticsDeletionPending` > 0 in 24 of 24 hourly periods. Namespace `Effy/Housekeeping`, `aws_sns_topic.alerts`.

---

## Phase 2: Foundational (blocks every story)

- [X] T005 Write `ST/account-deletion.ts` and export it from `ST/index.ts`: `ERASED_ITEMS` (key, label), `KEPT_ITEMS` (key, title, reason - spec Words, exact), `deletionTimeline(stage, {closesOn, eraseOn})`, `publicTimeline()` (board 11), `daysLeftWords(n)` (spec Words incl. 1 and 0), `deletionDate("YYYY-MM-DD")` → "29 December" (with the year when it isn't this one), `DELETION_HELP_ANSWER`, `DELETION_PUBLIC_STEPS`. Pure, no zone maths.
- [X] T006 Write `ST/account-deletion.fixtures.json` (timeline at both stages, dates across a year end, days 0/1/23/30) and `ST/account-deletion.test.ts`: fixtures; no forbidden word (deactivate, freeze, pause, disable); the Kotlin copy of T010 is byte-identical.
- [X] T007 Change the closure DTOs in `ST/customer.ts` and `ST/customer-contract.ts` to contracts/closure-api.md: `ErasedItemDTO`, `RetainedItemDTO` (replacing `RetainedCategoryDTO`), `ClosureBlockerDTO.clearsOn`, the new `ClosurePreviewDTO`, `ClosureResultDTO` (no `allSessionsRevoked`), refusal words for `closure-blocked` / `closure-requested`. `ClosureState` gains `erased` only if the wire can carry it (it can't: leave it). Run `pnpm --filter @effy/shared-types contract:gen`.
- [X] T008 Build the new preview in `CUS/closure/service.ts` and `CUS/closure/repo.ts`: lists from T005, `closesOn`/`eraseOn`/`daysLeft`/`clearsOn` on Effy's clock (`OPERATING_TZ` helper in shared, R14), `activeRequest` with `past` and `canRestore` (false when past or `status <> 'active'`), `givenName`. Delete `CUS/closure/retained.ts` and fix its importers (keep the word "phone" out of `closure/service.ts`: `phone-isolation.test.ts`). Unit and container tests in `CUS/closure/service.test.ts`, `CUS/closure/repo.container.test.ts`: a Melbourne evening date, the last day, past, barred.
- [X] T009 [P] Account-state read for the website: `CW/lib/account-state.ts` - `accountState(session)` → `open | closing(preview) | gone(preview) | barred | unknown`, from `GET /customer/v1/closure` (R1), plus a unit test. Update `CW/app/(account)/account/privacy/{actions.ts,DeleteAccountFlow.tsx}` just enough to compile on the new DTO.
- [X] T010 [P] App: regenerate/copy the Kotlin contract; update `CM/features/account/{domain/AccountClosure.kt,data/HttpClosureRepository.kt}` to the new DTO (domain types with `LocalDate`-free `yyyy-mm-dd` strings); add `CM/features/account/domain/DeletionWords.kt` (twin of T005's timeline, dates, countdown) and `CMT/features/account/DeletionFixture.kt` + `DeletionWordsTest.kt`.
- [X] T011 [P] `DeletionTimeline` component for the app in `CM/features/account/presentation/deletion/DeletionTimeline.kt` (boards 1, 4): ordered, read by a screen reader as "Done / Now / Later, …", light and dark through `EffyRoles`, no colour literal.
- [X] T012 [P] Website parts in `CW/components/account-deletion/`: `DeletionTimeline.tsx` (an `<ol>`, server component), `ErasedList.tsx`, `KeptList.tsx`, each with its skeleton beside it.

**Checkpoint**: `pnpm -r typecheck`, shared-types and customer tests green; the app compiles.

---

## Phase 3: US1 - Coming back during the 30 days (P1) 🎯 MVP

**Goal**: signing in while closing shows the date and Restore, in the app and on the website.

**Independent test**: delete, sign in on both, restore on one; the other works at once (quickstart 4-7, 9, 13).

- [X] T013 [US1] Server restore: `CUS/closure/repo.ts` `restoreAccount` also requires `status = 'active'`; `CUS/functions/customer-closure-v1-restore.ts` answers `closure-final` with `eraseOn` (Effy's clock) and 403 for barred. Tests in `CUS/closure/service.test.ts` and the container suite.
- [X] T014 [US1] App session: rewrite the 403 path in `CM/core/session/{SessionManager,SessionState}.kt` per R2 and data-model.md "Client state" - new `Closing(givenName, eraseOn, daysLeft, canRestore, past)`, `Closed(closedOn, eraseOn, maskedEmail)`, `Restored(customer)`; on 403 read the preview through a `ResolveRefusal` use case; keep Cognito signed in for `Closing` and `Barred`; leaving `Authenticated` runs the device clean-up (cart, saved, searches, analytics identity) but not a Cognito sign-out; resolve failure → `Unreachable`; `restore()`, `finishRestored()`, `finishClosed()`. Remove `setClosing`; `SessionWriter.setBarred` becomes `recheck()`. Wire in `CM/app/AppContainer.kt`.
- [X] T015 [US1] App tests in `CMT/core/session/SessionManagerTest.kt`: closing at launch, at sign-in and mid-session; barred; barred and closing; past; preview unreachable then retry; restore → `Restored` → `Authenticated` fires `onAuthenticated` once; restore refused (final); sign out from `Closing`; an outage is never a refusal.
- [X] T016 [US1] App: `onForbidden` in `CM/core/http/EffyHttpClient.kt` (signed-in client only, and only while `Authenticated`) → `session.recheck()` behind one mutex; replace the two `setBarred()` calls in `CM/features/account/presentation/{AccountScreens,PersonalDetailsScreen}.kt`.
- [X] T017 [US1] App screens in `CM/features/account/presentation/closing/`: `WelcomeBackScreen.kt` (board 5, 10; no Restore when `canRestore` is false), `RestoredScreen.kt` (6), `DeletedScreen.kt` (8), one `ClosingViewModel.kt` (working, error). Replace the inline `Closing` block in `CM/app/App.kt` and make every `when` on `SessionState` exhaustive. Pinned actions stay reachable at large text; the days are one spoken sentence.
- [X] T018 [P] [US1] Website gate: route group `CW/app/(gate)/layout.tsx` (`StorefrontChrome`, no account sidebar) and `CW/app/(gate)/account/restore/{page,RestoreForm,actions}.tsx` (boards 15, 8): `getSession` or sign-in with `next`; `accountState`; open → `/account`. Restore is a Server Action → `/account?restored=1`. A failed read shows a retry, never "deleted". Skeleton shaped like the page; `robots: noindex`.
- [X] T019 [US1] Website: `CW/lib/dal.ts` - on a 403 use `accountState`: closing/gone → `/account/restore`, barred → `/account/restricted`, else `/account/unavailable`; correct the comment (R3). Tests with a fake client in `CW/lib/account-state.test.ts`. (`/account/restricted` is T043; until then it falls back to unavailable.)
- [X] T020 [US1] Website: `CW/app/(auth)/_lib/session-actions.ts` returns `{ result, goTo }` (one `/me` read; on 403 the state's page; a failed read → no `goTo`); `handOverSession` in `session-handoff.ts` returns it; `SignInForm.tsx`, `SignUpForm.tsx`, `CallbackHandler.tsx` navigate to `goTo ?? next` and skip the cart/saved merge when `goTo` is set. Update their tests.
- [X] T021 [P] [US1] Website: restored confirmation on `CW/app/(account)/account/page.tsx` for `?restored=1` (board 6's words, once, polite live region).
- [X] T022 [P] [US1] Back-office words (FR-018) in `apps/back-office/src/features/customers/CustomerDetailScreen.tsx`: "They can sign in before then and choose to restore it." Update its test and tour text if it repeats the sentence.

**Checkpoint**: MVP. A closed account can be restored from both clients.

---

## Phase 4: US2 - Deleting is clear and has an ending (P1)

**Goal**: review → code → done, with resend, and nothing left in the browser.

**Independent test**: quickstart 1-3, 8, 11.

- [X] T023 [US2] Server: `paymentsGoingThrough(customerId)` in `CUS/closure/service.ts` with the gateway's `retrievePaymentIntent` (R5), called before `verifyEmailCode`; read-only. Tests: processing, requires_capture, succeeded, unreachable refuse with the code unspent; requires_payment_method proceeds.
- [X] T024 [US2] Server: closed means closed (R6) - `globalSignOut` best effort with `ClosureSignOutFailed`; `200 { closedOn, eraseOn, maskedDestination }`; emit `AccountClosed` / `AccountRestored`. Typed `closure-blocked` and `closure-requested` in `CUS/functions/customer-closure-v1-{challenge,post}.ts` (R13). Tests in `CUS/closure/service.test.ts`.
- [X] T025 [US2] App flow in `CM/features/account/presentation/deletion/`: `DeletionViewModel.kt` (review, code, sending, resend countdown through `resendVerdict`, wrong code, payment in progress, blocked/requested → re-read), `DeletionFlow.kt(container, onExit, onClosed)` with `ReviewStep` (board 1), `KeptSheet` (`EffySheet`, 2), `CodeStep` (3). No navigator inside; no `::localFun` capturing state. On success → `session.setClosed(...)` and full sign-out. Skeletons via `EffyLoading`. Remove `DeleteAccountScreen.kt`; host the flow from `AccountScreens.kt`.
- [X] T026 [US2] App: `closing/ClosedScreen.kt` (board 4) at the root; Back to shopping → `Guest`, both stacks reset, Home selected (today's `goHomeAsGuest` order).
- [X] T027 [P] [US2] App tests `CMT/features/account/DeletionViewModelTest.kt`: resend after 30 s only; a wrong code keeps the step and the digits typed (as sign-in does); payment in progress keeps the code step; blocked mid-flow; double tap sends once; success sets `Closed`. Update `AccountCentreTest.kt`.
- [X] T028 [US2] Website: `CW/app/(account)/account/privacy/delete/page.tsx` (board 12, server-read preview, `requireCustomer`) and `CW/components/account-deletion/{DeleteFlow,CodeDialog}.tsx` (board 13: `ResponsiveModal`, `CodeField`, `useCodeResend`, no auto-submit, no dismiss while pending). `privacy/page.tsx` + `sections.tsx` keep a short panel with **Delete account** linking there. Move `actions.ts` to `CW/components/account-deletion/actions.ts`; every refusal gets its own words; delete `DeleteAccountFlow.tsx`.
- [X] T029 [US2] Website: on success revoke the refresh token and clear cookies (`lib/sign-out.ts`), set the 10-minute `HttpOnly` cookie (R15; add it to `lib/session-cookies.ts` conventions, path `/account-closed`) and redirect. `CW/app/(gate)/account-closed/{page.tsx,ClearDevice.tsx}` (board 14): no cookie → Home; `ClearDevice` clears cart, saved, merge notice, recently viewed and `resetIdentity()`. Remove `?reason=account-deleted`.
- [X] T030 [P] [US2] Website tests: `CW/components/account-deletion/DeleteFlow.test.tsx` (dates, points, resend, wrong code, payment, blocked), `ClearDevice.test.tsx`; move `deletion-copy.test.ts` to the new folder and point its ROOTS at every deletion file.
- [X] T031 [P] [US2] Telemetry: the five events (plan VII) in `CM/core/observability/AnalyticsEvent.kt` and `CW/lib/telemetry.ts`, fired from the two flows and the restore screens, with `surface`. No ids, no email.

---

## Phase 5: US3 - Told by email at each step (P1)

**Goal**: code, closed, restored, erased; the last leaves no trace.

**Independent test**: quickstart 2, 7, 14.

- [X] T032 [P] [US3] Templates in `packages/email-kit/src/`: `catalog.ts` + `templates/{account-closed,account-restored,account-erased,auth-account-deletion-code}.mjml` + fixtures, a `components/deletion-timeline.mjml` include, boards 16-19's words (dates via T005). Tests in `packages/email-kit/test/account-deletion.test.ts`; regenerate.
- [X] T033 [US3] Code email (R4): `CUS/password/cognito.ts` `sendEmailVerificationCode(accessToken, purpose?)` sends `ClientMetadata` (closure only); `apis/edge-api/auth/src/functions/custom-message.ts` picks the template for that purpose on `CustomMessage_VerifyUserAttribute` only. Tests in `custom-message.test.ts`: with, without, unknown purpose; another trigger with it.
- [X] T034 [US3] Deliverability ignores it (R7): `apis/edge-api/admin/src/deliverability/service.ts` `parseOutcome` returns `[]` for `account-erased`, every event type; test in `service.test.ts`. Export the template id as one constant used by both sides.
- [X] T035 [US3] Closing and restoring emails in `CUS/closure/service.ts` after the commit (`sendEmail`, swallow, `ClosureEmailFailed`); restore link `${site}/account/restore` from a new env `SITE_URL` in `apis/edge-api/customer/serverless.yml` (SSM `web/site_url`). Tests: sent once, never before the commit, a failure doesn't fail the call.
- [X] T036 [US3] Erasure email: stamp `completion_email_at` in `eraseCustomer` (`CUS/erasure/repository.ts`, returns `notify`), send after the commit from `CUS/erasure/completion-email.ts` with the address in memory (`CUS/erasure/job.ts`). Extend `erasure.container.test.ts`: sent once; not when already stamped; not when the transaction fails; a send failure leaves it erased; the full-database scan still finds nothing.

---

## Phase 6: US4 - The public page and the policies tell the truth (P1)

**Goal**: one statement everywhere.

**Independent test**: quickstart 18-19.

- [X] T037 [P] [US4] Rewrite `CW/app/delete-account/page.tsx` to board 11 from T005 (static, within the guest budget): **Sign in to delete** → `/account/privacy/delete`, mail link from `sellerIdentity()`, `GuestDataControl` kept.
- [X] T038 [P] [US4] `CW/app/help/answers.ts` uses `DELETION_HELP_ANSWER`; the panel in `sections.tsx` uses T005; search the app's help and legal wording for other restatements and replace them.
- [X] T039 [US4] Privacy policy `packages/legal-content/src/documents/privacy-policy/v3.md` (v2 → superseded): retention, the 30 days, restore, delivery photos, analytics, the last email. No other section changes. `legal:gen` (TS + `LegalContent.kt`). Test in `packages/legal-content/src/documents.test.ts`: the current policy contains every `ERASED_ITEMS` / `KEPT_ITEMS` sentence and the 30 days.
- [X] T040 [US4] Rewrite `CW/e2e/account-deletion.spec.ts` to the new page and flow entry (the two stale expectations go); keep the guest and legal cases.

---

## Phase 7: US5 - Blocked orders and barred accounts (P2)

**Goal**: no dead ends.

**Independent test**: quickstart 10, 12.

- [X] T041 [P] [US5] App `deletion/BlockedStep.kt` (board 7): each order, one latest date, View order through a callback that is null for barred.
- [X] T042 [P] [US5] Website blocked state in `CW/components/account-deletion/DeleteFlow.tsx` (board 7's words; links hidden for barred) + test.
- [X] T043 [US5] Barred screens (board 9): app `closing/BarredScreen.kt` - Contact us (mail to `hello@` from the legal content), Delete my account → `DeletionFlow` at the root, Sign out; website `CW/app/(gate)/account/restricted/{page,delete/page}.tsx` (state must be barred; open → `/account`, closing → `/account/restore`) with the same `DeleteFlow`; its Server Actions work on `getSession` alone (the backend decides).
- [X] T044 [P] [US5] Tests: `CUS/closure/service.test.ts` barred preview → challenge → close → can't restore; `CMT` barred flow reaches `Closed`; `CW` the two pages' redirects.

---

## Phase 8: US6 - Nothing is left behind (P2)

**Goal**: photos, labels, analytics, backups.

**Independent test**: quickstart 14-17.

- [X] T045 [US6] `SH/lib/media.ts`: `deleteMediaVersions(key)` (list versions by exact key, paginated; delete all versions and markers; throw on partial errors) replaces `deleteMediaObject`; unit test with a fake client. IAM in `apis/edge-api/customer/serverless.yml` per contracts/erasure-job.md. Update `account-erasure-scheduled.ts`.
- [X] T046 [US6] Photos: `CUS/erasure/photos.ts` (erased customers, `captured_at < now() - 180 days`, `media_key` not null, 100 a run; files first, then the row) wired in `job.ts`, count `photosRemoved`. Container tests: 179 vs 181 days, an open customer untouched, a failed file leaves the row, `contactless` with no file. Retention constant in `ST/account-deletion.ts`; comment in `infra/envs/dev/media.tf` amended.
- [X] T047 [P] [US6] Readers: `apis/edge-api/driver/src/work/delivery.ts` `renderProof` → `mediaRemoved` (no missing-media metric), driver DTO regenerated, `apps/driver-mobile/.../features/history/{domain/History.kt,presentation/HistoryScreens.kt}` says "Photo removed". Tests.
- [X] T048 [US6] Ledger: `CUS/erasure/ledger.ts` (put, no personal detail) as the first step in `job.ts`; env and IAM in `serverless.yml`; a failed write leaves the account for the next run. Tests.
- [X] T049 [US6] Analytics: insert `analytics_deletion` in `eraseCustomer`; `CUS/erasure/analytics.ts` (PostHog bulk delete of the customer id and the sign-in id, events and recordings; 100 a run; stamps `accepted_at`; `none` config → skip) wired in `job.ts`, counts `analyticsRequested` / `analyticsPending`, metric; purge rows 400 days after acceptance. Env, secret IAM. Tests with a fake fetch: 202, errors in the body, 5xx, unconfigured, unseeded key. Verify the endpoint's current shape in PostHog's docs first.
- [X] T050 [P] [US6] Counts and words in `ST/housekeeping.ts` (`photosRemoved`, `analyticsRequested`, `analyticsPending`) and its test; `apis/edge-api/orders/src/housekeeping` if it lists counts.
- [X] T051 [US6] `apis/edge-api/ops/src/reapply-erasures.ts` + test, `make reapply-erasures` in `Makefile` (dry run unless `APPLY=1`; ids only; refuses without `SINCE`), and a `--labels` mode that lists and removes versions left behind for `courier-label/` keys no row references. `docs/runbooks/restore-a-backup.md`.
- [X] T052 [US6] Extend `CUS/erasure/erasure.container.test.ts` end to end: order of steps, each external failure retried, run twice = once, `analytics_deletion` present, re-applied account erased without an email.

---

## Phase 9: US7 - Ready to submit (P2)

**Goal**: the operator can fill in both store forms.

- [X] T053 [P] [US7] `docs/store-submission/review-notes.md`: demo account with a password (value supplied by the operator, never written), the path, the three steps, the 30 days and Restore, delete your own account.
- [X] T054 [P] [US7] `docs/store-submission/{data-safety-mapping,app-privacy-mapping,submission-checklist,publishing-runbook}.md`: match T005 word for word; policy v3; row 10; the driver app's "accounts can't be created in the app"; check both stores' pages on the day (SC-006). `specs/034-customer-account-center/SUBMISSION-BLOCKERS.md`: mark blockers 1, 3, 4 closed by 113 and 122, 2 the operator's.

---

## Phase 10: Polish & cross-cutting

- [X] T055 [P] Guards: `scripts/mobile-guard.sh`, `driver-guard.sh`, `check-no-refresh-timers.sh`, storefront token checks, customer-web bundle budget and dependency-cruiser, `gateway-capacity.contract.test.ts`, `background-alarms`, skeleton guards.
- [X] T056 Full verification: `pnpm -r typecheck`, `pnpm test`, container suites on local Postgres (customer, shared, commerce, orders, admin, notifications, driver), customer-web and back-office builds, `terraform fmt` + `validate`, customer and driver host tests and Android/iOS compiles.
- [X] T057 Compare every built screen with its board (app light and dark in the simulator/emulator if available, website at 390 and 1280) and fix differences; large text and screen-reader order.
- [X] T058 Record the feature: `FEATURE-HISTORY.md` entry (what, defects found, operator steps in quickstart order), one line in `CLAUDE.md` "Features recorded", `docs/audiences/customer-capabilities.md`, `docs/legal-review-links.md`, amend notes in 113's spec (FR-013 and the two assumptions) and 034's FR-041a.
- [ ] T059 OPERATOR: deploy and walk per quickstart.md; the PostHog key; production public page before the Play form.

---

## Dependencies

- Phase 1 → Phase 2 → everything. T005 → T006 → T010 (fixture copy).
- **US1** needs only Phase 2. **US2** needs Phase 2 (`Closed` comes from T014). **US3**: T032 → T033, T035, T036; T034 before T036 is ever deployed.
  **US4** needs T005 and, for the link, T028. **US5** needs T025, T028. **US6** is independent of the clients; T045 → T046; T036 and T048-T049 share `job.ts`,
  `repository.ts` (do in order). **US7** after US4 and US6.
- The website DTO change and the customer service deploy together.

## Parallel examples

- Phase 2: T009, T010, T011, T012 after T005-T008.
- US1: app (T014-T017) beside website (T018-T021) beside T022.
- US2: app (T025-T027) beside website (T028-T030).
- US3: T032 beside T034. US6: T047, T050 beside the job work. US7: T053, T054.

## Implementation strategy

1. **MVP** = Phases 1-2 + US1: a closed account can be restored, and nobody is told they are banned.
2. Then US2 + US3 (the journey and its emails), US4 (the truth) = submittable on paper.
3. Then US5-US7, polish. Deploy once, in the quickstart's order (`admin` before `customer`).
