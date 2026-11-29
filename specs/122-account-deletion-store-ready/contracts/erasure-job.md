# Contract: account erasure (customer `accountErasure`, hourly)

Per due account (25 a run):

1. **ledger** - write the erased-account object. Fails → left for the next run.
2. **provider** - delete the payment provider's customer. (113)
3. **sign-in** - delete the Cognito user. (113)
4. **database** - one transaction: 113's erasure, plus insert `analytics_deletion`, plus `completion_email_at` when null. Returns whether
   this run stamped it.
5. **email** - after the commit and only if stamped here: `account-erased` to the address in memory. Never retried.

Then, once per run, each on its own (a failure is a problem on the run, not a stop):

| Step | What | Limit |
|---|---|---|
| finished orders | 113's later scrub | 200 |
| label files | every version deleted | - |
| photos | erased customers' proofs captured > 180 days ago: delete versions, then `media_key = NULL, media_removed_at` | 100 |
| analytics | pending ids → PostHog bulk delete (events, recordings); stamp `accepted_at` | 100 |

`customer` `serverless.yml`: IAM `s3:PutObject` on the ledger bucket; `s3:ListBucketVersions` on the media bucket (prefix condition);
`s3:DeleteObjectVersion` + `s3:DeleteObject` on `proof/*`, `courier-label/*`; `secretsmanager:GetSecretValue` on the PostHog key.

**Emails** (`@effy/email-kit`): `account-closed {closedOn, eraseOn, restoreUrl}`, `account-restored {restoredOn}`, `account-erased {erasedOn}`,
`auth-account-deletion-code {}` (Cognito-sent). Customer audience; reply-to as today. `account-erased` events are ignored by deliverability.

**Metrics** (`Effy/Housekeeping`): `AccountClosed`, `AccountRestored`, `ClosureEmailFailed` (alarm ≥ 1 in an hour), `ClosureSignOutFailed`,
`AnalyticsDeletionPending` (alarm when > 0 for 24 hourly runs). 113's alarms stay.

## `make reapply-erasures ENV=<env> SINCE=<YYYY-MM-DD> [APPLY=1]`

Reads the ledger since the date, lists accounts present and not `erased`, and with `APPLY=1` sets each to `closing` with a live request due
now and `completion_email_at = now()`. Prints ids only. Runbook: `docs/runbooks/restore-a-backup.md`.
