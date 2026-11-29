# Quickstart: Account Deletion, Ready for the Stores

## Deploy to dev (operator)

⚠ **Two rules.** `admin` goes before `customer` (or the last email's address is written back). `customer` and the website go
out together (the closure answers changed shape): between them, the delete page shows an error.

⚠ **A push to `dev` builds the web apps.** Commit first (`db-up` needs it), and push only at step 7.

1. **Commit** (do not push yet).
2. **PostHog, optional.** In `infra/envs/dev/dev.tfvars` add `posthog_project_id = "<the numeric id>"`. Leave it out to skip: nothing else
   depends on it, and deletions wait.
3. **Infrastructure**: `make plan ENV=dev`, then `make apply ENV=dev`. New: the erased-account bucket, the PostHog key shell, four
   SSM values, two alarms. Nothing is replaced or destroyed.
4. **PostHog key, only if step 2 was done.** PostHog › Settings › Personal API keys, scope `person:write` only, then:
   `aws secretsmanager put-secret-value --profile ef --region ap-southeast-2 --secret-id effy-dev-posthog-private-key --secret-string '{"key":"phx_…"}'`
5. **Database**: `make db-up ENV=dev` (one migration, additive).
6. **Services, in this order**:
   1. `make edge-deploy SERVICE=auth ENV=dev`
   2. `make edge-deploy SERVICE=admin ENV=dev`
   3. `make edge-deploy SERVICE=orders ENV=dev` (the Clean-ups words)
   4. `make edge-deploy SERVICE=driver ENV=dev`
   5. `make edge-deploy SERVICE=customer ENV=dev` - then go straight to step 7
7. **Web**: push to `dev`. It builds customer-web, back-office and shop-web (a shared package changed). Wait for green.
8. **Apps**: `make cm-apk`; iPhone from Xcode (`make cm-ios-version` first if archiving); `make dm-apk`. Commit the raised versions.
   Older app builds can't read the new closure answers: install the new one before testing.
9. **Old label files, once**: `make purge-old-labels ENV=dev` (dry run), then `make purge-old-labels ENV=dev APPLY=1`.
10. **Run erasure once by hand** and look at back-office › Settings › Clean-ups:
    `aws lambda invoke --profile ef --region ap-southeast-2 --function-name effy-edge-customer-dev-accountErasure /dev/null`
11. **Walk** the table below.

**If it goes wrong**: the migration only adds, so the old services still run on it. Redeploy the previous commit of `customer` and
the website together. Don't undo `admin`.

## Checks before the walk

- `pnpm -r test`, the container suites (local Postgres), `make mobile-guard`, `pnpm --filter @effy/legal-content test`,
  `pnpm --filter @effy/customer-web e2e -- account-deletion`.

## Walk

| # | Do | Expect |
|---|---|---|
| 1 | App: Account → Privacy & data → Delete account | Board 1: real dates, points; the sheet is board 2 |
| 2 | Continue; wait 30 s; Resend; enter the second code | The email says delete (16); board 4; email 17 |
| 3 | Back to shopping | Home as a guest |
| 4 | Sign in on the app | Board 5 with the right days; not the barred screen |
| 5 | Kill and reopen; then Sign out and keep deleting | Board 5 again; then guest, date unchanged |
| 6 | Sign in on the website from Home | Board 15 |
| 7 | Restore; open the app | Email 18; website works; the app opens normally, points and saved items there |
| 8 | Delete on the website | Boards 12-14; cart and saved hearts empty in that browser |
| 9 | With the app signed in, delete on the website, then use the app | Board 5 |
| 10 | Place an order, try to delete (app, website) | Board 7, latest date = order date + 7 |
| 11 | Start a card payment needing a bank step, delete | "A payment for order …" on the code screen; later succeeds with the same or a new code |
| 12 | Bar a customer in back-office; sign in; delete | Board 9 → 12/13 → 14; signing in again: date, no Restore |
| 13 | Set a closing account's `erase_after` to the past, sign in before the hour | Board 8 |
| 14 | Let the job run | Email 19 once; Clean-ups: counts; no row for the address in email deliverability, also an hour later |
| 15 | PostHog | The person is gone (may take days for events) |
| 16 | Erase a customer with a photo older than 180 days (set `captured_at` back) | The file has no versions; the driver app's history says the photo was removed |
| 17 | `make reapply-erasures ENV=dev SINCE=…` after copying an old row back | Dry run lists it; `APPLY=1` erases it; no email |
| 18 | `/delete-account` signed out, on a phone with the app | Board 11, in the browser; Sign in to delete lands on board 12 |
| 19 | Read every text against `account-deletion.ts` | They agree |
| 20 | Large text, dark, screen reader, small iPhone | Nothing cut off; the timeline reads in order |

One-off: `make purge-old-labels ENV=dev` (dry run), then `APPLY=1`: courier-label versions 113 left behind.
