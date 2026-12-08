# Quickstart: In-App Documents (128)

How to prove the feature works. The operator runs every AWS step (`AWS_PROFILE=ef`).

## Before: one-time set-up (dev)

1. `make apply ENV=dev` creates or changes five things:
   - the `/legal-documents/*` CDN behaviour and the bucket statement;
   - `/effy/dev/media/distribution_id`, the old `app_updates/distribution_id` **renamed**. Run this apply before the
     next `make app-updates`, which now reads the new name;
   - `/effy/dev/web/deploy_branch`;
   - the GitHub OIDC provider and the `legal-publisher` role;
   - the outputs `legal_documents_url_customer`, `legal_documents_url_driver`, `legal_publish_role_dev` and `aws_region`.
2. Set two GitHub **repository variables** (Settings › Secrets and variables › Actions › Variables). These are not
   secrets: a role ARN and a region are not credentials.
   - `LEGAL_PUBLISH_ROLE_DEV` = `terraform output -raw legal_publish_role_dev`;
   - `AWS_REGION_DEV` = `terraform output -raw aws_region`.
3. `LEGAL_DOCUMENTS_URL` in both apps' `secrets.properties`: Claude adds it during the build (T002), from the media
   host in your own `APP_UPDATES_URL`. Compare it with the two `legal_documents_url_*` outputs. Both app builds fail
   without it.
4. Run `make legal-docs ENV=dev` once. It prints a revision for each audience: the publish time in seconds, or higher.

## Checks without AWS

```sh
pnpm --filter @effy/legal-content test        # legal:check (incl. the two built-in JSON files) + parser fixtures
pnpm --filter @effy/edge-ops test             # the publish refusals (ports faked)
make legal-docs-check                         # what a publish would refuse, minus git and AWS
cd apps/customer-mobile && ./gradlew :shared:testAndroidHostTest   # mobile-kit legal tests + parser fixtures
cd apps/driver-mobile && ./gradlew :shared:testAndroidHostTest && bash ../../scripts/driver-guard.sh
```

## Walk

| # | Do | Expect |
|---|---|---|
| 1 | `curl -s https://media.dev.effyshopping.com/legal-documents/driver.json \| jq '.revision, [.documents[].slug]'` | the revision, and `driver-privacy`, `driver-terms`, `driver-handbook` only |
| 2 | Driver app, signed out: tap **Privacy notice** and **Terms of use** on sign-in | each opens inside the app with its title, version and date; no browser |
| 3 | Sign in › Account › **Driver handbook**, **Driver privacy notice**, **Driver app terms of use** | in-app, with no "Opens in your browser"; a link to the terms inside the handbook opens in-app; Back returns to the handbook |
| 4 | In the driver privacy notice, tap **Privacy Policy** (the customer one) and **oaic.gov.au** | each opens in the browser |
| 5 | Flight mode, then open each driver document | each opens at once, in the newest wording received |
| 6 | Change a sentence in `driver-handbook/v1.md` (same version), commit and push to `dev` | the `legal-documents` workflow publishes a higher revision and lists `driver-handbook` as changed |
| 7 | About 10 minutes later, bring the driver app back to the foreground with a signal, then open the handbook | the new sentence |
| 8 | Open the handbook while a publish lands | the open page doesn't change; reopening shows the new wording |
| 9 | Customer app › Account › Legal & policies; also checkout's terms link and a product's allergen link | customer documents only, in-app, newest wording |
| 10 | Make a local uncommitted edit, then `make legal-docs ENV=dev` | refused: names the file, nothing uploaded |
| 11 | Put `[TEST_GAP]` in a document, commit, then `make legal-docs ENV=prod` (once prod exists) | refused: lists the gap with its document. In dev the same change publishes |
| 11b | Against prod, reword a document without changing its version or date | refused (refusal 10) |
| 11c | Commit a document change on a branch other than the website's, then `make legal-docs ENV=dev` | refused (refusal 5): names the branch |
| 12 | Upload a broken `driver.json` by hand (`aws s3 cp`), then open a driver document | the held wording shows with no error; Crashlytics records a non-fatal, and PostHog `legal_documents_rejected` (`unreadable`) if analytics is on |
| 13 | Restore it with `make legal-docs ENV=dev` | the next open shows the published set |

## Deploy order

1. `make apply ENV=dev`.
2. Set the two repository variables.
3. Run `make legal-docs ENV=dev`.
4. Build the apps with `LEGAL_DOCUMENTS_URL`.

The website needs nothing. An app built before step 3 still works: it shows its built-in copy and keeps checking.
