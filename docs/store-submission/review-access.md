# How store reviewers get into both apps: research and proposal

Researched 2026-12-08 for the first store release of the customer app and the driver app. ⚠ **Amendment B (2026-12-12)** made it
two review sets that never meet (one per store, ordinary names, own shop, vans and phones; constitution v4.6.0) - the four
`hello+` addresses below are retired. ⚠ **Built as feature 129**
(`specs/129-store-review-access/`, 2026-12-09): the store texts are in [review/](./review/). What follows is the research. The open list stays [before-submitting.md](./before-submitting.md).

## What the stores require

| | Apple (App Review, guideline 2.1) | Google (Play Console › App content › App access) |
|---|---|---|
| Sign-in | A **working demo account**, or a fully-featured demo mode. Demo mode replaces an account only when an account is impossible for legal or security reasons, and needs Apple's agreement first | Credentials that are **available at all times, reusable, valid from any location**, in English. Google says it plainly: if the app normally needs a one-time password, **give reusable credentials that bypass it** |
| Backend | Live and reachable during review | Same ("maintained at all times without any error") |
| Anything else needed | "Any other hardware or resources" the review needs, explained in the notes (4,000 bytes) | Instructions in the App access form |
| Hidden features | **2.3.1: no hidden, dormant or undocumented features.** Anything a reviewer can't reach on their own must be described in the notes | Same expectation under the deceptive-behaviour policy |
| An app for employees | Unlisted distribution (link only) or a Custom App through Apple Business Manager. **Both are reviewed exactly like a public app** | A closed testing track or a Managed Google Play private app. **Both are reviewed** |

Sources: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) ·
[App Review information](https://developer.apple.com/help/app-store-connect/reference/app-review-information) ·
[Play: app access](https://support.google.com/googleplay/android-developer/answer/15748846) ·
[Unlisted app distribution](https://developer.apple.com/support/unlisted-app-distribution) ·
[Play: private apps](https://support.google.com/work/android/answer/9495634).
How others handle passwordless sign-in for review: a per-account fixed code scoped to one account
([Descope](https://docs.descope.com/test-users/static-otp-guide)), a password for the review account
([Clerk](https://clerk.com/docs/ios/guides/development/deployment/app-review),
[Auth0](https://support.auth0.com/center/s/article/Is-it-Possible-to-Add-a-Passwordless-Demo-User-for-an-Apple-App-Store-Review),
[Authgear](https://docs.authgear.com/strategies/passwordless-demo-user-for-apple-app-review)). For an app that needs live
work (a merchant or driver app), the common practice is a demo login with **work already assigned to it**
([example](https://deonde.co/blog/publish-food-delivery-app-google-play-app-store/)).

## Are the two apps reviewed together?

**No.** Each app is a separate record, a separate submission and a separate reviewer, often days apart, in each
store. Four reviews for the first release (2 apps × 2 stores), and every update is reviewed again. Reviewers don't
install the companion app and don't coordinate. What follows from that:

1. **Each app's review stands alone.** The driver reviewer will never place a customer order to create work, and the
   customer reviewer will never see a driver deliver. Whatever each needs must already be there.
2. **Reviews overlap on the same production database.** Apple and Google may review the driver app at the same time.
   One shared review account means one reviewer finishes the other's work. **One review account per app per store.**
3. **It must reset by itself.** Every update is a new review. Demo work made by hand before each submission will be
   forgotten once; it has to regenerate on its own.
4. **Reviewers are not in Australia and not on Melbourne's clock.** A US afternoon is Melbourne's early morning: no
   delivery window is open today, and no real round has opened (a round opens at its run time less
   `planning_lead_min`, 45 by default; before that the driver service answers 409 `round_not_open`). Demo work must be
   open **at any hour**.
5. **The reviewer's own address is outside coverage.** Typing a US address gets the refusal sentence. The demo
   customer needs a saved address on the postcode list.

## The customer app

What already works: browsing without signing in (Apple 5.1.1); **email + password** sign-in (`SignInPassword`), so a
demo account needs no emailed code; account deletion (122).

The problem is **paying**. Production uses Stripe live keys; a reviewer has no real card for Effy and test cards
don't work in live mode. And a real paid order would go to a real shop and a real driver.

**Proposal**

- Two demo customers (Apple, Google), each with a **password**, a saved Melbourne address on the list, and
  **a points balance** large enough for a basket. Points already pay a whole order with no card
  (`checkout/service.ts`: "Points cover everything: no provider, no intent, no card"). The notes say: "Pay with your
  points; no card is needed."
- **A review order never reaches a shop or a driver.** Orders by a review account are marked as such, are never
  released to fulfilment, never counted in insights or sales, and are cancelled with the points returned after a set
  time. The customer app shows them like any other order.
- **Order history to look at**: past orders in several states (delivered, on its way, cancelled with a refund), so
  tracking and receipts can be reviewed without waiting.
- The points balance is topped up automatically, so it never runs out between reviews.
- Deletion: the notes already ask the reviewer to register a throwaway account (review-notes.md).

## The driver app

Today a reviewer **cannot sign in at all**: drivers sign in with an emailed code, and the PIN (124) works only on a
phone Effy registered. Google's rule asks for exactly what is missing: reusable credentials that bypass the code.

**Proposal: review drivers**

- **Sign-in:** one review driver per store, whose sign-in accepts a **fixed six-digit code** kept in SSM. It is checked
  in the same custom challenge as every code (124 already lets that challenge accept something other than the emailed
  code). It works **only while back-office has review access switched on** (with an end date), only for those two
  accounts, and every use is recorded. ⚠ Principle IV says internal sign-in codes are single-use: this needs a
  **constitution amendment**, worded as narrowly as 124's.
- **Sealed off from real work:** a review driver is cleared only for a **demo area** whose work comes from a **demo
  shop** to **demo customers**. It never sees a real customer's name or address, and real drivers never see demo work.
  Back-office shows demo work labelled as review work, or not at all.
- **Work that is always open:** a scheduled job keeps a **collection run and a delivery round assigned and open** to
  each review driver at any hour, with a few parcels (one chilled, one with two bags). When the reviewer finishes,
  a new set appears a few minutes later. The run and round are built by the same writers as real work, so the
  reviewer sees the real app.
- **Scanning without labels:** the reviewer has no printed labels. The app already lets a driver type a code or tick a
  package; the notes list the demo codes.
- **The PIN and Effy phones (124):** these only appear on a registered phone, so under 2.3.1 they must be described
  in the notes. Optionally, give the reviewer a registration code so they can see the PIN screen on their device.
- **Help:** the handbook link, the dispatch number and the hub desk number must be real, or a reviewer reads the app as
  unfinished (today they are fictional numbers and an `example.com` link).

## Distribution of the driver app

Unlisted (App Store) and a closed track (Play) stay right, already decided in
[distribution-plan.md](./distribution-plan.md). A Custom App through Apple Business Manager suits company-owned phones
under MDM, but drivers may also use their own phones, and Apple reports a custom app can't later become unlisted. Every
route is reviewed the same way, so none of this avoids the work above.

## What has to be decided

1. A fixed code for two review driver accounts, switched on only during review (a constitution amendment).
2. Review orders: let a reviewer place a real order paid with points that never reaches a shop, or ask them to stop
   at checkout. Recommended: let them place it, because a stuck checkout invites a rejection.
3. The review accounts' email addresses. Only `workspace-admin@` and `hello@` are approved; plus-addresses on `hello@`
   (`hello+review-apple@…`) count as new addresses and need your yes.
4. Where demo work lives: a demo shop and demo postcodes in production that no real customer can order to.

### Decided (2026-12-09, the operator)

1. **Yes** - a fixed six-digit code for two review driver accounts (one per store), working only while back-office's review
   access is on, with an end date; a narrow constitution amendment.
2. **Let them order** - a review customer places a real order paid with points; it never reaches a shop or a driver and is
   cancelled with the points returned.
3. **Yes** - plus-addresses on `hello@`: `hello+review-apple@`, `hello+review-google@` (customers), `hello+driver-apple@`,
   `hello+driver-google@` (drivers). Approved for these four review accounts only.
4. **A demo shop and a demo postcode in production** that no real customer can order to; review drivers see only that work,
   real drivers never see it.

## What it costs to build (rough)

| Part | Where |
|---|---|
| Review flag on customer and driver accounts; review access switch with an end date, in back-office | migration, `admin`, back-office |
| Fixed-code sign-in for review drivers | `auth` (custom challenge), SSM, constitution |
| Review orders: kept from fulfilment and reports, cancelled and refunded in points | `commerce`, `orders`, `shop`, insights readers |
| Demo shop, area, customers, products hidden from the storefront | seed + one hiding rule |
| Demo work generator, open at any hour | a scheduled function beside the 5-minute pass |
| Demo customers' history and points top-up | the same job |
| Review notes and App access text for both apps | this folder |
