# Implementation Plan: Account Deletion, Ready for the Stores

**Branch**: `122-account-deletion-store-ready` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md) | **Designs**: [design/account-deletion.html](./design/account-deletion.html)

## Summary

The backend deletes accounts properly; this makes the journey around it true, complete and good-looking.

- **Coming back** (R1-R3): on a refusal the clients read `GET /customer/v1/closure` and show Welcome back / deleted / barred. The app keeps the
  session instead of signing out, so Restore works; the website gets its restore pages.
- **Deleting** (R4-R6, R13-R15): three steps, resend, a deletion-specific code email, a payment check before the code is spent, a done screen.
- **Emails** (R7): closed, restored, erased. The last one leaves no trace of the address.
- **One statement** (R8): what is erased and kept, in `@effy/shared-types`, used everywhere and checked against privacy policy v3.
- **Nothing left behind** (R9-R11): delivery photos after 180 days, every stored version; analytics; a list that survives a restored backup.
- **A defect found**: the media bucket is versioned, so 113's courier-label "deletes" left the files. Fixed here.

**No new route, service, or package.** Both gateways are unchanged (staff 253/300).

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, Next.js 16, React 19), Kotlin 2.4 / CMP 1.11.1, PostgreSQL 16, Terraform.

**Primary Dependencies**: existing only. PostHog's HTTP API through `fetch`; S3, Cognito, SES SDKs already present.

**Storage**: one additive migration ([data-model.md](./data-model.md)); one private S3 bucket.

**Testing**: vitest unit and container suites (local Postgres); `account-deletion.fixtures.json` pinned in TypeScript and Kotlin; Kotlin host
tests; Playwright `account-deletion.spec.ts` rewritten; `legal-content` policy test; the quickstart walk.

**Target Platform**: customer, auth, admin and driver services; customer-web; customer app (iOS, Android); driver app (one history line); back-office (words only); Terraform.

**Project Type**: monorepo - serverless services, web apps, a KMP app, shared packages.

**Performance Goals**: restore screen within 2 s of sign-in (one extra read, only on a refusal); the job stays inside its existing time limit.

**Constraints**: no compatibility fields (customer and customer-web deploy together; no installed app builds); no timers (the 30 s resend
uses each client's existing resend countdown); no personal data in logs, metrics, runs or the ledger; app: no dialogs, no red, `EffySheet`;
guest pages' first-load budget; never edit a committed migration.

**Scale/Scope**: about 1 migration, 4 services, 2 clients, 4 email templates, 1 bucket, 2 alarms, 1 ops script, 6 docs.

## Constitution Check

*Checked before research and again after design: passing.*

| Principle | Status | How |
|---|---|---|
| **I. Spec-driven** | ✅ | spec → plan → tasks; designs approved 2026-11-29. Planning added to the spec: the SES suppression assumption and the label files (FR-020). |
| **II. Shared contracts** | ✅ | One statement and timeline in `@effy/shared-types`; Kotlin DTOs regenerated; the Kotlin twin is pinned to fixtures. `retained.ts` and three restated texts go. |
| **III. Single serverless backend** | ✅ | Extends `customer` (closure, erasure), `auth` (one template choice), `admin` (ignore one template), `driver` (proof reader). Shared gateway, no new route, nothing always-on. |
| **IV. Auth isolation** | ✅ | Customer pool only. The code stays Cognito's, authorized by the customer's own token. No new Cognito IAM. Restore stays an explicit act; barred can't restore. |
| **V. Design** | ✅ | Boards in Effy's tokens and kits; light and dark in the app; shadcn on the website; skeletons shaped like their page. Bordered groups (timeline, what's kept) use the kit's existing `EffyCard` / storefront bordered panel, as the current delete screen does. |
| **VI. Layers** | ✅ | handler → service → repository; app: ViewModel state → use cases → repository; the website: DAL + Server Actions. Wired by hand. |
| **VII. Telemetry** | ✅ | Events (consented): `account_deletion_started`, `account_deletion_code_sent`, `account_deleted`, `account_restore_shown`, `account_restored`. Metrics and two alarms in [erasure-job.md](./contracts/erasure-job.md). |
| **Real-world identifiers** | ✅ | PostHog project id, host and key are operator-supplied; empty means "skip". Emails use the existing sender; the page shows `hello@`. |
| **Mode of work** | ✅ | Claude writes; the operator applies, migrates, seeds, deploys and walks. |

## Project Structure

### Documentation

```text
specs/122-account-deletion-store-ready/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/{closure-api,erasure-job}.md
├── design/account-deletion.html
├── checklists/requirements.md
└── tasks.md              # /speckit-tasks
```

### Source Code

```text
db/migrations/20261130090000_account_deletion_store_ready.sql

packages/shared-types/src/
├── account-deletion.ts + .fixtures.json + .test.ts   # NEW - lists, timeline, countdown, help answer
└── customer.ts                                       # closure DTOs, refusal words; contract regenerated
packages/email-kit/src/{catalog.ts, templates/{account-closed,account-restored,account-erased,auth-account-deletion-code}.mjml}
packages/legal-content/src/documents/privacy-policy/v3.md   # + the check; LegalContent.kt regenerated

apis/edge-api/
├── customer/src/closure/{service,repo}.ts            # preview, payment check, best-effort sign-out, emails, barred restore
├── customer/src/erasure/{job,repository,ledger,analytics,photos,completion-email}.ts
├── customer/src/functions/customer-closure-*.ts      # typed refusals
├── customer/serverless.yml                           # IAM, env
├── auth/src/functions/custom-message.ts              # purpose → template
├── admin/src/deliverability/service.ts               # ignore account-erased
├── driver/src/work/delivery.ts                       # mediaRemoved
├── shared/src/lib/media.ts                           # deleteMediaVersions replaces deleteMediaObject
└── ops/src/reapply-erasures.ts                       # + --labels one-off

apps/customer-mobile/shared/src/commonMain/.../
├── core/session/{SessionManager,SessionState}.kt     # R2
├── core/http/EffyHttpClient.kt                       # onForbidden
├── features/account/presentation/deletion/           # Review, KeptSheet, Code, Blocked, DeletionTimeline, ViewModel
├── features/account/presentation/closing/            # Closed, WelcomeBack, Restored, Deleted, Barred
├── features/account/{data,domain}                    # DTO mapping, DeletionWords (twin)
└── app/App.kt                                        # root states

apps/customer-web/
├── app/(account)/account/privacy/{page, delete/page}.tsx
├── app/(gate)/{account/restore, account/restricted, account/restricted/delete, account-closed}/page.tsx
├── app/(auth)/_lib/session-actions.ts                # goTo after sign-in
├── app/delete-account/page.tsx                       # board 11
├── components/account-deletion/                      # Timeline, ErasedList, KeptList, DeleteFlow, CodeDialog, ClearDevice
├── lib/{dal,account-state}.ts
└── e2e/account-deletion.spec.ts

apps/back-office/src/features/customers/CustomerDetailScreen.tsx   # FR-018 words
apps/driver-mobile/.../features/history/              # "Photo removed" (the only screen that shows a proof)
infra/envs/dev/{housekeeping,media,variables}.tf + erasure-ledger.tf
Makefile                                              # reapply-erasures
docs/runbooks/restore-a-backup.md                     # NEW
docs/store-submission/{review-notes,data-safety-mapping,app-privacy-mapping,submission-checklist,publishing-runbook}.md
```

**Structure Decision**: extend what exists. The app's root-level states live in `closing/`, separate from the flow in `deletion/`, because they
outlive the account tab. The website's refused-account pages get their own route group so the account sidebar never shows there.

## Design notes

1. **`DeletionTimeline` is one component per client** with a stage (0 before, 1 closed). Emails draw it with an MJML include. A screen
   reader gets an ordered list whose items read "Done", "Now" or "Later" first.
2. **App flow host**: `DeletionFlow(container, onExit, onClosed)` takes callbacks, never the navigator, so the barred root can host it. No `::localFun`
   references that capture state (2026-11-28 defect). The blocked screen hides View order for a barred customer.
3. **Code step**: the app reuses the resend rules of sign-in (`resendVerdict`), the website `useCodeResend`. No auto-submit. Wrong code clears the
   field and keeps the screen.
4. **Leaving `Authenticated`** for `Closing` or `Barred` runs `onSignedOut`'s device clean-up without signing out of Cognito; `Closed` signs out
   fully. Restore fires `onAuthenticated` (cart, saved, push registration).
5. **Website restore** is a Server Action: restore, then `redirect("/account?restored=1")` to a page-level confirmation (board 6's words). No token
   changes hands, so the session continues.
6. **`goTo` after sign-in** comes from `startSessionAction`, so all three sign-in routes get it; a failed check never blocks a sign-in.
7. **Erasure order** is in the contract. The ledger write is first because the sign-in delete is the first step that can't be undone.
8. **Deploy `admin` before `customer`**, or the first erasure email writes its address back.
9. **Privacy policy v3** is a new document version; 045's gate and placeholders are unchanged and still the operator's.

## Deploy order (operator)

`make apply` → seed the PostHog key → `make db-up` → auth → admin → orders → driver → customer, then push the web apps at once → customer app (and driver app). Then the
[quickstart](./quickstart.md) walk.

## Complexity Tracking

None.
