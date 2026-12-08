# Implementation Plan: In-App Documents

**Branch**: `128-in-app-documents` (work stays on `dev`; the user commits) | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/128-in-app-documents/spec.md`

## Summary

Both mobile apps show every document of their audience inside the app, drawn natively, offline, in the newest
published wording, with no app release for a wording change. The Markdown in `packages/legal-content` stays the only
source.

**How it works (121's pattern, applied to documents):**
- **Publishing:** `make legal-docs ENV=<env>` builds one JSON set per audience and refuses anything not ready
  (uncommitted, unpushed, outside the Markdown subset, a dropped document, a lower version, and in production an
  unfilled gap). It uploads the sets to the media CDN at `legal-documents/<audience>.json` and invalidates them.
- **In dev:** a GitHub workflow runs the same publish on every push that touches the documents, through a dev-only
  OIDC role.
- **In the apps:** each app carries the same set as a built-in resource. A shared mobile-kit module holds the last
  received set, chooses per document between built-in and held, checks for a newer set with an ETag, and draws
  documents with one renderer that each app styles with its own kit.
- **The driver app's links:** its links and Account rows open the in-app documents instead of the browser.

## Technical Context

**Language/Version**: TypeScript 5.9 / Node 22 (`@effy/legal-content` scripts, `@effy/edge-ops`); Kotlin 2.4.0 +
Compose Multiplatform 1.11.1 (both apps, `packages/mobile-kit`); Terraform (dev env); GitHub Actions.

**Primary Dependencies**: existing only.
- **Apps:** Ktor client (already in both apps), kotlinx.serialization, Compose resources.
- **The publish:** the AWS and git command lines, like `publish-app-updates.ts`.
- **CI:** `aws-actions/configure-aws-credentials` (a GitHub action, not a package).

**Storage**: none on the server. One CDN object per audience. One key-value entry per app on the phone (R5).

**Testing**:
- vitest: `@effy/legal-content` (the parser fixtures, the built-in drift check) and `@effy/edge-ops` (the publish
  refusals, ports faked).
- Kotlin common tests in `packages/mobile-kit/commonTest`, run in both apps: the parser fixtures, `chooseDocuments`,
  the repository against a fake HTTP engine, and `legalLinkTarget`.
- App tests: the customer `LegalCatalogueTest` rewritten over the JSON, and a driver document screen test.
- The guards: `driver-guard.sh` and `mobile-guard.sh`.

**Target Platform**: Android (minSdk 24) and iOS for both apps; the media CDN (CloudFront + S3, `ap-southeast-2`
origin).

**Project Type**: mobile (two KMP apps + a shared kit), plus a build/publish tool and infra.

**Performance Goals**: a document opens in under 1 s offline (SC-003): it's read from memory, held state loaded at
start. A wording change reaches phones within 10 minutes (SC-002): a 60 s cache plus an invalidation.

**Constraints**:
- No new backend route, service or gateway.
- Nothing personal in the request.
- A set is at most 256 KB.
- No new mobile library.
- The driver app's drawing rules (`driver-guard.sh`) hold inside the shared renderer.

**Scale/Scope**: 13 documents (10 customer, 3 driver); the sets are about 45 KB and 22 KB.

## Constitution Check

*GATE: checked before Phase 0 and again after Phase 1. Constitution v4.3.0.*

| Principle | Verdict |
|---|---|
| **I. Spec-driven** | Pass. spec → plan → tasks. The spec has no technology. |
| **II. Monorepo, shared contracts** | Pass. One source (the Markdown). One set builder (`buildPublishedSet`) for the built-in and published copies. One mobile renderer and data layer in `packages/mobile-kit`, not per app. The TS and Kotlin parsers are pinned to one fixture file (R7). |
| **III. Single serverless backend** | Pass. **No service, route or gateway is added or extended.** Documents are a static object on the existing media CDN, the arrangement 121 already uses for update settings: nothing runs while idle, and no compute is added. The only new AWS pieces are a CDN cache behaviour, a bucket policy statement, an SSM parameter, and a CI role with narrow rights. |
| **IV. Auth isolation** | Pass. Documents are public and read before sign-in. No pool, token or credential is involved, and nothing identifies the reader. The CI role is trusted only for the `dev` branch of the repository named by the operator's existing `amplify_repository_url`. |
| **V. Native feel, consistent design** | Pass. Native Compose, never a WebView. The customer app draws with its kit (`EffyPage`, `EffyHairline`) and the driver app with its kit (driver page, `DriverLines` hairline). No boxed layout and no card (Principle V's "no card layouts"). |
| **VI. Layered architecture, explicit wiring** | Pass. Data: `LegalDocumentsRepository` (HTTP + store) behind an interface. Domain: `chooseDocuments` (pure). Presentation: screens reading a `StateFlow`. Wired by hand in each app's container: customer `AppContainer`, driver `AppContainer`. No DI framework. |
| **VII. Observability** | Pass. **Events:** one, `legal_documents_rejected` (`reason` only). It's also logged as a Crashlytics non-fatal, so it's recorded where analytics is off (FR-016). Opening a document is reading, not a product action, so it is not an event. **Metrics and alarms:** none added. The publish logs its revision and commit, and the dev workflow fails loudly in Actions. |
| **Real-World Identifiers** | Pass. The CDN host comes from Terraform outputs into `secrets.properties` (`LEGAL_DOCUMENTS_URL`, required: the build fails without it). The GitHub repository for the OIDC trust is parsed from the operator-set `amplify_repository_url`, with a validation that refuses anything but a `https://github.com/<owner>/<repo>` URL. The trusted branch is `var.amplify_deploy_branch`. The workflow's region is a repository variable (`AWS_REGION_DEV`), never a literal, and it's added to CLAUDE.md's list of values that pin the region. No mailbox, phone or address is added. |
| **Quality gates** | Pass. `legal:check` covers the new generated files. Publish refusals are unit-tested. Guards run unchanged. |

**Re-check after Phase 1:** still passes. The contracts add no route. The data model adds no table. The only
infrastructure is listed under III.

## Project Structure

### Documentation (this feature)

```text
specs/128-in-app-documents/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R12
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── published-set.md
│   ├── publish-command.md
│   └── in-app-links.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/legal-content/
├── scripts/build.mjs            # + buildPublishedSet(audience, built); + emit built-in JSON for both apps; - emitKotlin (documents)
├── scripts/check.mjs            # drift check on the two JSON files; placeholder scan over them
├── scripts/gen.mjs              # writes the two JSON files
├── src/markdown.fixtures.json   # NEW: parser input → blocks, read by TS + Kotlin tests
├── src/markdown.test.ts         # NEW (or in documents.test.ts): fixtures + every current body parses
└── package.json                 # exports "./published" → scripts/build.mjs

apis/edge-api/ops/src/
├── legal-documents.ts           # NEW: checks + publish over ports (like app-updates.ts)
├── legal-documents.test.ts      # NEW: refusals 1–9, revision, invalidation
└── publish-legal-documents.ts   # NEW: CLI (git + aws CLIs)

packages/mobile-kit/common/legal/          # NEW
├── LegalMarkdown.kt             # parser + model (moved from the customer app)
├── LegalDocumentSet.kt          # wire model, decode, chooseDocuments, versionNumber
├── LegalDocumentsRepository.kt  # held set, ETag refresh, throttle, onRejected, StateFlow
├── LegalDocumentsStore.kt       # key-value port (like AppUpdateStore)
├── LegalLinks.kt                # legalLinkTarget
└── LegalDocumentBody.kt         # LegalDocumentBody + LegalLinksText, styled by LegalDocumentLook
packages/mobile-kit/commonTest/legal/      # NEW: parser fixtures, choice, repository, links

apps/customer-mobile/shared/src/commonMain/
├── composeResources/files/legal-documents.json   # NEW (generated)
├── kotlin/…/features/legal/generated/LegalContent.kt   # DELETED
├── kotlin/…/features/legal/presentation/LegalMarkdown.kt  # DELETED (moved to mobile-kit)
├── kotlin/…/features/legal/presentation/LegalScreens.kt   # reads the repository
├── kotlin/…/features/legal/presentation/LegalLook.kt   # NEW: customerLegalLook()
├── kotlin/…/core/storage/LegalDocumentsStoreAdapter.kt # NEW
├── kotlin/…/app/AppContainer.kt                   # wires repository + store adapter; load() at creation
├── kotlin/…/app/App.kt                            # refresh on start and on foreground (ON_START)
├── kotlin/…/core/observability/AnalyticsEvent.kt  # + LegalDocumentsRejected
└── callers of LegalLinksText (Auth, Checkout, ProductDetail) - import moves only
apps/customer-mobile/build.gradle.kts             # LEGAL_DOCUMENTS_URL required

apps/driver-mobile/shared/src/commonMain/
├── composeResources/files/legal-documents.json   # NEW (generated)
├── kotlin/…/features/documents/DriverDocumentScreen.kt  # NEW
├── kotlin/…/features/auth/presentation/SignInScreen.kt  # links open the in-app page over sign-in
├── kotlin/…/features/account/AccountScreen.kt           # rows open in-app; "Opens in your browser" removed
├── kotlin/…/features/account/HelpScreen.kt              # its "Driver handbook" row opens in-app
├── kotlin/…/app/DriverShell.kt, core/nav               # a DriverDocument(slug) destination
├── kotlin/…/core/config/AppConfig.kt                   # - privacyNoticeUrl / termsUrl / handbookUrl; + legalDocumentsUrl
├── kotlin/…/core/offline/SettingsLegalDocumentsStore.kt # NEW (in DriverStoresGuardTest's phone list)
├── kotlin/…/app/AppContainer.kt                       # wiring; store is device-wide (not in clearDriver)
├── kotlin/…/app/App.kt                                # refresh on start and on foreground (ON_START)
└── kotlin/…/core/observability/AnalyticsEvent.kt       # + LegalDocumentsRejected
apps/driver-mobile/build.gradle.kts               # LEGAL_DOCUMENTS_URL required
apps/*/secrets.properties.example                 # + LEGAL_DOCUMENTS_URL

infra/envs/dev/media.tf          # /legal-documents/* behaviour, bucket statement, app_updates/distribution_id → media/distribution_id (renamed), /effy/dev/web/deploy_branch, outputs
apis/edge-api/ops/src/app-updates.ts   # reads the renamed distribution parameter
scripts/driver-guard.sh, scripts/mobile-guard.sh   # also scan packages/mobile-kit/common/legal
infra/envs/dev/github-oidc.tf    # NEW: OIDC provider + legal-publisher role (dev branch only)
.github/workflows/legal-documents.yml   # NEW
Makefile                         # legal-docs, legal-docs-check
docs/store-submission/*.md, FEATURE-HISTORY.md, CLAUDE.md   # records
```

**Structure Decision**: no new package or app. The shared mobile code goes into the existing `packages/mobile-kit`
(included as source by both apps, as with 121 and 125). The publish goes into the existing `@effy/edge-ops` tool,
beside 121's.

## Phases (for /speckit-tasks)

1. **Shared contract:**
   - `buildPublishedSet`;
   - the built-in JSON files, with `legal:gen` and `legal:check` covering them;
   - the parser fixtures, used by the TS test.

   `LegalContent.kt` is still generated here; US4 removes it.
2. **mobile-kit legal module:**
   - the parser moved over;
   - the set, the choice, the repository, the store port, the links and the body;
   - the common tests.
3. **Customer app:** switch to mobile-kit and the repository, wire the refresh at launch, add the analytics event,
   delete `LegalContent.kt`, make `LEGAL_DOCUMENTS_URL` required. US4.
4. **Driver app:**
   - the document screen;
   - the sign-in page;
   - the Account rows;
   - the wiring, the analytics event and `LEGAL_DOCUMENTS_URL`.

   US1.
5. **The publish:** `legal-documents.ts` with its tests, the CLI, and the Makefile targets. US3.
6. **Infra and CI:** the media CDN behaviour, the SSM parameter and outputs, OIDC and the role, and the workflow.
   US2.
7. **Records:** FEATURE-HISTORY, CLAUDE.md, the store docs, and the memory entry.

Phases 1–2 block the rest. Phases 3, 4 and 5–6 can proceed in parallel after them.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| A GitHub OIDC provider and a CI role (first AWS access from GitHub Actions) | FR-004: dev publishes by itself after a push | An access key in a secret is long-lived. Publishing from the website's Amplify build rides a website deploy and its role has a known assume-role hazard (042). A manual dev publish was rejected by the user's "easy to change". |
