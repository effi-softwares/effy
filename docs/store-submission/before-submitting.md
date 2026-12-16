# Before submitting to the stores: what is still needed

The one list of open items, kept up to date. Tick an item here when it is done. How to do each step is in
[publishing-runbook.md](./publishing-runbook.md); the item-by-item rules are in [submission-checklist.md](./submission-checklist.md).

Last checked against the code: **2026-12-09**.

`[OP]` you do it · `[LAW]` needs a lawyer · `[DECIDE]` needs your decision · `[CODE]` needs building first

## Account deletion (spec 122)

Built 2026-11-29. Deploy steps: [quickstart](../../specs/122-account-deletion-store-ready/quickstart.md).

- [x] `[OP]` Deployed to dev (2026-12-09).
- [ ] `[OP]` Walked in dev: the three steps, the done screen, signing in during the 30 days (date + Restore), the emails.
- [ ] `[OP]` **Review access ready (129, amendment B: one set per store)**, before every submission of either app. Once:
      create the six Google Workspace aliases (`REVIEW_ACCOUNTS` in `packages/shared-types/src/review-access.ts`) so the
      review customers' receipts and account emails arrive. Once per environment: `make review-seed ENV=… POSTCODE=<four
      digits>`. Then `make review-ready ENV=… UNTIL=<yyyy-mm-dd> SET=apple|google|both` - per set: its demo shop, customer and
      two drivers, marks, its driver code and phone setup code, its own vans, its switch on until that day (at most 30 days;
      run again to extend), the upkeep; it prints any **new** passwords and codes once, grouped by store: copy them into that
      store's sign-in fields there and then. Then `make review-check ENV=… SET=…` - signs in as each reviewer of the set (it asks
      for the passwords and codes), checks a set's phone lists only its own drivers, and must end "Ready for review". Paste
      the text from [review/](./review/) for that store (`make store-texts` checks them). The `review-access-ending` alarm
      warns a week before a set ends: extend it while a store may still look at the app.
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
- [x] `[DECIDE]` The policies named `support@effyshopping.com`, which is not an approved mailbox. Now `hello@effyshopping.com`
      (`supportContactEmail` in `packages/legal-content/src/identifiers.json`, 2026-12-09); published with the next `make legal-docs`.
- [ ] `[OP]` The two consent wordings (111, 115) approved.

## Accounts and production

- [ ] `[OP]` D-U-N-S number; Apple Developer (organisation) and Google Play Console (organisation) accounts.
- [ ] `[OP]` `[DECIDE]` A production environment, with a real domain, database and Stripe live keys (runbook 0.1).
- [ ] `[CODE]` Production builds without hand-edited files; a build with a dev value must fail (runbook 0.2).
- [ ] `[OP]` **Card disputes (130)** in production: `stripe_livemode = true` in `prod.tfvars`, and the live webhook endpoint
      subscribed to `charge.dispute.created`, `.updated`, `.closed`, `.funds_withdrawn`, `.funds_reinstated` as well as the
      payment and refund events.

## The customer app

- [ ] `[OP]` App name, description, screenshots, support URL, age rating (it sells 18+ products).
- [ ] `[DECIDE]` iPhone only, or iPad too (iPad screenshots are then required); minimum iOS version (runbook 0.6).
- [ ] `[OP]` Privacy manifest report checked in an Xcode archive.
- [ ] `[OP]` Store page addresses into `config/app-updates/prod/` once they exist (121).
- [ ] `[OP]` **The documents published to production** (128): `make legal-docs ENV=prod` after the website shows the same wording
      and before the first store build. It refuses an unfilled gap, so it passes only once the company details and the driver
      decisions are written in. ⚠ After that, a production wording change needs a **new version or effective date** - the publish
      refuses rewording under the same ones.
- [x] Open-source licences inside the app (128 A, 2026-12-09): Legal & policies › About. After a dependency change, `make licences`.
- [ ] Google sign-in stays **off**. Turning it on in the iPhone app also needs Sign in with Apple.

## The driver app

Reviewed 2026-11-29 (code, the built APK, both stores' rules). Given only to chosen people: **unlisted** on the App Store, a **closed
track** on Play. Both are still reviewed by the stores.

**Would be rejected today**
- [x] `[CODE]` `[DECIDE]` **A way for a reviewer to sign in.** Built by 129 (constitution v4.4.0): two review drivers sign in with a
      reusable code while back-office review access is on. Not deployed or walked yet. Was: Drivers have emailed codes only. Play wants sign-in details that are reusable and
      bypass a one-time code; Apple wants a working demo account. One review-only driver with a fixed code, off between
      reviews (runbook 0.5). ⚠ Needs a constitution amendment: Principle IV says internal sign-in codes are single-use.
- [x] `[CODE]` **Sample work for that account** - built by 129: demo work at a hidden demo shop, open at any hour. Not deployed or walked yet. Was: a run, parcels and a delivery that are open whenever the reviewer looks, and never a real
      customer. Today the account would see an empty Today screen, or a run that hasn't opened.
- [x] `[CODE]` **A privacy policy inside the app** (2026-12-08; in-app since 128): "Privacy notice · Terms of use" on the sign-in
      screen, and a "Privacy and terms" group in Account, open the documents **inside the app**, offline too - no browser. The
      wording is the newest set published by `make legal-docs` (else the copy built into the app). `WEB_SITE_HOST` stays a
      **required** driver build value (`effyshopping.com` in production): links to a customer page go there, and the store
      listing's privacy address is still the website (`/legal/driver-privacy`).
- [ ] `[LAW]` **The driver privacy notice and app terms** are drafted (2026-12-08, `packages/legal-content`, audience `driver`):
      [Driver Privacy Notice](../../packages/legal-content/src/documents/driver-privacy/v1.md) and
      [Driver App Terms of Use](../../packages/legal-content/src/documents/driver-terms/v1.md). A lawyer to review, and
      `[DRIVER_RECORD_RETENTION]` filled by 131 (90 days / 7 years).
- [x] `[CODE]` **An iPhone privacy manifest** (2026-12-09): `apps/driver-mobile/iosApp/iosApp/PrivacyInfo.xcprivacy` - email, delivery
      photos, notes and signatures, internal account id, usage analytics, crash data, notification token; no tracking; UserDefaults
      CA92.1. It follows the Driver Privacy Notice; the App Privacy answers must match it. Check the report in an Xcode archive.
- [x] `[CODE]` Open-source licences inside the app (128 A, 2026-12-09): Account › Privacy and terms.

**Likely to be questioned**
- [x] `[CODE]` **The camera reason** (2026-12-09): iPhone and the first-run screen now say it scans parcel labels and photographs proof of
      delivery.
- [ ] `[OP]` **The Help contacts.** The handbook is written (2026-12-08), opens inside the app (128), and Help's common questions are
      its last section (128 A) and is also on the website at
      `https://<WEB_SITE_HOST>/driver-handbook` (no `HANDBOOK_URL` any more). `DISPATCH_PHONE` and `HUB_DESK_PHONE` still need real numbers: the local dev file has numbers
      from the reserved fictional ranges. `[DECIDE]` three handbook rules, written in as placeholders that fail `legal:check --release`:
      `[UNATTENDED_DELIVERY_RULE]`, `[AGE_RESTRICTED_DELIVERY_RULE]`, `[ACCIDENT_REPORT_STEPS]`.
- [x] `[DECIDE]` **iPad** (2026-12-09): iPhone only (`TARGETED_DEVICE_FAMILY = 1`), so no iPad testing or screenshots. Orientation is
      unchanged (portrait and landscape, as on Android).
- [x] `[CODE]` `ITSAppUsesNonExemptEncryption = false` in `Info.plist` (2026-12-09, both apps).
- [x] `[CODE]` **Account deletion: not required, explained anyway** (131: Account › Privacy and terms › Your account and data). No account can be made in the app (it says so on the sign-in screen), so
      Apple 5.1.1(v) and Google's rule don't apply. Google's page doesn't mention accounts made by an employer, so an Account row
      "Your account and data" (made by Effy, how to ask for it to be removed) answers the question before it is asked.

**Build and forms**
- [ ] `[CODE]` Production bundle id and team, push entitlement on (after the paid Apple account), crash symbols, AABs, prod config (runbook 0.2–3.1).
- [ ] `[CODE]` Data safety and App Privacy answers for the driver app. Account deletion: "accounts can't be created in the app".
- [ ] `[OP]` Store listing for each store: name, icon, description, screenshots, support address.
- [ ] `[OP]` Apple's **unlisted request** after submitting and before release; say in the review notes that it is for Effy's employed drivers.
      Never submit it as a private "custom app" first: developers report it can't be changed to unlisted.
- [ ] `[OP]` Play: closed track with the drivers' **Google account** emails (their work email only if it is one).

**Not a store rule, still needed**
- [x] `[DECIDE]` `[CODE]` **What happens to a driver's data when they leave.** Decided 2026-12-16 (90 days personal / 7 years work
      record) and built by 131 (not yet deployed).
- [ ] `[DECIDE]` Usage analytics are **on** for drivers unless they turn them off. Fine if the notice says so.

**Already fine**: no public sign-up · camera and notifications only, asked with reasons first · no location · Android 16 KB pages (checked in the
1.0.2+5 APK) · target API 36 · icons without transparency · in-app update check · crash reporting.
