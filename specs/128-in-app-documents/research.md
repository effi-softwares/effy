# Research: In-App Documents (128)

Every decision below follows an existing pattern in the repo. The main precedent is **121's app update settings**: a
file in the repo, a refusing publish command, the media CDN, and an app that keeps the last answer. Nothing here
was left unresolved.

## R1. Where the apps read published documents

- **Decision:** the media CDN, at `https://media.<zone>/legal-documents/<audience>.json` (`customer.json`,
  `driver.json`). This is a new `/legal-documents/*` cache behaviour that reuses 121's 60-second cache and response
  header policies. A bucket policy statement lets only the CDN read `legal-documents/*`.
- **Rationale:** 121 already does exactly this: a static file, a short cache, invalidated on publish, read before
  sign-in, and nothing about the person sent. There's no new service, no gateway route, and nothing runs while idle
  (Principle III). The prefix is not a picture prefix, so it stays out of `PUBLIC_MEDIA_PREFIXES` and
  `publicImageUrl` (086), as `app-updates/` does.
- **Alternatives considered:**
  - A `storefront` / `driver` route that serves documents from the database: needs a table, a writer and a
    back-office or migration path to change the text. The user ruled out managing documents anywhere but the repo.
  - A static JSON built into customer-web (`/legal-documents/customer.json` on the website): it would update with the
    website, but it reads like an API outside `apis/edge-api`. It would also tie production's app wording to a
    website deploy with no separate placeholder check, and Amplify's cache is not ours to invalidate.
  - A WebView of the website: rejected by the spec (FR-008), and it doesn't work offline.

## R2. The published format

- **Decision:** one JSON file per audience holding that audience's whole published set, with each document's current
  version only. See [contracts/published-set.md](./contracts/published-set.md).
  - It carries `format: 1`, so an app ignores a format it doesn't know.
  - It carries a `revision` number, which goes up by one on every publish.
  - Bodies are the constrained Markdown with identifiers already filled in, exactly as the website receives them.
- **Rationale:**
  - **One file per app:** each app makes one request, and replacing one object is atomic on the CDN, which meets
    FR-007.
  - **Current versions only:** the spec has the apps show only the current version; earlier versions stay on the
    website.
  - **Size:** about 45 KB for customer and 22 KB for driver as of 2026-12-08, roughly 15 KB and 8 KB compressed.
- **Alternatives considered:**
  - One file per document plus an index: more requests, and an index and its documents could disagree mid-publish.
  - Sending versions in the file: unused weight.

## R3. Which copy is "newer"

- **Decision: two rules.**
  1. **Choosing between received sets:** a received set replaces the held set only when its `revision` is higher.
     `revision` is a Long, worked out per audience as `max(published + 1, the publish time in Unix seconds)`. It never
     goes backwards, and it stays above anything a phone holds even after the media bucket is recreated and the
     published file is lost (dev has been wiped twice). A wording fix made inside the same version (a draft edited in
     place) still reaches every phone.
  2. **Choosing per document:** the built-in copy is shown instead of the held one only when its version number is
     higher, or the versions are equal and its effective date is later. The built-in set is `revision: 0`.
- **Publish side:**
  - The publish refuses a document whose version number is lower than the published one, and a set that drops a
    published slug (FR-005).
  - **In production only**, it also refuses a document whose wording differs from the published copy while its
    version and effective date are both unchanged (refusal 10). A production wording change must move one of them,
    which is right for legal documents anyway.
  - Dev allows in-place draft edits and publishes them on every push.
- **Rationale:** with refusal 10, production can never show an older wording after a newer one (FR-014). Suppose an
  app is built with a production wording that isn't yet published. That wording has a higher version or later date,
  so rule 2 shows it. In dev, the "newer" of two copies at the same version and date is the held one; that window is
  one push long.
- **Concurrent publishes:** the operator's run and the dev workflow are serialised by S3 conditional writes. The
  publish reads each file's ETag, then puts with `If-Match` (or `If-None-Match: *` for a first publish). A conflict
  refuses with "another publish ran - run again". The workflow also has a concurrency group.
- **Alternatives considered:**
  - Comparing only version and date: a typo fixed inside `v1` would never reach phones that already hold `v1`.
  - Timestamps from the publisher's clock: they depend on a workstation or runner clock.
  - A content hash: it can't put two copies in order.

## R4. The copy built into each app

- **Decision:** `legal:gen` writes each app's built-in set in the published format, as a resource:
  `apps/<app>-mobile/shared/src/commonMain/composeResources/files/legal-documents.json`, with `revision: 0`.
  - `legal:check` fails when either file is stale, the same drift rule as today's Kotlin.
  - The customer app's generated `LegalContent.kt` (documents) is deleted, **in US4**, once the customer app reads
    the JSON. Until then `legal:gen` keeps writing it, so the customer app compiles at every checkpoint.
    `MarketingConsent.kt` (111/115) stays: the consent wording is not a document.
- **Rationale:** the built-in copy and the published copy go through one decoder, the one the tests exercise. The
  driver app gets a built-in copy too, so it opens documents before it has ever had a signal.
- **Alternatives considered:**
  - Keep generated Kotlin and add a second one for the driver app: two formats for one fact, and a large
    source file per app.

## R5. Keeping documents on the phone

- **Decision:** keep the last received body and its ETag in each app's existing key-value store, through a small
  `LegalDocumentsStore` interface in mobile-kit, as 121's `AppUpdateStore` does:
  - the customer app adapts `DevicePreferences`;
  - the driver app adapts its multiplatform-settings `Settings`, which survives `AppContainer.clearDriver`.

  The publish refuses a set over 256 KB, which keeps the stored value well inside what both platforms hold
  comfortably.
- **Rationale:** no new dependency (file I/O would add okio or kotlinx-io to both apps). Documents are not personal,
  so there's no per-driver key, and they stay across sign-out and Switch driver (spec edge case).
- **Alternatives considered:** files in app storage: more code and a new library for about 50 KB.

## R6. When the app checks for a newer set

- **Decision:**
  - **When:** after launch, each time the app comes back to the foreground, and when the documents list or a
    document is opened. Every check is in the background and never blocks a screen.
    - Foreground uses the hook 121 already uses (`LifecycleEventEffect(ON_START)` in each app's `App.kt`).
    - At most one completed check per 5 minutes per app. Only a completed check (200 or 304) starts the 5 minutes; a
      failed or offline attempt does not, so the first open with a signal checks.
  - **Request:** a plain client, `HttpClient(httpEngine())`, the one 121 uses. It never sends a sign-in token. It
    sends `If-None-Match`, so an unchanged file is an empty 304.
  - **Screen:** a received set takes effect for screens opened afterwards. An open document keeps the body it was
    opened with (FR-012).
- **Rationale:** SC-002 allows 10 minutes: the CDN caches for 60 seconds and the publish invalidates it.
  - Checking when the app comes back means a person returning to the app has the new set within seconds, before they
    reach a document.
  - An app left open in the foreground through a publish gets it on the first open after 5 minutes. That open shows
    the held copy and checks; the next open shows the new one.
  - The spec's SC-002 says this honestly ("once the app has checked").
  - Waiting for the network on open was rejected: it would break FR-010.
- **Alternatives considered:** push or the live channel (071 is for data changes, and documents change rarely).

## R7. One renderer for both apps

- **Decision:** move the customer app's Markdown parser (`LegalMarkdown.kt`) and document renderer into
  `packages/mobile-kit/common/legal/`. That folder holds:
  - **The model and parser:** `parseLegalMarkdown`, `parseInline`.
  - **The set and the choice:** `LegalDocumentSet`, `chooseDocuments`.
  - **The data layer:** `LegalDocumentsRepository`, `LegalDocumentsStore`.
  - **The view:** `LegalDocumentBody`, `LegalLinksText`. These take a `LegalDocumentLook` with the spacing values
    and a hairline slot, so each app draws with its own kit: `EffyHairline` in the customer app, the `DriverLines`
    hairline in the driver app. Type and colour come from each app's generated `MaterialTheme`.
- **Rationale:** Principle II (no copy-paste across surfaces). mobile-kit already carries shared UI (121's
  `UpdateHero`, 125's avatar chooser) with each app's look passed in. The driver app's `driver-guard.sh` bans a raw
  `HorizontalDivider`, and the hairline slot keeps that rule.
- **Twin pinning:** the TypeScript parser (`packages/legal-content/src/markdown.ts`) and the Kotlin parser stay two
  implementations of one grammar. They are pinned to one fixture file, `packages/legal-content/src/markdown.fixtures.json`
  (input → blocks), that both test suites read. This is the repo's "Kotlin twin pinned to fixtures" rule.

## R8. Links inside documents

- **Decision:** one function, `legalLinkTarget(href, slugsInSet, webSiteHost, hasDocumentList)`, decides each link. See
  [contracts/in-app-links.md](./contracts/in-app-links.md).
  - `/legal/<slug>` or `/driver-handbook` for a slug in this app's set → open inside the app.
  - The same addresses for a slug not in the set (the other audience's document) → the website page, built from the
    `WEB_SITE_HOST` both apps already carry.
  - `http(s)://` → the browser.
  - `mailto:` → the mail app.
  - Anything else does nothing.
- **Consequence:** the driver app keeps `WEB_SITE_HOST`. The driver privacy notice links to the customer privacy
  policy, which opens on the website. `AppConfig.privacyNoticeUrl` / `termsUrl` / `handbookUrl` are removed.

## R9. The publish command

- **Decision:** `make legal-docs ENV=<env>` runs `apis/edge-api/ops/src/publish-legal-documents.ts`, built like
  `publish-app-updates.ts`:
  - git, AWS and the file system come in as ports;
  - the refusals live in a pure `legal-documents.ts` with unit tests.
- **It refuses** (nothing uploaded, every problem listed with its document) when:
  - `legal:check` fails (integrity, drift, links). It's used for those checks only.
  - Any document's **current** body is outside the Markdown subset, or (production only) still contains an unfilled
    `[UPPER_SNAKE]` gap. The publish scans each current body itself, so it can list every problem with its document;
    superseded versions are not scanned.
  - `packages/legal-content/src` has uncommitted changes.
  - The documents at HEAD differ from the documents on the environment's website branch. The publish runs
    `git fetch origin <branch>`, then `git diff --quiet HEAD origin/<branch> -- packages/legal-content/src`. The branch
    comes from the new SSM parameter `/effy/<env>/web/deploy_branch`, which Terraform writes from
    `var.amplify_deploy_branch`. This keeps the apps and the website on the same commit's wording (SC-005).
  - The published set has a slug the new set lacks, or a version higher than the new one.
  - **In production**, the wording changed without a new version or date (R3).
  - A set is over 256 KB.
- **Then** it writes both files, each with its own audience's `revision` (R3), using conditional writes, and
  invalidates `/legal-documents/*`.
- **SSM:** the distribution id is read from `/effy/<env>/media/distribution_id`. That parameter is the existing
  `/effy/<env>/app_updates/distribution_id`, **renamed** once, and `publish-app-updates.ts` moves to the new name, so
  one fact has one parameter.
- **The set is built once:** `buildPublishedSet(audience, built)` in `packages/legal-content/scripts/build.mjs`, used
  by `legal:gen` (the built-in copies, `revision: 0`) and by the publish (exported as
  `@effy/legal-content/published`).

## R10. Publishing in dev without anyone running it

- **Decision:** a new workflow, `.github/workflows/legal-documents.yml`.
  - **Trigger:** a push to `dev` that touches `packages/legal-content/**`, or a manual run.
  - **Credentials:** GitHub's OIDC token assumes a dev-only role.
  - **Action:** it runs the same publish (`--env dev`).
  - **The role's rights:** get and put on `legal-documents/*` in the media bucket, an invalidation on the media
    distribution, and reads of the SSM parameters the publish needs. Nothing else.
  - **The trust:** the repository named by the existing operator-set `amplify_repository_url` (042), and only the
    branch in `var.amplify_deploy_branch`; neither is a literal. The account's GitHub OIDC provider is created in
    `infra/envs/dev` (none exists yet).
  - **Region:** the workflow takes it from a repository variable, `AWS_REGION_DEV`. The operator sets it from
    `terraform output aws_region`, so the region is not written into the workflow. CLAUDE.md's list of
    region-pinning values gains this variable as a fifth, set by hand on a region move.
  - **Set-up:** the workflow uses `pnpm/action-setup@v4` and `actions/setup-node@v4` (Node 22), like `web.yml`.
  - **Production:** stays `make legal-docs ENV=prod`, run by the operator (FR-004).
- **Rationale:** the deploy workflow has no AWS credentials today, only Amplify webhooks. OIDC gives short-lived,
  narrowly scoped credentials with no stored key. The repository comes from a value the operator already chose, so
  nothing is inferred (Real-World Identifiers).
- **Alternatives considered:**
  - Publishing from customer-web's Amplify build: its WEB_COMPUTE service role has a known assume-role hazard (042),
    and a docs publish would ride a website deploy.
  - An access key in a repo secret: long-lived.
  - Manual publish in dev too: the user asked for "easy".

## R11. Telling Effy a published set was refused by a phone

- **Decision:** when a received file can't be used, the repository calls `onRejected(reason)`. Reasons:
  `unreadable`, `unknown_format`, `wrong_audience`, `too_old`. The app records it twice, with no identifiers:
  - as an analytics event, `LegalDocumentsRejected(reason)` in each app's `AnalyticsEvent` taxonomy. This follows the
    person's analytics choice.
  - as a Crashlytics non-fatal, through `CrashReporter.logNonFatal(LegalDocumentsRejectedException(reason), mapOf("reason"
    to reason))`, so it is recorded even where analytics is off (FR-016).
- **No other product events, metrics or alarms are added.** Opening a document is not an analytics event: it's
  reading, not a product action. The publish needs no alarm because it fails loudly in the terminal or in Actions.
- **Rationale:** FR-016. Principle VII: telemetry through the typed taxonomy, no PII.

## R12. Driver app screens before and after sign-in

- **Decision:**
  - **Screens:** a driver document screen, `DriverDocumentScreen(slug)`, drawn with the driver kit, opened:
    - from Account › Help (Driver handbook);
    - from the Help page (`HelpScreen`, its own "Driver handbook" row);
    - from Account › Privacy and terms (both legal documents);
    - from the sign-in screen's links, as a page shown over the sign-in flow, since the signed-in navigator does not
      exist yet;
    - from a link inside another driver document.
  - **Row labels:** the "Opens in your browser" note goes from every row, and so does "Not set up yet".
  - **While loading:** before the documents are loaded (a cold-start tap, or a back stack restored after the system
    killed the app), the screen draws its own skeleton (`DriverSkeletonText`, the skeleton rule). It takes the first
    loaded value and never shows "not available" while loading. The customer screens do the same with
    `EffySkeletonText`.
- **Customer app:** the screens stay (`LegalIndexScreen`, `LegalDocumentScreen`). They read the chosen set from the
  repository instead of `LEGAL_DOCUMENTS`. Every caller that opens `CustomerNavKey.LegalDocument(slug)` is unchanged.
