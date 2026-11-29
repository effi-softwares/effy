# Before submitting to the stores: what is still needed

The one list of open items, kept up to date. Tick an item here when it is done. How to do each step is in
[publishing-runbook.md](./publishing-runbook.md); the item-by-item rules are in [submission-checklist.md](./submission-checklist.md).

`[OP]` you do it · `[LAW]` needs a lawyer · `[DECIDE]` needs your decision · `[CODE]` needs building first

## Account deletion (spec 122)

Built 2026-11-29. Deploy steps: [quickstart](../../specs/122-account-deletion-store-ready/quickstart.md).

- [ ] `[OP]` Deployed to dev and walked.
- [ ] `[OP]` **A demo account with a password**, in production. Reviewers can't receive an emailed code. Enter it in App Store Connect ›
      App Review Information and Play › App content › App access, and nowhere else. Sign in with it before **every**
      submission: a reviewer may have deleted it.
- [ ] `[OP]` **`https://effyshopping.com/delete-account` live in production**, opened signed out and on a phone, before the Play form is
      filled in. Play refuses a link that doesn't load.
- [ ] `[OP]` **That exact address** entered in Play › App content › Data safety › account deletion. It must equal the one in the privacy
      policy.
- [ ] `[OP]` **Privacy policy v3** published: `https://effyshopping.com/legal/privacy-policy`, entered in both stores.
- [ ] `[OP]` Reviewer notes pasted in from [review-notes.md](./review-notes.md) (where deletion is, the 30 days, Restore, delete an account of
      your own).
- [ ] `[OP]` Data safety (Play) and App Privacy (Apple) filled in from [data-safety-mapping.md](./data-safety-mapping.md) and
      [app-privacy-mapping.md](./app-privacy-mapping.md), word for word.
- [ ] `[OP]` Both stores' deletion rules read again on the day, in case they changed:
      [Apple](https://developer.apple.com/support/offering-account-deletion-in-your-app) ·
      [Google](https://support.google.com/googleplay/android-developer/answer/13327111)
- [ ] `[OP]` `hello@effyshopping.com` is read: the public page gives it to people who can't sign in. Agree what to do when someone
      writes asking to be deleted (staff can't erase an account; help them sign in).
- [ ] `[OP]` Production has database backups on, and [restore-a-backup.md](../runbooks/restore-a-backup.md) has been tried once on a copy.
- [ ] `[OP]` Production PostHog project id and key set, so analytics are deleted with the account.
- [ ] `[OP]` Production fingerprint key seeded (113), so a barred account's record is kept as the policy says.

## Legal

- [ ] `[OP]` **Company details**: legal name, ABN, registered address, governing-law state, in
      `packages/legal-content/src/identifiers.json`. `pnpm --filter @effy/legal-content exec node scripts/check.mjs --release` must pass.
- [ ] `[LAW]` All policies reviewed, privacy policy **v3** above all.
- [ ] `[LAW]` **The retention wording**: orders, receipts and refunds kept for tax; a barred account's scrambled email and phone; and
      **delivery photos for 6 months**. 180 days is our default, not legal advice.
- [ ] `[DECIDE]` How long order records are kept. The policy gives no end date today.
- [ ] `[DECIDE]` The policies name `support@effyshopping.com` (terms, refunds and others). It is not an approved mailbox: change it to
      `hello@`, or create it.
- [ ] `[OP]` The two consent wordings (111, 115) approved.

## Accounts and production

- [ ] `[OP]` D-U-N-S number; Apple Developer (organisation) and Google Play Console (organisation) accounts.
- [ ] `[OP]` `[DECIDE]` A production environment, with a real domain, database and Stripe live keys (runbook 0.1).
- [ ] `[CODE]` Production builds without hand-edited files; a build with a dev value must fail (runbook 0.2).

## The customer app

- [ ] `[OP]` App name, description, screenshots, support URL, age rating (it sells 18+ products).
- [ ] `[DECIDE]` iPhone only, or iPad too (iPad screenshots are then required); minimum iOS version (runbook 0.6).
- [ ] `[OP]` Privacy manifest report checked in an Xcode archive.
- [ ] `[OP]` Store page addresses into `config/app-updates/prod/` once they exist (121).
- [ ] Google sign-in stays **off**. Turning it on in the iPhone app also needs Sign in with Apple.

## The driver app

- [ ] `[CODE]` **A way for a reviewer to sign in.** Drivers have email codes only, so it would be rejected today (runbook 0.5).
- [ ] `[CODE]` A privacy manifest for iPhone (it has none).
- [ ] `[OP]` Store forms say accounts **can't be created in the app**, so account deletion does not apply.
