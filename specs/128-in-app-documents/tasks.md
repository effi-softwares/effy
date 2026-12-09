# Tasks: In-App Documents

**Input**: Design documents from `specs/128-in-app-documents/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ (published-set, publish-command,
in-app-links), quickstart.md

**Tests**: included. The spec's SC-006 is proven by tests, and the repo's twin rule needs the Kotlin parser pinned to
the TypeScript one (R7).

**Organization**: by user story. US1, US2 and US3 are P1; US4 is P2.

**Mode of work**: Claude writes every file. The user runs `make apply`, the publish, the repository variables and
every commit (CLAUDE.md "Mode of work"; memory: never auto-commit). Both apps compile at every checkpoint, because the
user builds from the working tree.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US4 from spec.md

Paths used below:
- `C` = `apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile`
- `D` = `apps/driver-mobile/shared/src/commonMain/kotlin/com/effyshopping/driver/mobile`
- `K` = `packages/mobile-kit/common/legal`
- `KT` = `packages/mobile-kit/commonTest/legal`

---

## Phase 1: Setup

**Purpose**: the configuration both apps need, which fails loudly when it's missing.

- [X] T001 [P] Add `LEGAL_DOCUMENTS_URL` to the required keys in `apps/customer-mobile/build.gradle.kts` and
  `apps/driver-mobile/build.gradle.kts`, beside `APP_UPDATES_URL`.
  - Validate it: an `https://` URL ending in `/legal-documents/customer.json` or `/legal-documents/driver.json`
    respectively. Otherwise throw a `GradleException`.
  - Add it to both `secrets.properties.example` files with a comment naming the Terraform output.
- [X] T002 [P] Add `LEGAL_DOCUMENTS_URL` to each user's local, git-ignored `secrets.properties`.
  - Use the media host from that same file's existing `APP_UPDATES_URL`, the operator's own value, never a guess.
  - First back up both files to the scratchpad.
  - If either file has no `APP_UPDATES_URL`, stop and ask instead.

---

## Phase 2: Foundational (blocks every story)

**Purpose**: one set builder, the built-in copies, the shared parser and the mobile-kit legal module.
`LegalContent.kt` is still generated in this phase; US4 removes it (T037).

**The shared contract (`packages/legal-content`)**

- [X] T003 Add `buildPublishedSet(audience, built, { revision, commit })` to `packages/legal-content/scripts/build.mjs`.
  - It returns the [published-set.md](./contracts/published-set.md) shape: `format: 1`, current versions only, sorted
    by `order`.
  - Add `emitBuiltInSet(audience, built)` (`revision: 0`, `commit: null`, pretty JSON plus a trailing newline).
  - Add the two built-in paths, `CUSTOMER_SET_PATH` and `DRIVER_SET_PATH`:
    `apps/<app>-mobile/shared/src/commonMain/composeResources/files/legal-documents.json`.
  - Keep `emitKotlin` and `KT_PATH` for now.
- [X] T004 Create `packages/legal-content/src/markdown.fixtures.json`.
  - About 15 cases (`name`, `input`, `blocks`) covering: each heading level, paragraphs joined across lines, `-`/`*`
    and `1.` lists, a table with a separator row, bold, italic, a `/legal/` link, an `https://` link, `mailto:`, and
    text with no inline marks.
  - Each `blocks` value is exactly what `parseMarkdown` returns.
  - Add `emitMarkdownFixtureKotlin()` to `build.mjs`. It writes `packages/mobile-kit/commonTest/legal/LegalMarkdownFixture.kt`
    (an `internal const val LEGAL_MARKDOWN_FIXTURE = """…"""`, header "GENERATED - DO NOT EDIT"), following 121's
    `AppUpdateFixture.kt` pattern.
- [X] T005 Update `packages/legal-content/scripts/gen.mjs` and `scripts/check.mjs`.
  - `gen.mjs` also writes both built-in sets and the Kotlin fixture.
  - `check.mjs` fails on drift in any of them ("run `legal:gen` and commit").
  - The placeholder scan also reads both JSON sets.
  - Add the export `"./published": "./scripts/build.mjs"` to `packages/legal-content/package.json`.
- [X] T006 Extend `packages/legal-content/src/documents.test.ts`:
  - every fixture's `input` parses to its `blocks`;
  - every current body of every document parses without `MarkdownSubsetError`;
  - each built-in set holds only its audience's documents, has `revision: 0` and matches `buildPublishedSet`.
- [X] T007 Run `pnpm --filter @effy/legal-content legal:gen`, then `pnpm --filter @effy/legal-content test`, which
  must pass. This writes the two `legal-documents.json` files and `LegalMarkdownFixture.kt`.

**The mobile-kit legal module (`packages/mobile-kit/common/legal`, package `com.effyshopping.mobile.kit.legal`)**

- [X] T008 [P] Create `K/LegalMarkdown.kt`.
  - Copy the model and parser from `C/features/legal/presentation/LegalMarkdown.kt`: `Run`, `LegalBlock`,
    `parseLegalMarkdown`, `parseInline`. Make them public.
  - The customer copy stays until T037 deletes it.
  - Say in the KDoc that it mirrors `packages/legal-content/src/markdown.ts`, pinned by `markdown.fixtures.json`.
- [X] T009 [P] Create `K/LegalDocumentSet.kt`.
  - `@Serializable` `LegalDocumentSet(format: Int, audience, revision: Long, commit: String? = null, documents)` and
    `LegalDoc(slug, title, category, order, version, effectiveDate, body)`.
  - `decodeLegalDocumentSet(text, audience): Decoded`, a sealed result: `Ok(set)` or `Rejected(reason)` with reasons
    `unreadable` | `unknown_format` | `wrong_audience`. It uses `Json { ignoreUnknownKeys = true }`.
  - `versionNumber("v12") = 12` (an unreadable version is 0).
  - `chooseDocuments(builtIn, held)` exactly as in [data-model.md](./data-model.md).
  - `legalDate("2026-12-08") = "8 Dec 2026"`, moved from the customer `LegalScreens.kt`. Anything malformed is shown
    as given.
- [X] T010 [P] Create `K/LegalDocumentsStore.kt`.
  - The interface `getString` / `putString`, the key `legal_documents.held`, and `@Serializable HeldDocuments(body,
    etag?, revision: Long)`.
  - `InMemoryLegalDocumentsStore` for tests.
- [X] T011 Create `K/LegalDocumentsRepository.kt`.
  - **Constructor:** `client: HttpClient`, `url: String`, `audience`, `builtIn: suspend () -> String`, `store`,
    `now: () -> Long`, `onRejected: (String) -> Unit`, `minIntervalMs = 300_000`, `timeoutMs = 10_000`.
  - **The client:** always the app's plain `HttpClient(httpEngine()) { expectSuccess = false }`, the same as 121,
    never the signed-in client. Say so in the KDoc.
  - **`documents: StateFlow<LegalDocsState>`:** `sealed interface LegalDocsState { Loading; Ready(documents) }`,
    starting as `Loading`.
  - **`load()`:** reads the built-in resource once plus the held set, then sets `Ready(chooseDocuments(…))`.
    Idempotent.
  - **`refresh(force = false)`:**
    - It does nothing when a **completed** check (200 or 304) happened less than `minIntervalMs` ago and it isn't
      forced. A failed, timed-out or offline attempt doesn't count.
    - It sends `If-None-Match`.
    - 200 → decode. Rejected → `onRejected(reason)`. A lower revision → `onRejected("too_old")`. An equal revision
      does nothing. A higher one → save, then set `Ready`.
    - 304 → nothing.
  - It never throws, except to rethrow `CancellationException`.
  - Copy 121's `AppUpdateRepository` structure.
- [X] T012 [P] Create `K/LegalLinks.kt`: a sealed `LegalLinkTarget` (`Document(slug)`, `DocumentList`, `Browser(url)`,
  `Mail(uri)`, `None`) and `legalLinkTarget(href, slugsInSet, webSiteHost, hasDocumentList)`, exactly per
  [in-app-links.md](./contracts/in-app-links.md). It includes the `/legal/privacy` → `privacy-policy` and
  `/legal/terms` → `terms-of-service` aliases.
- [X] T013 Create `K/LegalDocumentBody.kt`.
  - `LegalDocumentLook(blockGap, headingTop, headingBottom, tableCellGap, hairline: @Composable () -> Unit)`.
  - `LegalDocumentBody(body, look, slugsInSet, webSiteHost, hasDocumentList, onLink: (LegalLinkTarget) -> Unit)` and
    `LegalLinksText(markdown, …same…, style, color)`, copied from the customer renderer. The customer copy stays until
    T037.
  - Type and colour come from `MaterialTheme`. Links are resolved through `legalLinkTarget`, and `Browser` / `Mail`
    are opened by the caller's `onLink`.
  - No `HorizontalDivider` and no colour literal: the hairline comes only from `look`.
- [X] T014 [P] Create `KT/LegalMarkdownTest.kt`: every case in `LEGAL_MARKDOWN_FIXTURE` parses to its blocks, compared
  as JSON-shaped values.
- [X] T015 [P] Create `KT/LegalDocumentSetTest.kt`, covering:
  - decoding: ok, unreadable, an unknown format, the wrong audience, unknown extra fields ignored, and a revision
    above `Int.MAX_VALUE` read as a Long;
  - `versionNumber`;
  - `legalDate`;
  - `chooseDocuments`: no held set; held newer; built-in with a higher version; equal versions with a later built-in
    date; equal version and date (held wins); a slug only in the built-in set; order kept.
- [X] T016 [P] Create `KT/LegalDocumentsRepositoryTest.kt`, with Ktor `MockEngine` (add `ktor-client-mock` to both
  apps' test dependencies if missing), covering:
  - the state is `Loading` until `load()`, then `Ready` from the built-in set alone;
  - 200 with a higher revision → saved and `Ready` replaced;
  - an equal revision → no change;
  - a lower one → `too_old`;
  - garbage → `unreadable`, and the held set is kept;
  - 304 → nothing;
  - a completed check starts the 5-minute limit, a failed one doesn't (the next call goes out), and `force` bypasses
    it;
  - the ETag is sent;
  - **no `Authorization` header is ever sent**;
  - an exception → nothing.
- [X] T017 [P] Create `KT/LegalLinksTest.kt`: one case per row of [in-app-links.md](./contracts/in-app-links.md).

**Checkpoint:** `pnpm --filter @effy/legal-content test` passes. Both apps still compile unchanged (the customer app
still on `LegalContent.kt`). The mobile-kit tests run through either app's `:shared:testAndroidHostTest`.

---

## Phase 3: User Story 1 - Drivers read their documents inside the app, even with no signal (P1) 🎯 MVP

**Goal**: every driver document opens inside the driver app from sign-in, Account, Help and other documents, online
or offline.

**Independent Test**: on a phone that opened the app once, in flight mode, open the three documents from Account
and Help and two from sign-in. Follow the handbook's link to the terms (quickstart walk 2–5).

- [X] T018 [US1] Create `D/core/offline/SettingsLegalDocumentsStore.kt` (over the driver `Settings()`, like
  `AppUpdateStoreAdapter.kt`'s `SettingsAppUpdateStore`). Wire it in `D/app/AppContainer.kt`:
  - `legalDocuments = LegalDocumentsRepository(client = HttpClient(httpEngine()) { expectSuccess = false }, url =
    AppConfig.legalDocumentsUrl, audience = "driver", builtIn = { Res.readBytes("files/legal-documents.json")
    .decodeToString() }, store = SettingsLegalDocumentsStore(Settings()), onRejected = ::legalDocumentsRejected)`;
  - `legalDocumentsRejected(reason)` captures `AnalyticsEvent.LegalDocumentsRejected(reason)` **and** calls
    `crashReporter.logNonFatal(LegalDocumentsRejectedException(reason), mapOf("reason" to reason))`;
  - start `load()` then `refresh()` in the container's scope when it's created.

  The store is not in `clearDriver`, since it's device-wide. Add `"SettingsLegalDocumentsStore"` to `phones` in
  `apps/driver-mobile/shared/src/androidHostTest/kotlin/com/effyshopping/driver/mobile/guards/DriverStoresGuardTest.kt`.
- [X] T019 [P] [US1] In `D/core/observability/`:
  - add `LegalDocumentsRejected(reason)` (event `legal_documents_rejected`, property `reason` only) to
    `AnalyticsEvent.kt`, in its existing style;
  - add `class LegalDocumentsRejectedException(reason: String) : Exception("legal documents rejected: $reason")`
    beside `CrashReporter.kt`.
- [X] T020 [P] [US1] In `D/core/config/AppConfig.kt`: remove `privacyNoticeUrl`, `termsUrl` and `handbookUrl`; add
  `legalDocumentsUrl` (from `BuildKonfig.LEGAL_DOCUMENTS_URL`) and `webSiteHost` (the trimmed `WEB_SITE_HOST`).
- [X] T021 [US1] Create `D/features/documents/DriverDocumentScreen.kt`.
  - **The look:** a `driverLegalLook()` in the same file, using driver spacing and the `DriverLines` hairline.
  - **The page:** the driver page kit, with the title in the app bar, then "Version vN · Effective 8 Dec 2026" in the
    meta style (`legalDate`), then `LegalDocumentBody`.
  - **States:**
    - while `Loading`: the page's own skeleton (`DriverSkeletonText` lines under the known app bar);
    - it captures its `LegalDoc` from the **first `Ready`** value (`remember(slug)` holding it once set), so a later
      refresh never changes an open page (FR-012);
    - "This document is not available." (driver note style) only when `Ready` lacks the slug.
  - **Opening it** calls `refresh()`.
  - **Links:** `Document` → `onOpenDocument(slug)`. `Browser` / `Mail` → `LocalUriHandler`. `DocumentList` is
    impossible in the driver app (`hasDocumentList = false`).
- [X] T022 [US1] Add `@Serializable data class DriverDocumentRoute(val slug: String) : AppNavKey` to
  `D/core/nav/DriverRoutes.kt`: register it in the serializers module, render it in `D/app/DriverShell.kt`
  (`DriverDocumentScreen`, with `onOpenDocument` pushing another `DriverDocumentRoute`), and add it to the
  screen-kind telemetry map if the shell has one.
- [X] T023 [US1] Make every document row open in the app.
  - **`D/features/account/AccountScreen.kt`:**
    - replace `handbookUrl` / `privacyNoticeUrl` / `termsUrl` with `onOpenDocument: (String) -> Unit`;
    - Help: "Driver handbook" (no meta) → `driver-handbook`;
    - Privacy and terms: "Driver privacy notice" (meta "What Effy holds about you, and why") → `driver-privacy`;
    - Privacy and terms: "Driver app terms of use" → `driver-terms`;
    - remove every "Opens in your browser".
  - **`D/features/account/HelpScreen.kt`:**
    - replace `handbookUrl: String?` with `onOpenDocument: (String) -> Unit`;
    - the "Driver handbook" row always opens `driver-handbook`, with no "Opens in your browser" and no "Not set up yet".
  - **`D/app/DriverShell.kt`:** pass `onOpenDocument = { tabs.push(DriverDocumentRoute(it)) }` to both, including
    the `HelpRoute` call (line 555, which passes `AppConfig.handbookUrl` today).
- [X] T024 [US1] In `D/features/auth/presentation/SignInScreen.kt`:
  - **The sign-in links:** `LegalLinks()` opens a document page over the sign-in flow instead of `LocalUriHandler`.
  - **The page:** state is `var openDocs by rememberSaveable { mutableStateOf(listOf<String>()) }`. The page shows
    `DriverDocumentScreen(openDocs.last())`, with Back (system and app bar) popping one. Links push.
  - **Imports:** remove the unused `AppConfig` / `LocalUriHandler`.
- [X] T025 [US1] Run `cd apps/driver-mobile && ./gradlew :shared:compileAndroidMain :shared:testAndroidHostTest`
  (mobile-kit's legal tests run here) and `bash scripts/driver-guard.sh`. Add a host test,
  `apps/driver-mobile/shared/src/androidHostTest/kotlin/com/effyshopping/driver/mobile/features/documents/DriverDocumentsTest.kt`,
  asserting:
  - the built-in resource decodes as `driver`;
  - it holds exactly `driver-privacy`, `driver-terms` and `driver-handbook`;
  - no customer slug is listed.

  Grep `D` for `handbookUrl|privacyNoticeUrl|termsUrl|Opens in your browser`; there must be no hits.

**Checkpoint**: US1 is complete with the built-in copy alone. It works before any publish exists.

---

## Phase 4: User Story 2 - A wording change reaches both apps without a release (P1)

**Goal**: a pushed change is published to the CDN (automatically in dev), and phones pick it up within 10 minutes of
being opened or brought back.

**Independent Test**: change a sentence in `driver-handbook/v1.md` and push to `dev`. The workflow publishes a higher
revision. Bring the app back, open the handbook, and the sentence is there (quickstart walk 6–8).

- [X] T026 [US2] Edit `infra/envs/dev/media.tf`:
  - Add an `ordered_cache_behavior` for `/legal-documents/*`, reusing `aws_cloudfront_cache_policy.app_updates` and
    `aws_cloudfront_response_headers_policy.app_updates`, with `compress = true`. Write a comment naming 128.
  - Add a bucket policy statement, `CdnReadsLegalDocuments` (`s3:GetObject` on `legal-documents/*`, this
    distribution only).
  - **Rename** `aws_ssm_parameter.app_updates_distribution_id` to `media_distribution_id`, with the name
    `/effy/${var.env}/media/distribution_id`, and a `moved` block for the resource address. The SSM name change
    replaces the parameter, which is expected.
  - Update `apis/edge-api/ops/src/app-updates.ts` (and its test) to read `/effy/${env}/media/distribution_id`.
  - Add `aws_ssm_parameter.web_deploy_branch`: `/effy/${var.env}/web/deploy_branch` = `var.amplify_deploy_branch`.
  - Add the outputs `legal_documents_url_customer`, `legal_documents_url_driver` and `aws_region` (=
    `var.aws_region`).
- [X] T027 [US2] Create `infra/envs/dev/github-oidc.tf`.
  - **Provider:** `aws_iam_openid_connect_provider` for `token.actions.githubusercontent.com` (audience
    `sts.amazonaws.com`).
  - **Repository:** a `local.github_repository` parsed from `var.amplify_repository_url`. Add a `validation` on that
    variable in `variables.tf`, accepting only `^https://github\.com/[^/]+/[^/]+$`.
  - **The role:** `${name_prefix}-legal-publisher`, trusting only
    `repo:<owner>/<repo>:ref:refs/heads/${var.amplify_deploy_branch}`. No literal branch.
  - **Its rights (an inline policy):**
    - `s3:GetObject` and `s3:PutObject` on `<media bucket>/legal-documents/*`;
    - `cloudfront:CreateInvalidation` on the media distribution;
    - `ssm:GetParameter` on `/effy/${var.env}/media/bucket`, `/effy/${var.env}/media/distribution_id`,
      `/effy/${var.env}/media/public_base_url` (for the `curl` line) and
      `/effy/${var.env}/web/deploy_branch`.
  - **Output:** `legal_publish_role_dev`.
  - **Comment:** this is the account's GitHub provider; another environment in the same account must reference it,
    not create a second.
- [X] T028 [P] [US2] Create `.github/workflows/legal-documents.yml`.
  - **Triggers:** `push` to `dev` with `paths: [packages/legal-content/**]`, and `workflow_dispatch`.
  - **Permissions:** `id-token: write` and `contents: read`.
  - **Concurrency:** group `legal-documents-dev`, no cancel.
  - **Steps:**
    - checkout;
    - `pnpm/action-setup@v4`, then `actions/setup-node@v4` (Node 22, `cache: pnpm`), then
      `pnpm install --frozen-lockfile`, like `web.yml`;
    - `aws-actions/configure-aws-credentials@v4` with `role-to-assume: ${{ vars.LEGAL_PUBLISH_ROLE_DEV }}` and
      `aws-region: ${{ vars.AWS_REGION_DEV }}`;
    - `pnpm --filter @effy/edge-ops exec tsx src/publish-legal-documents.ts publish --env dev --ci`.
  - **Missing variables:** a first step fails with an `::error::` when either variable is empty, naming its
    `terraform output`. Never skip quietly.
  - **Header comment:** what the workflow does, as in `amplify-deploy.yml`.
- [X] T029 [US2] Check when an app comes back: in `D/app/App.kt` and `C/app/App.kt`, call
  `container.legalDocuments.refresh()` from the existing `LifecycleEventEffect(Lifecycle.Event.ON_START)` (beside
  `updates.onForeground()`), within the 5-minute limit. Extend `KT/LegalDocumentsRepositoryTest.kt`:
  - a refresh that brings a higher revision replaces `Ready` for later readers;
  - a value captured before it is unchanged.

**Checkpoint**: needs US3's publish (T030–T033) to run end to end. The infra and workflow can be written first.

---

## Phase 5: User Story 3 - Publishing refuses wording that isn't ready (P1)

**Goal**: `make legal-docs` / `legal-docs-check` refuse every case in
[publish-command.md](./contracts/publish-command.md), listing every problem and uploading nothing.

**Independent Test**: the unit tests cover refusals 1–10. By hand: an uncommitted edit, a `[TEST_GAP]` against prod,
and a change on the wrong branch (quickstart walks 10–11c).

- [X] T030 [US3] Create `apis/edge-api/ops/src/legal-documents.ts`, in the `app-updates.ts` style with ports.
  - **The ports:**
    - `runLegalCheck(): Promise<string[]>` (integrity and drift only; no `--release`);
    - `builtDocuments(): Promise<Built[]>` (from `@effy/legal-content/published`);
    - `subsetError(body): string | null` (from `@effy/legal-content`'s `parseMarkdown`);
    - `uncommitted(path): Promise<string[]>`;
    - `differsFromBranch(branch, path): Promise<string[]>` (fetches, then diffs);
    - `headCommit()`, `ssmParameter`;
    - `getObject(bucket, key): Promise<{ body, etag } | null>`;
    - `putObject({ …, ifMatch?: string, ifNoneMatch?: "*" })`, which throws `PublishConflict` on a failed condition;
    - `invalidate`, `log`, `nowMs()`.
  - **`checkSets(ports, { env, git, published })`:** returns **every** problem for refusals 1–10, scanning each
    document's current body itself for the subset and (in prod) `[UPPER_SNAKE]` gaps.
  - **`publish(ports, env, { ci })`:** runs the checks (refusals 4–5 skipped when `ci`). It reads the branch from
    `/effy/<env>/web/deploy_branch`, then the published sets with their ETags. Per audience, `revision = max(published
    + 1, floor(nowMs / 1000))`. It puts each file conditionally and invalidates `/legal-documents/*` once. A conflict
    → "another publish ran - run again". It logs per audience: revision, commit, count, and the slugs whose version
    or wording changed, plus a `curl -sI` line.
  - **Constants:** `LEGAL_DOCUMENTS_PREFIX = "legal-documents"`, `MAX_SET_BYTES = 262_144`, and reuse
    `APP_UPDATES_CACHE_CONTROL`.
- [X] T031 [P] [US3] Create `apis/edge-api/ops/src/legal-documents.test.ts`, with the ports faked:
  - one test per refusal 1–10 (nothing put, nothing invalidated, the message names the document);
  - two problems at once are both listed;
  - production refuses a gap and an in-place rewording that dev allows;
  - the revision: published + 1 when that's higher than the clock, the clock when it's higher, a first publish;
  - a conditional-write conflict publishes nothing further and says to run again;
  - `ci` skips refusals 4–5 only;
  - the changed-slugs log line.
- [X] T032 [US3] Create `apis/edge-api/ops/src/publish-legal-documents.ts`, the CLI, copying
  `publish-app-updates.ts`'s use of the git and AWS command lines:
  - `check` | `publish --env <dev|prod> [--ci]`;
  - `runLegalCheck` runs `pnpm --filter @effy/legal-content exec node scripts/check.mjs` and collects its failure
    line;
  - `differsFromBranch` runs `git fetch origin <branch>`, then `git diff --name-only HEAD origin/<branch> -- <path>`;
  - `getObject` uses `aws s3api get-object` plus the returned `ETag` (NoSuchKey → null);
  - `putObject` uses `aws s3api put-object --if-match <etag>` / `--if-none-match '*'` (PreconditionFailed →
    `PublishConflict`).

  Add `@effy/legal-content: workspace:*` to `apis/edge-api/ops/package.json` if it's missing, then run
  `pnpm install --offline` or tell the user to.
- [X] T033 [US3] Add the Makefile targets next to 121's:
  - `legal-docs-check: ## Check what a document publish would refuse (no AWS, no git)`;
  - `legal-docs: preflight ## OPERATOR: publish the apps' documents for ENV to the media CDN (128)`.

  Add both to `.PHONY`. Run `make legal-docs-check` and `pnpm --filter @effy/edge-ops test`; both must pass.

**Checkpoint**: US2 and US3 run end to end once the user has applied T026–T027 and set the two repository variables.

---

## Phase 6: User Story 4 - Customers read the current policies (P2)

**Goal**: the customer app reads the chosen set instead of the generated Kotlin. Every existing entry point opens the
newest wording, documents added after the build are listed, and the generated Kotlin goes.

**Independent Test**: publish a change to a customer document, then open it from Legal & policies, sign-up,
checkout, a product page and Account › Privacy (quickstart walk 9).

- [X] T034 [US4] Create `C/core/storage/LegalDocumentsStoreAdapter.kt` (over `DevicePreferences`, like
  `AppUpdateStoreAdapter.kt`) and wire it in `C/app/AppContainer.kt`:
  - `legalDocuments = LegalDocumentsRepository(client = HttpClient(httpEngine()) { expectSuccess = false }, url =
    AppConfig.legalDocumentsUrl, audience = "customer", builtIn = { Res.readBytes("files/legal-documents.json")
    .decodeToString() }, …, onRejected = ::legalDocumentsRejected)`;
  - `legalDocumentsRejected(reason)` captures `AnalyticsEvent.LegalDocumentsRejected(reason)` and logs the Crashlytics
    non-fatal;
  - start `load()` then `refresh()` when the container is created;
  - add `legalDocumentsUrl` to the customer `AppConfig`.
- [X] T035 [P] [US4] In `C/core/observability/`:
  - add `class LegalDocumentsRejected(reason: String) : AnalyticsEvent("legal_documents_rejected", mapOf("reason" to
    reason))` to `AnalyticsEvent.kt`, in the class style of `AppUpdatePromptShown`;
  - add `LegalDocumentsRejectedException` beside the crash reporter.
- [X] T036 [US4] Rewrite `C/features/legal/presentation/LegalScreens.kt` over `container.legalDocuments.documents`:
  - **`LegalIndexScreen`:** lists the `legal` category, then `info`, then any other category under "About". It calls
    `refresh()` on open. While `Loading` it shows the page's skeleton (captions plus `EffySkeletonText` rows).
  - **`LegalDocumentScreen`:** while `Loading`, a skeleton. It captures its document from the first `Ready` value
    (FR-012) and calls `refresh()`.
  - **Both** use mobile-kit's `LegalDocumentBody`, with `customerLegalLook()` (`EffySpacing` values and
    `EffyHairline(inset = false)`) in a new `C/features/legal/presentation/LegalLook.kt`.
  - **Links:** `Document` → `CustomerNavKey.LegalDocument`; `DocumentList` → the index; `Browser` / `Mail` →
    `LocalUriHandler`.
  - **Dates:** `legalDate` now comes from mobile-kit; delete the local one.
- [X] T037 [US4] Remove the old customer copies.
  - **The renderer:** delete `C/features/legal/presentation/LegalMarkdown.kt`. Move its `LegalLinksText` callers to
    mobile-kit's, passing the slugs of the current `Ready` set (empty while loading: links then open the website) and
    `WEB_SITE_HOST`:
    - `C/features/auth/presentation/AuthScreens.kt` (`TermsNotice`);
    - `C/features/checkout/presentation/CheckoutScreen.kt`;
    - `C/features/catalog/presentation/ProductDetailScreen.kt`.
  - **The generated Kotlin:** remove `emitKotlin`, `KT_PATH` and the Kotlin drift check from
    `packages/legal-content/scripts/build.mjs` and `check.mjs`. Remove the "Kotlin has no driver slugs" test from
    `documents.test.ts`. Delete `C/features/legal/generated/LegalContent.kt`. Re-run `legal:gen`.
  - **Comments:** update the package description in `packages/legal-content/package.json`, and the
    `LEGAL_DOCUMENTS` comment in `C/core/nav/CustomerNavKey.kt`.
- [X] T038 [US4] Rewrite
  `apps/customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile/features/legal/LegalCatalogueTest.kt`
  over the decoded built-in resource. Keep its existing assertions (the slugs, versions, the terms and privacy
  documents, links resolving). Add: no driver slug, audience `customer`, revision 0. If `commonTest` can't read the
  resource, move the test to `androidHostTest`.
- [X] T039 [US4] Run `cd apps/customer-mobile && ./gradlew :shared:compileAndroidMain :shared:testAndroidHostTest`,
  `bash scripts/mobile-guard.sh` and `pnpm --filter @effy/legal-content test`. All must pass. Grep the repo for
  `LEGAL_DOCUMENTS\b|LegalContent.kt`; only history and specs may hit.

**Checkpoint**: all four stories are complete.

---

## Phase 7: Polish and records

- [X] T040 [P] Update `docs/store-submission/before-submitting.md`, `publishing-runbook.md` and
  `docs/pilot-readiness.md`:
  - the driver documents are in-app now;
  - add `make legal-docs ENV=prod` to the release steps, before a store build;
  - a production wording change needs a new version or date;
  - the listing's privacy address stays the website.
- [X] T041 [P] Add a "128-in-app-documents" entry at the top of `FEATURE-HISTORY.md`: what changed, the deploy order
  from [quickstart.md](./quickstart.md) (including "apply before the next `make app-updates`", for the renamed
  parameter), and what is not walked. In CLAUDE.md:
  - add the feature line;
  - add a ⚠ rule: **A DOCUMENT REACHES THE APPS ONLY BY `make legal-docs`.** The Markdown is the one source. The apps
    hold the newest set and never go back to older wording. A production wording change moves the version or the
    date;
  - add `vars.AWS_REGION_DEV` (GitHub) as the **fifth** value that pins the region outside Terraform, in the region
    paragraph;
  - correct the lines that say the generated Kotlin carries customer documents.
- [X] T042 [P] Update `packages/legal-content/src/types.ts`'s `DocumentAudience` comment (the apps read their
  audience's published set, not the website) and `packages/mobile-kit/README.md` (the new `legal/` module).
- [X] T043 Update the memory file `store-release-driver-docs.md` and its `MEMORY.md` line: 128 is built and
  undeployed; the deploy order; the OIDC role is the first AWS access from GitHub Actions; the two repository
  variables.
- [X] T044 Extend `scripts/driver-guard.sh` and `scripts/mobile-guard.sh` to also scan `packages/mobile-kit/common/legal`
  for the rules that hold in both apps: no `HorizontalDivider`, no `outlineVariant` border, no colour literal
  (`Color(0x`). Prove each by breaking it once, then reverting.
- [X] T045 Run every check, then hand the user the deploy steps (quickstart "Deploy order") and the walk. The checks:
  `pnpm --filter @effy/legal-content test`, `pnpm --filter @effy/edge-ops test`, `make legal-docs-check`,
  `make app-updates-check`, both apps' `:shared:testAndroidHostTest`, both guards, `terraform fmt -check` and
  `terraform validate` in `infra/envs/dev` (validate only; never apply), and `make cw-gates` (the website is
  unchanged, as a sanity check).

---

## Dependencies & Execution Order

- **Setup (T001–T002)** comes first. T001 makes both app builds require the key, so T002 keeps the user's local builds
  working.
- **Foundational (T003–T017)** blocks every story:
  - T003 → T004 → T005 → T006 → T007, in order: one package, with the generated output last.
  - T008–T013 can be written in parallel with T003–T007, except T013, which needs T008 and T012. Their tests,
    T014–T017, need T007 (for the fixture) and their subjects.
  - Nothing here deletes a file an app imports.
- **US1 (T018–T025)** needs the Foundational phase only. It's the MVP: drivers get in-app, offline documents from the
  built-in copy.
- **US3 (T030–T033)** needs T003 (`buildPublishedSet`). It's independent of the apps.
- **US2 (T026–T029)**: T026–T028 can be written any time. T029 needs T018 (driver) and T034 (customer); do the
  customer half with US4 if US4 comes later. Running it end to end needs US3, and the user's apply and repository
  variables.
- **US4 (T034–T039)** needs the Foundational phase. It's independent of US1–US3. T037 is the only task that removes
  the generated Kotlin.
- **Polish (T040–T045)** comes last.

## Parallel examples

```text
After T007:   T014, T015, T016, T017 (four test files)
US1:          T019 and T020 alongside T018
US2 / US3:    T028 (workflow) alongside T030–T031 (publish + tests)
Across:       US1 (driver app), US3 (ops), US4 (customer app) touch disjoint files
```

## Implementation Strategy

1. **MVP:** Setup → Foundational → US1. The driver app shows its documents inside the app and offline, from the
   built-in copy, which is enough for the store's in-app privacy requirement. The customer app is untouched and
   still compiles.
2. **Then US3 + US2:** the publish and its refusals, the CDN path and the dev workflow. Wording changes now reach
   phones without a release.
3. **Then US4:** the customer app moves to the same module and the generated Kotlin goes.
4. **Then polish and records.** Hand the user: `make apply ENV=dev` → set `LEGAL_PUBLISH_ROLE_DEV` and
   `AWS_REGION_DEV` → `make legal-docs ENV=dev` → build both apps.

## Phase 8: Amendment A - help, common questions, open-source licences (FR-024–FR-028)

- [X] T046 Add `help` (customer, guide), `open-source-licences` (customer, info) and `driver-open-source-licences`
  (driver, info) to `packages/legal-content/src/manifest.json` and `types.ts`; write `documents/help/v1.md` from the
  website's answers (`apps/customer-web/app/help/answers.ts`) plus the app's delivery-windows answer, as
  `## Topic` / `### Question` / answer.
- [X] T047 Add `## Common questions` to `documents/driver-handbook/v1.md` from the driver app's `HELP_QUESTIONS`.
- [X] T048 One question splitter: `questionGroups` in `packages/legal-content/src/questions.ts` and
  `legalQuestionGroups` in `packages/mobile-kit/common/legal/LegalQuestions.kt`, both held to the `questions` cases in
  `markdown.fixtures.json`.
- [X] T049 `LegalLinkTarget.AppPage` and `isAppPage` in `packages/mobile-kit/common/legal/LegalLinks.kt` (and the two
  renderers); tests in `LegalLinksTest.kt`; `contracts/in-app-links.md` updated.
- [X] T050 Customer app: `HelpScreen` draws its questions from the `help` document (links open the app's own pages:
  `customerAppPage`), `LegalIndexScreen` leaves guides out; `FAQS` removed.
- [X] T051 Driver app: `HelpScreen` draws its questions from the handbook's Common questions; `HELP_QUESTIONS` removed;
  Account › Privacy and terms gains "Open-source licences".
- [X] T052 Website: `/help` draws from the `help` document; `answers.ts` removed; the deletion answer is held to
  `DELETION_HELP_ANSWER` by `documents.test.ts`.
- [X] T053 `make licences`: `packages/legal-content/scripts/licences.mjs` reads each app's Android release runtime
  classpath (each component's licence from its published POM) and its Swift packages, maps licences through
  `src/licences/licences.json` (refusing an unknown one), writes the two licence documents with the licence texts, and
  records the dependency files' fingerprints in `src/licences/inputs.lock.json`; `legal:check` fails when they differ.
- [X] T054 Records: FEATURE-HISTORY, CLAUDE.md, the release runbook (run `make licences` before a store build), memory.

