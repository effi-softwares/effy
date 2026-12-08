# Data Model: In-App Documents (128)

No database table and no migration. Everything is files in the repo, one object per audience on the CDN, and one
value per app on the phone.

## In the repo (unchanged sources)

| Thing | Where | Notes |
|---|---|---|
| Document versions | `packages/legal-content/src/documents/<slug>/v<N>.md` | Front matter: `title`, `version`, `effectiveDate`, `status` (`current` \| `superseded`). The body is in the Markdown subset. |
| Manifest | `packages/legal-content/src/manifest.json` | `slug`, `category`, `order`, `audience` |
| Identifiers | `packages/legal-content/src/identifiers.json` | `{{token}}` values, filled at build |

## Generated (committed, drift-checked by `legal:check`)

| File | Contents |
|---|---|
| `packages/legal-content/src/generated/documents.ts` | The website's copy (unchanged). |
| `apps/customer-mobile/shared/src/commonMain/composeResources/files/legal-documents.json` | **New.** The customer built-in set ([published-set.md](./contracts/published-set.md), `revision: 0`). |
| `apps/driver-mobile/shared/src/commonMain/composeResources/files/legal-documents.json` | **New.** The driver built-in set. |
| `…/customer/mobile/features/legal/generated/LegalContent.kt` | **Deleted in US4**, once the customer app reads the JSON. Generated as before until then. |
| `…/customer/mobile/features/legal/generated/MarketingConsent.kt` | Unchanged. |
| `packages/legal-content/src/markdown.fixtures.json` | **New.** Markdown input and the expected blocks, read by the TS parser test. |
| `packages/mobile-kit/commonTest/legal/LegalMarkdownFixture.kt` | **New.** Generated: the same fixtures embedded for the Kotlin tests, since `commonTest` can't read files (121's pattern). |

## On the CDN

`legal-documents/customer.json` and `legal-documents/driver.json` are the **published sets**
([published-set.md](./contracts/published-set.md)). Object metadata: `commit=<sha>`.

## SSM (Terraform)

| Parameter | Value |
|---|---|
| `/effy/<env>/media/distribution_id` | The media distribution. **Renamed** from `/effy/<env>/app_updates/distribution_id`; 121's publish reads the new name. |
| `/effy/<env>/web/deploy_branch` | **New.** `var.amplify_deploy_branch`: the branch the environment's website is built from. |

## On the phone (mobile-kit, `common/legal/`)

```text
LegalDocumentSet(format: Int, audience: String, revision: Long, commit: String?, documents: List<LegalDoc>)
LegalDoc(slug, title, category, order: Int, version, effectiveDate, body)
HeldDocuments(body: String /* the received JSON, as sent */, etag: String?, revision: Long)   // one key per app
LegalDocsState = Loading | Ready(documents: List<LegalDoc>)
```

- **The held copy** lives under the key `legal_documents.held` in the app's key-value store:
  - the customer app uses `DevicePreferences`, through `LegalDocumentsStoreAdapter`;
  - the driver app uses `Settings`, through `SettingsLegalDocumentsStore`.

  It's not per driver: it survives sign-out, Switch driver and `AppContainer.clearDriver`. `DriverStoresGuardTest`
  lists `SettingsLegalDocumentsStore` among the phone's stores.
- **The time of the last completed check** (200 or 304) is kept in memory only. A failed or offline attempt doesn't
  set it, and it resets on launch.

## The choice (pure, `chooseDocuments(builtIn, held)`)

"Newer" means a higher version number, or the same version with a later effective date.

```
if held == null or held unreadable → builtIn
result = held.documents
for each doc b in builtIn:
    h = held doc with b.slug
    if h == null → add b                       (an app built with a document the held set predates)
    elif versionNumber(b) > versionNumber(h)
         or (equal and b.effectiveDate > h.effectiveDate) → use b
sorted by order
```

How the publish keeps this correct: in production a wording change always moves the version or the date (refusal
10). In dev, a draft reworded in place at the same version and date is shown from the held copy; the next push
publishes it.

## Replacing the held set (`LegalDocumentsRepository.refresh`)

```
not due (a completed check < 5 min ago) and not forced → nothing
200 → completed. Parse; reject (onRejected) if unreadable / format ≠ 1 / audience ≠ app / revision < held.revision
      ("too_old"). Equal revision → nothing. Higher → save body + ETag + revision, then publish Ready(choose(…)).
304 → completed. Nothing else.
other status / timeout / offline → not completed. Nothing.
```

## State shown on screen

`LegalDocumentsRepository.documents: StateFlow<LegalDocsState>`:
- It starts as `Loading`. `load()` is started when the container is created; it reads the built-in resource once and
  the held copy, then sets `Ready(chooseDocuments(builtIn, held))`.
- A successful refresh sets a new `Ready`.
- A document screen draws its skeleton while `Loading`. It captures its `LegalDoc` from the **first `Ready`** value it
  sees, and doesn't re-read after that (FR-012).
- "This document is not available." is shown only when `Ready` has no such slug.
