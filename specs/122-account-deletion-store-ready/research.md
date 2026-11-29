# Research: Account Deletion, Ready for the Stores

Everything below was checked in the code on 2026-11-29, or against the provider's own documentation where it says so.

## R1 - How a client tells "closing" from "barred" from "down"

**Decision**: `/customer/v1/me` keeps its one uniform 403. On that 403 the client reads `GET /customer/v1/closure`, which already
answers barred and closing customers, and decides:

| `GET /closure` | Screen |
|---|---|
| `activeRequest` set, `eraseAfter` in the future | Welcome back (Restore when `canRestore`) |
| `activeRequest` set, `eraseAfter` passed | This account was deleted |
| no `activeRequest` | Barred |
| fails | Unreachable (app) / unavailable page (website), with retry |

**Why**: no new route, no change to the 403 every shopper service returns (`resolveCustomer`), and the answer comes from the one place
that knows. The second read happens only on a refusal.

**Alternatives**: a typed 403 on `/me` (closing vs barred): two shapes of one refusal, and the date would travel in an error field.
A new `account-state` route: a route for something an existing one answers.

## R2 - The app never reaches its restore screen, and couldn't leave it

Found: `SessionManager.loadRecord` maps 403 to `signOut()` + `Barred`, so there is no token left to restore with; `setClosing` is called
only from the delete screen, which a closing customer can't reach; `refreshRecord()` does nothing unless already `Authenticated`, so a
successful restore would leave the screen up.

**Decision**: the 403 path keeps the session and resolves through R1. `SessionState` gains the data it needs: `Closing(givenName, eraseOn,
daysLeft, canRestore, past)`, `Closed(eraseOn, closedOn, maskedEmail)`, `Restored(customer)`. Restore re-reads the record from `Closing`.
`Barred` keeps its session too (it needs a token to delete). A 403 from any signed-in call while `Authenticated` triggers one re-read
(`EffyHttpClient` `onForbidden`, behind the existing mutex pattern); the two ViewModels that call `setBarred` directly use it instead.

**Why at the root**: `Closed` must outlive the account tab whose screen started it, and `Closing` must sit above the shell.

## R3 - The website has no restore, and shows closing as an outage

**Decision**: `requireCustomer` reads R1 on a 403 and redirects to `/account/restore` or `/account/restricted`; anything else keeps
`/account/unavailable`. `startSessionAction` does the same check once after a sign-in, because someone signing in from Home never meets
`requireCustomer`. The three pages live in their own route group, inside `StorefrontChrome` but without the account sidebar.

Telling a signed-in owner that their own account is barred reverses a choice in `lib/dal.ts` ("an information leak they cannot act
on"). They can act on it now (contact us, delete), and the app has always said it.

## R4 - The code email

**Decision**: pass `ClientMetadata: { purpose: "account-deletion" }` on `GetUserAttributeVerificationCode`; `custom-message.ts` picks
`auth-account-deletion-code` for `CustomMessage_VerifyUserAttribute` with that purpose. Anything else is unchanged.

Cognito documents that this call invokes the custom message trigger with the metadata. The metadata is caller-supplied and only chooses
words, so it grants nothing. The shared code kind (first password, deletion) is unchanged.

## R5 - A payment going through must not cost the code

Found: the code is verified, then `abandonUnpaidOrders` may refuse; the code is then spent, and the app has no resend.

**Decision**: before the code is verified, a read-only check `paymentsGoingThrough(customerId)` (`retrievePaymentIntent` on each unpaid
order's payment; `processing`, `requires_capture` or `succeeded` refuses; a provider that can't be asked refuses too, as today). The
abandon still follows the code, and can still refuse in the small race; resend covers that. Nothing is cancelled before the code.

## R6 - Closed means closed

Found: `globalSignOut` runs after the commit, and its failure answers 503 for an account that is closed.

**Decision**: it becomes best effort: failure is logged and metered (`ClosureSignOutFailed`) and the closure answers 200. Every
service already refuses a closing customer on each request, so a surviving token can only reach the restore screen. `allSessionsRevoked`
leaves the DTO (both clients ignore it).

## R7 - Emails, and the one that must leave no trace

**Decision**: three platform templates (`account-closed`, `account-restored`, `account-erased`), sent by the customer service with
`sendEmail` after the commit, `onSendFailure: swallow`, metered (`ClosureEmailFailed`, alarmed). They are service messages and do not go
through `notify()`: the inbox they would also write belongs to the account being removed.

**Erased**: `customer_closure_request.completion_email_at` is stamped inside the erasure transaction; the email is sent after the
commit from the address still in memory. Stamp first, send second = at most once. A crash between them loses the email, accepted.

⚠ **SES tells us about every send.** The domain identity has a default configuration set
(`modules/ses-domain-identity`), so leaving it off the call does not stop events, and `admin/deliverability` would write the erased address
back into `email_delivery_event` and `email_delivery_status`. **Decision**: `parseOutcome` returns nothing for `templateId ===
"account-erased"`; the alarm metrics come from the configuration set and are unaffected. A hard bounce can still put the address on SES's
own account suppression list, which is SES's record of "do not send"; it is recorded in the spec's assumptions.

**Alternative**: a second configuration set without destinations - another resource, and the identity's reputation metrics split in two.

## R8 - One statement of what is erased and kept

Found: four texts (`retained.ts`, `sections.tsx`, `delete-account/page.tsx`, `help/answers.ts`) plus the policy.

**Decision**: `@effy/shared-types/account-deletion.ts` holds `ERASED_ITEMS`, `KEPT_ITEMS` (with icon keys and periods), the timeline
(`deletionTimeline`), the countdown words (`daysLeftWords`) and the help answer. The server sends `erased` and `retained` on the
preview from it; the website's pages import it; the app reads the wire for lists and has a Kotlin twin for the timeline and countdown,
pinned to `account-deletion.fixtures.json`. The privacy policy becomes **v3**; a test in `legal-content` fails unless it contains each
item's sentence. `retained.ts` goes.

## R9 - Delivery photos

Found: `delivery_proof.media_key`, kept for ever by the `proof-archive` lifecycle rule; two CHECKs require a key for photo and
signature. The bucket is **versioned**, so `deleteMediaObject` writes a delete marker and leaves the bytes. **That is also true of 113's
courier labels: their files were never really deleted.**

**Decision**: `deleteMediaVersions(key)` in `media.ts` lists and deletes every version and marker of exactly that key, and replaces
`deleteMediaObject` (its only caller is erasure). IAM: `s3:ListBucketVersions` on the bucket, conditioned to the two prefixes, and
`s3:DeleteObjectVersion` on `proof/*` and `courier-label/*`. `delivery_proof` gains `media_removed_at`; the CHECKs accept a removed
file. Order: bucket first, then the row (a retry deletes nothing twice; the other order would lose the key). A sweep in the same hourly
job takes proofs of erased customers captured over 180 days ago, 100 a run. The only reader is the driver's
history (`renderProof`): it gives `mediaRemoved` and raises no missing-media alarm, and the app says "Photo removed". A one-off sweep for labels already "deleted" is in the quickstart (markers left by 113 in dev).

Glacier Instant Retrieval bills a 90-day minimum on early deletion; 180 days after capture is past it (moved at day 90).

## R10 - Analytics

Found: the app identifies with `customer.id`; the website has `identifyCustomer` and nothing calls it, so web events are anonymous.
Crashlytics gets the same opaque id and has no per-person delete here.

**Decision**: erasure inserts `analytics_deletion(customer_id)`. The same job sends pending ids (the customer id, and the sign-in id in case it was
ever used) to PostHog's person bulk delete with events and recordings, and stamps `accepted_at` on a 202 without errors. It is
asynchronous at the provider. The job keeps going when it fails; pending rows mark the run `partial`. The private key is a Secrets
Manager shell seeded by the operator (113's precedent), and the project id and API host are tfvars. With no project id configured and
nothing pending, the run is `ok`. Backups at the provider expire on its own schedule (about two weeks for events; its documentation).

## R11 - Restored backups

**Decision**: before anything else in an account's erasure, one object `YYYY/MM/<closure id>.json` = `{ customerId, closureId, eraseAfter }`
is written to a new private bucket `effy-<env>-erasure-ledger` (no public access, versioned, TLS only, 400-day expiry, beyond any backup
kept). A failed write leaves the account for the next run, like any other step. `make reapply-erasures ENV=<env> SINCE=<date>` (ops
script, dry run unless `APPLY=1`) marks every listed, not-erased account due again, with `completion_email_at` set so no second email goes,
and the hourly job does the rest. The runbook says to do it before opening the system. Every outside step is already safe to repeat.

**Alternatives**: DynamoDB (a second table for a list read once a year); the media bucket (wrong owner, public prefixes beside it).

## R12 - Barred customers

`GET /closure`, the challenge and the confirm already allow them. Missing: clients that keep a session (R2, R3), and a refusal for
restore. **Decision**: `restoreAccount` also requires `status = 'active'`; the preview says `canRestore: false`.

## R13 - Blockers that appear late

Found: the challenge and confirm answer a bare `{ blockers }` with 409; the app maps every 409 to `WrongPasswordMode` ("Something went
wrong").

**Decision**: a typed `closure-blocked` problem; both clients re-read the preview and show the blocked screen. `closure-requested`
replaces the generic "Already requested", and both re-read R1.

## R14 - Dates

Server-computed on Effy's clock: `eraseOn` (`YYYY-MM-DD`) and `daysLeft` (calendar days from today to `eraseOn`, 0 on the last day). The
clients format only. This ends `.slice(0, 10)` on a UTC timestamp, which can be a day out in Melbourne.

## R15 - Website "done" page

A redirect to `/account-closed` with a short-lived `HttpOnly` cookie (`eraseOn`, masked email; 10 minutes, that path). Not in the URL: a
masked email in a URL reaches logs and history. Without the cookie the page goes Home. It clears `effy:cart:v3`, `effy:saved:v1`,
`effy:saved:merged`, `effy:recently-viewed` and the analytics identity.
