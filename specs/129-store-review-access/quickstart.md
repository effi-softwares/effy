# Quickstart: Store Reviewer Access

How to deploy, set up and prove the feature in dev. Every `make` step that touches AWS or a database is the operator's.

## Prerequisites

- Constitution **v4.4.0 approved** (plan, Constitution Check). Nothing is built before.
- Dev up to date (124 deployed: the auth trigger has ticket mode).
- The four mailboxes reach the `hello@` inbox (send a test to `hello+review-apple@effyshopping.com`).

## Deploy order

1. `make db-up ENV=dev` - the migration (data-model.md).
2. `make apply ENV=dev` - alarms; the `fleet-review` role's grants (OTP table, HMAC secret, driver pool sign-out,
   payment secret).
3. `make edge-deploy SERVICE=auth ENV=dev` - review mode in the triggers (absent grants change nothing).
4. `make edge-deploy SERVICE=driver ENV=dev` - review drivers refused while access is off.
5. `make edge-deploy SERVICE=fleet ENV=dev` - the planner ignores the demo shop and review drivers.
6. `make edge-deploy SERVICE=commerce`, `customer`, `orders`, `shop`, `admin`, `admin-messages`, `notifications`
   (the predicates; review checkout and finalize; 122's purge).
7. `make edge-deploy SERVICE=fleet-review ENV=dev` - the routes and the upkeep.
8. Back-office (pushed to `dev`, Amplify).
9. `make review-seed ENV=dev POSTCODE=<four digits>` - demo shop, products, postcode.

`auth` before `fleet-review`: a grant written before the trigger knows it would be ignored, and the driver would be
emailed a code. `fleet` before `fleet-review`: the planner must ignore the demo shop before demo packages exist.

## Set up the accounts (as the operator would in production)

1. Back-office › Fleet › Drivers › Add: "Review driver (Apple)" at `hello+driver-apple@effyshopping.com`; the same for
   Google. No clearances.
2. Customer app: Join with `hello+review-apple@effyshopping.com` (the code arrives in `hello@`), set a password. Same for
   Google.
3. Settings › Review access: **Mark** all four. Rows show what is missing.
4. **Set code…** on each driver; copy the code.
5. **Turn on…** with an end date a week away. Within 5 minutes every row is **Ready**.
6. PostHog: add the four accounts' subs to "Filter out internal and test users" (research R15).

## Prove it

| # | Do | Expect |
|---|---|---|
| 1 | Driver app on a phone never registered: Apple driver address, then the code | Signed in; Settings › Review access › Code sign-ins lists it. No email arrives |
| 2 | Same with a wrong code three times | Refused like a wrong emailed code |
| 3 | Today at any hour | A collection run at "Effy Demo Pantry", open, and a delivery round after it |
| 4 | Work the run: hand over each parcel by typed code or by hand, check in, load, deliver two, fail one and return it | Real steps; the delivery round appears within a minute of the last pickup; a new set within a minute or two of finishing |
| 5 | As a real driver cleared everywhere, check Today; back-office Dispatch, Hub, Orders, Exceptions, Overview | No demo parcel anywhere |
| 6 | Customer app as the Apple review customer: Orders | Delivered, Scheduled and Cancelled orders; no demo-work order |
| 7 | Buy two items, window on a later day, turn on points, Pay | Placed with points, no card; Orders shows it "Confirmed" |
| 8 | Back-office: the item's shop queue, stock, the window's room, Orders list, Reports, shop Insights | Unchanged; the order appears only under Review access › Review orders |
| 9 | Basket larger than the points | 409 with the points-only sentence; nothing placed |
| 10 | Guest or a real customer enters an address with the demo postcode | The one refusal sentence |
| 11 | Wait 24 h (or set `placed_at` back in a dev database) | Cancelled with points returned |
| 12 | Replace the Apple driver's code | The signed-in reviewer is signed out at the next request; the old code fails |
| 13 | Turn review access off | Signed-in review drivers signed out at once; the code fails; no new demo work |
| 14 | Set the end date to today and wait past midnight | Off by itself; the log says "ended" |
| 15 | `pnpm --filter @effy/edge-api test` (incl. `review.guard`, `review.container`, `review-addresses.guard`), back-office tests, `node scripts/check-review-texts.mjs`, `gateway-capacity.contract.test.ts` | Green |

## Production (later, before the first submission)

`make review-seed ENV=prod POSTCODE=…`, then the account set-up above, then the store texts from
`docs/store-submission/review/` into each store's form, with the password or code in its credential fields only.
