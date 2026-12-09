# Contract: words

## `@effy/shared-types/review-access.ts`

```ts
export const REVIEW_ACCOUNTS = [
  { slot: "apple-customer",  address: "hello+review-apple@effyshopping.com",  audience: "customer", store: "apple"  },
  { slot: "google-customer", address: "hello+review-google@effyshopping.com", audience: "customer", store: "google" },
  { slot: "apple-driver",    address: "hello+driver-apple@effyshopping.com",  audience: "driver",   store: "apple"  },
  { slot: "google-driver",   address: "hello+driver-google@effyshopping.com", audience: "driver",   store: "google" },
] as const

export const REVIEW_POINTS_TARGET = 100_000
export const REVIEW_ORDER_HOURS = 24
export const REVIEW_ACCESS_MAX_DAYS = 30
export const REVIEW_DEMO_IDLE_HOURS = 12
export const REVIEW_DEMO_PHOTO_DAYS = 7

export const REVIEW_POINTS_ONLY_SENTENCE =
  "This account pays with points only, and the basket costs more than its points. Remove some items to continue."
```

No Kotlin twin: neither app learns that review accounts exist.

## Demo content (shown to reviewers)

- Demo shop name: **"Effy Demo Pantry"**; address: the hub's suburb, "Demo store".
- Demo recipients: **"Demo recipient 1"**, **"Demo recipient 2"**, **"Demo recipient 3"**, at "1 Demo Street", "2 Demo
  Street", "3 Demo Street", with the demo postcode. Delivery note on one: "Leave at the door."
- History orders and demo parcels use the demo shop's products (seeded: about eight everyday items, one chilled).

## Back-office (Settings › Review access)

| Where | Words |
|---|---|
| Settings index row | **Review access** - "Sign-in for App Store and Google Play reviewers, and the demo work they see." |
| Status, off | "Off. Store reviewers can't sign in to the driver app." · button **Turn on…** |
| Status, on | "On until {date}. Store reviewers can sign in." · buttons **Change end date…**, **Turn off** |
| Warning (≤ 3 days) | "Review access ends {in N days / tomorrow / today}. Extend it if a review is still open." |
| Turn on dialog | Title "Turn on review access" · "Ends on" (date, at most 30 days ahead) · "Review drivers can sign in with their code until the end of that day. Demo work is made for them while it is on." · **Turn on** |
| Turn off dialog | "Turn off review access?" · "Review drivers are signed out at once and can't sign in again until it is turned back on." · **Turn off** |
| Accounts table | columns: Account · Store · Address · Ready · (actions) |
| Ready column | "Ready" or the first missing check: "No account at this address" · "Not marked" · "Closing" · "No saved demo address" · "Points low" · "No code" · "No demo work yet" |
| Actions | **Mark** · **Unmark…** · **Set code…** / **Replace code…** · **Reset demo work** / **Reset history** |
| Set code dialog | "Code for {store} review driver" · the six digits, large, with **Copy** · "This is the only time the code is shown. Paste it into {App Store Connect / Play Console} now. Replacing it later signs this account out." · **Done** |
| Unmark dialog | "Unmark {address}?" · "It becomes an ordinary account. A driver's code stops working and its demo work is removed." |
| Sign-ins section | "Code sign-ins" · columns When · Account · empty "No sign-ins with a review code yet." |
| Orders section | "Review orders" · columns Order · Account · Placed · Total · State ("Placed - cancels {time}" / "Cancelled, points returned") · empty "No review orders yet." |
| Labels elsewhere | Customer and driver lists: badge **Review account**. Shops list: badge **Demo - hidden** |

Live kind: `reviewers` (back-office only).

Tour `RA` (107), words in `apps/back-office/src/features/tours/tours.ts` and `specs/107-backoffice-guided-tours/spec.md`:
1. "Store reviewers use four accounts: a customer and a driver for each store." (accounts table)
2. "Turn review access on before you submit a driver app build, with an end date after the review." (status)
3. "A driver's code is shown once. Paste it into the store's sign-in fields." (Set code)
4. "Every sign-in with a code is listed here." (sign-ins)
Roles: all; step 3 `roles: ["admin"]`.

## Log lines (activity drawer)

"{name} turned review access on until {date}" · "{name} changed the end to {date}" · "{name} turned review access off" ·
"Review access ended on {date}" · "{name} marked {address}" · "{name} unmarked {address}" · "{name} set a new code for
{address}" · "{name} reset the demo work for {address}" · "{name} reset the history for {address}".
