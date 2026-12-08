# Pilot readiness: what we need before the trial

Reviewed 2026-11-29 against the code, specs, gap registers and backlogs. Store publishing and the production
environment are out of scope. Items are in order, simplest first.

**Type**
- **Back-office setting**: changed by staff in back-office. No code, no deploy.
- **Config change**: a value in a file or build setting, set by the operator. No new code.
- **Development**: code to write, then migrate, deploy and walk.
- **Operator step**: deploy and verification work done by the operator.

| # | Item | Type |
|---|---|---|
| 1 | Phone number required for delivery | Development ✅ built 2026-11-29 |
| 2 | Driver app help contacts | Config change ⚠ dummy values set 2026-11-30 |
| 3 | Refrigerated vans marked | Back-office setting |
| 4 | Collection run capacity | Back-office setting |
| 5 | Window limits match the drivers | Back-office setting |
| 6 | Daily vehicle check on or off | Back-office setting |
| 7 | Postcode distances and postcode data | Back-office setting + Config change |
| 8 | Heaviest weight band and courier delivery | Back-office setting |
| 9 | Legal identifiers and consent wording | Config change |
| 10 | Licence expiry on Effy's clock | Development ✅ built 2026-11-30 |
| 11 | Delivery photo actually uploaded | Development ✅ built 2026-11-30 |
| 12 | Hub address for drivers | Development ✅ built 2026-11-30 |
| 13 | One "packed" message per order | Development ✅ built 2026-11-30 |
| 14 | "Out for delivery" by email | Development ✅ built 2026-11-30 |
| 15 | Unfulfilled shop part no longer freezes the order | Development ✅ built 2026-11-30 |
| 16 | "Delivery attempt failed" status | Development ✅ built 2026-11-30 |
| 17 | Real product weights | Development ✅ built 2026-11-30 |
| 18 | Vehicle paperwork checked before work | Development ✅ built 2026-11-30 |
| 19 | Customer told about refunds | Development ✅ built 2026-11-30 |
| 20 | Customer told about cancellations and unavailable items | Development ✅ built 2026-11-30 |
| 21 | Customer told about a failed delivery | Development ✅ built 2026-11-30 |
| 22 | Customer told about a late delivery | Development ✅ built 2026-11-30 |
| 23 | Delivery proof in back-office | Development ✅ built 2026-11-30 |
| 24 | Delivery photo for the customer | Development ✅ built 2026-11-30 |
| 25 | Staff can correct a paid order's address | Development ✅ built 2026-11-30 |
| 26 | Evidence on a failed drop | Development ✅ built 2026-11-30 |
| 27 | Driver hours report | Development ✅ built 2026-11-30 |
| 28 | Money exports | Development ✅ built 2026-11-30 |
| 29 | A shop can pause or close for a day | Development ✅ built 2026-11-30 |
| 30 | Drops ordered by location | Development ⏸ skipped for the pilot |
| 31 | Orders shared between drivers by area | Development ⏸ skipped for the pilot |
| 32 | A real decision for failed deliveries | Development ✅ built 2026-11-30 |
| 33 | Everything built is deployed to dev | Operator step |
| 34 | Full end-to-end walk | Operator step |

---

## 1. Phone number required for delivery: Development

**What we need:** A phone number is required on every delivery address, and checkout refuses an address without one.

**Why:** The phone is optional today (`apis/edge-api/customer/src/addresses/service.ts:72`). The driver's Call button only
appears when there is a number, so a driver at a locked gate has no way to reach the customer.

**Where:** customer address service, checkout, and the address forms on customer-web and the customer app.

**Status: ✅ built 2026-11-29, not deployed.** One rule, `packages/shared-types/src/address-phone.ts` (Kotlin twin
`AddressPhone.kt`, both pinned to `address-phone.fixtures.json`). The address service refuses a missing or invalid
phone on create, and refuses emptying it on update. Checkout's intent refuses a delivery address without one (422
`phone_required`); a billing address needs none. On the website and in the app the phone field is required. A saved
address without a phone says so, and checkout shows "Add phone number" and keeps Pay disabled until it is added. Deploy
customer-web and the customer app first, then `SERVICE=customer` and `SERVICE=commerce`: the new clients work against
the old services, but not the other way round.

## 2. Driver app help contacts: Config change

**What we need:** `DISPATCH_PHONE` and `HUB_DESK_PHONE` filled in (the handbook is now the website's
`/driver-handbook`, found through the required `WEB_SITE_HOST`), in
`apps/driver-mobile/secrets.properties`, before building the pilot driver app.

**Why:** They are fixed into the app at build time. If they are empty, the "Call dispatch" button and the Help screen
contacts don't appear.

**Status (2026-11-30):** ⚠ dummy values are in the local `secrets.properties` (git-ignored): dispatch `0491 570 156`, hub
desk `03 5550 0123` (ACMA's reserved fictitious numbers, which reach nobody) and `https://example.com/effy-driver-handbook`.
The buttons now appear; replace all three with the real ones and rebuild (`make dm-apk`) before the pilot.

## 3. Refrigerated vans marked: Back-office setting

**What we need:** Every pilot vehicle that can carry chilled or frozen goods marked as such (Vehicles › vehicle ›
"Can carry chilled" / "Can carry frozen").

**Why:** The planner gives chilled or frozen parcels only to vehicles marked this way. If no van is marked, almost every
grocery order is left unassigned, with "no refrigeration" as the reason.

## 4. Collection run capacity: Back-office setting

**What we need:** "Planning lead" and "Per-stop allowance" (Delivery › Driver work) set so one driver can collect from as
many shops as a run needs.

**Why:** A collection round opens `planning lead` minutes before its run, and each shop costs `per-stop allowance`
minutes. With the defaults (45 and 12), a driver can take only 3 shops per run. A 4th shop gets "cannot meet deadline",
slips to the next run, and may miss its window. The lasting fix is a separate allowance for collection (development).
For the pilot, tune these two values.

## 5. Window limits match the drivers: Back-office setting

**What we need:** Each delivery window's limit (Delivery › Delivery days › windows) set to what the drivers on duty can
really deliver.

**Why:** Checkout keeps selling a window up to its limit whether or not any driver is rostered. Nothing links the
limit to driver numbers.

## 6. Daily vehicle check on or off: Back-office setting

**What we need:** A decision on whether drivers must do the daily vehicle check, then the switch set to match
(Delivery › Driver work › "Vehicle check required").

**Why:** It is off by default. When it is on, a driver who hasn't done today's check gets no work.

## 7. Postcode distances and postcode data: Back-office setting + Config change

**What we need:**
- Every pilot postcode on the coverage list with a sensible distance (Delivery › Coverage). *(Back-office setting)*
- The full Australian postcode reference data (`public.locality`) loaded on dev, not the 18-row sample. *(Config change,
  operator data load)*

**Why:** The fee's distance band comes from the postcode's own distance, so everyone in one postcode pays the same. The
courier check and the computed distances depend on the reference data. With the sample loaded, answers for most
postcodes are wrong.

## 8. Heaviest weight band and courier delivery: Back-office setting

**What we need:**
- The heaviest weight band on the Effy and courier price plans priced to cover a full van (Delivery › Pricing).
- Courier delivery switched off for the pilot, unless staff will book couriers and enter tracking by hand.

**Why:** A basket heavier than the top band is charged the top band's price, never refused. Courier delivery works but
is fully manual: no carrier booking and no tracking feed.

## 9. Legal identifiers and consent wording: Config change

**What we need:**
- The legal entity name, ABN, registered address and governing state filled in
  `packages/legal-content/src/identifiers.json`. They are placeholders today: `[LEGAL_ENTITY_NAME]`, `[ABN]`, and so on.
- The legal documents reviewed and taken out of draft, then published to the apps: `make legal-docs ENV=prod` (128). It
  refuses an unfilled gap; after it, a production wording change needs a new version or effective date.
- The draft consent wordings approved: 111, 115, and 123's `marketing-2026-12`.
- The 180-day delivery photo retention approved.

**Why:** The pilot takes real customers' money. The terms, privacy policy and tax invoices must name a real business.

## 10. Licence expiry on Effy's clock: Development

**What we need:** The driver licence expiry check uses the end of the day on Effy's clock (`OPERATING_TZ`), not UTC.

**Why:** `apis/edge-api/shared/src/lib/driver-eligibility.ts` takes the end of the expiry day in UTC. In Melbourne that
lets an expired licence keep getting work until about 11am the next day.

**Status: ✅ built 2026-11-30, not deployed.** The check now compares the expiry date with today's date on Effy's clock
(the same rule as the drivers list and readiness SQL), and the planner reads the date as text, so the process's own
time zone can't move it by a day. Deploy: `make edge-deploy ENV=dev SERVICE=fleet`. Nothing else, no migration.

## 11. Delivery photo actually uploaded: Development

**What we need:** Before a drop is marked delivered, the server checks that the photo reference is under that drop's
`proof/<dropId>/` prefix and that the file exists.

**Why:** Today any non-empty reference is accepted (`apis/edge-api/driver/src/proof/service.ts:78`). A drop can be
"delivered with proof" with no photo stored.

**Status: ✅ built 2026-11-30, not deployed.** The proof route now refuses a reference that isn't exactly this drop's
upload slot (`proof/<dropId>/<token>.<jpg|png|webp>`, `isProofKeyFor`), then asks storage whether the file is there and
not empty (`storedObject`). The driver hears "That photo didn't finish uploading. Take it again." The driver role still
can't list the bucket (a guard keeps it that way), so S3's 403 for a missing file counts as "not there". No app change:
the app already uploads before it submits and shows the server's sentence. Deploy: `make edge-deploy ENV=dev SERVICE=driver`.

## 12. Hub address for drivers: Development

**What we need:** A street address on the hub (back-office › Hub already holds latitude and longitude), sent to the
driver app, plus a "Navigate to hub" action for return trips and check-in.

**Why:** The driver service sends only the fixed label `"Effy Hub"` (`apis/edge-api/driver/src/driver/service.ts:9`), so
the app cannot give directions to the hub.

**Status: ✅ built 2026-11-30, not deployed.** Correction to the above: "Navigate to the hub" already existed, but only
through the run map, which is left out when a run has fewer than two known places, so the button could silently vanish.
Now:
- Back-office › Settings › Hub and runs has a **Street address** field (new column `delivery_settings.hub_address`,
  ≤ 200 characters, blank = not set, audited).
- The driver's profile (`GET /driver/v1/me`) carries `hubAddress` and `hubPoint`. The app shows the address on Account,
  on hub check-in, on Return to hub and on Today's return step, and every "Navigate to the hub" button goes to the
  hub's point (else its address) whether or not the run map is there.

Deploy in order: `make db-up ENV=dev` (migration `20261202090000_hub_address.sql`), then `SERVICE=admin`, then
`SERVICE=driver`, then push for back-office, then a new driver app build (`make dm-apk`). Then type the hub's address
on the Hub and runs page.

## 13. One "packed" message per order: Development

**What we need:** "Your order is packed" sent once per order, when the last shop's part is packed. Not once per shop.

**Why:** It is sent once per shop part (`apis/edge-api/shop/src/fulfillments/repository.ts:343-358`). A two-shop order
pushes it twice, which shows the customer that more than one supplier filled the order. That breaks a core product
rule.

**Status: ✅ built 2026-11-30, not deployed.** `notifyPackedWhenLast` (shop fulfilments repository) sends it once per
order: when no part is still being prepared and at least one was packed. A part that can't be filled no longer holds it
back, and an order with nothing packed is never "packed". Two shops finishing at the same moment are serialised by a
per-order lock (proven: the concurrent test fails without it), and the message is keyed to the order, so it can't go
twice. Deploy: `make edge-deploy ENV=dev SERVICE=shop`. No migration, no app or web change.

## 14. "Out for delivery" by email: Development

**What we need:** "Out for delivery" sent by email as well as push, with a template in `packages/email-kit`.

**Why:** It is push only (`apis/edge-api/driver/src/work/load.ts:136`). A website-only customer gets the confirmation,
then nothing until "delivered".

**Status: ✅ built 2026-11-30, not deployed.** New email `order-out-for-delivery` (email-kit: template, text part,
fixture, catalogue entry, tests): the order number, "Arriving: Today, 4 pm – 6 pm" for an order sold a time (just
"Today" for a day-only or as-soon-as-possible order, which was never told hours), a "keep your phone nearby" line and a
link to the order. Nothing about shops, parcels or the driver. The van load now notifies by push and email, still once
per order. The customer's "Order updates" email choice is respected. Deploy: `make edge-deploy ENV=dev
SERVICE=notifications` first (so the worker can render it), then `SERVICE=driver`. No migration.

## 15. Unfulfilled shop part no longer freezes the order: Development

**What we need:**
- The customer's order status treats `unfulfillable` and `withdrawn` shop parts as finished: it ignores them, or shows
  them as not supplied.
- The "is this order complete" check skips them, so "delivered" is still sent for the rest.

**Why:** In `apis/edge-api/shared/src/lib/order-completion.ts` those states count as the lowest step. One unfulfillable
part pins the whole order at "Confirmed" forever. And because completion needs an arrival for every part, the customer
is never told it was delivered.

**Status: ✅ built 2026-11-30, not deployed.** One list, `NOT_COMING` (`unfulfillable`, `withdrawn`), in
`order-completion.ts`:
- `stageFor` leaves those parts out (nothing left coming = "Confirmed"), so the order moves on with the rest.
- "Delivered" is sent when every part still coming has arrived and at least one did. That includes the moment a shop
  gives up on the last outstanding part (shop transition to `unfulfillable`).
- The customer's order page lists every item of a part that couldn't be supplied, in full, under "not supplied". Also
  fixed: items a packed part was short of no longer vanish from that list once it's delivered.
- The customer's page refreshes live when a part becomes unfulfillable, even if the order's word doesn't change.

Not covered: the customer app doesn't show the "not supplied" list at all (only the website does). Deploy:
`SERVICE=commerce`, `shop`, `driver`, `orders` (any order). No migration.

## 16. "Delivery attempt failed" status: Development

**What we need:** A customer order status for a failed attempt, plus "scheduled / at the hub" for a parcel waiting at
the hub. Defined once in shared-types with Kotlin twins, and used by the website, the app and back-office.

**Why:** Today the statuses are Confirmed · Packing · On the way · Delivered. A parcel sitting at the hub, or one whose
delivery failed, says "On the way".

**Status: ✅ built 2026-11-30, not deployed.**
- **Words:** in `packages/shared-types/src/order-stage.ts` (fixture `order-stage.fixtures.json`, app twin
  `OrderStageWords.kt`): Confirmed · Being packed · **Scheduled** ("Packed and waiting for its delivery time") · On the
  way · Delivered, plus **Delivery attempt failed** ("We couldn't deliver it. We'll be in touch to arrange another
  time."), drawn where "On the way" is.
- **Rule:** the server works the word out from where each package really is (`orderStages` in `@effy/edge-shared`
  status: hub check-in, the van, a failed attempt, the courier). It's used for the customer's list and order page and
  for back-office's preview. A failed attempt on any package is what the order says.
- **Live:** the customer's page now refreshes at hub check-in, at loading and at a failed drop.
- **Deploy:** `SERVICE=commerce`, `orders`, `driver`; push (website and back-office); a new customer app build.
  ⚠ An app installed before this can't read the two new words, so its order page fails to load for those orders.
  Rebuild the app for the pilot.

## 17. Real product weights: Development

**What we need:** A real weight required when a product is approved, or at least a list in back-office and in the shop
console of products still on the default weight.

**Why:** `product_variant.weight_grams` defaults to 500 g. A shop that never sets weights gets every item counted as
500 g, which makes both the fee's weight band and the van payload check wrong.

**Status: ✅ built 2026-11-30, not migrated or deployed.** A size on sale whose weight was never given
(`weight_is_assumed`) is now a missing required detail named "Weight" (migration `20261202110000_weight_required.sql`
replaces `product_missing_required`). With nothing else changed: a shop can't submit it, Effy can't approve it (Effy's own
drafts and imports wait for a weight too), and the shop's and back-office's **Missing details** lists show every product
on sale still on 500 g. Those stay on sale. Deploy: `make db-up ENV=dev`, then `SERVICE=catalog`. The other services
read the same function and need nothing. One catalogue list test (`products/list.container.test.ts`, "a page past the
end") fails on the current code too; it isn't from this change.

## 18. Vehicle paperwork checked before work: Development

**What we need:** The planner refuses a vehicle whose registration, insurance or roadworthy has expired (dates on Effy's
clock), with a reason shown to dispatch.

**Why:** The dates are recorded on each vehicle (`apis/edge-api/fleet/src/vehicles`), but `eligibilityReasons` never
reads them. An unregistered or uninsured van still gets work.

**Status: ✅ built 2026-11-30, not deployed.** New reason `vehicle_papers_expired` ("Vehicle registration, insurance or
roadworthy expired - update it on Vehicles"): any of the three dates before today on Effy's clock; a date not recorded
is not a reason. Migration `20261202100000_exclusion_reasons.sql` also adds `vehicle_check_due` / `vehicle_unsafe` to
the database's list. ⚠ They were missing, so switching the daily vehicle check on (item 6) would have made every
planning pass fail. Deploy: `make db-up ENV=dev`, then `SERVICE=fleet`, then back-office.

## 19. Customer told about refunds: Development

**What we need:** A push and an email whenever a refund is issued, saying how much, for what, and when it will reach
their card. Plus a refund email template.

**Why:** Refunds tell the customer nothing. `apis/edge-api/shared/src/payments/refunds/service.ts` never calls `notify`,
and there is no `order-refunded` template.

## 20. Customer told about cancellations and unavailable items: Development

**What we need:** A push and an email when staff or a shop cancel an order, and when items turn out to be unavailable.
Each names what was affected and what refund follows.

**Why:** No notification type exists for either (see the list in
`db/migrations/20261201090000_driver_notifications.sql`). The customer only finds out by opening the order.

## 21. Customer told about a failed delivery: Development

**What we need:** A push and an email when a delivery attempt fails, saying why, and that Effy will be in touch or
they can choose a new window.

**Why:** The driver records the failure, but nothing reaches the customer. They are left waiting.

## 22. Customer told about a late delivery: Development

**What we need:** A message when an order's parcel will miss its window: for example it missed its collection run, or
was planned past the window's end.

**Why:** The planner already knows (`collectLate`, late windows planned against the end of the day), but the customer
isn't told. A courier order has a lateness check (`courier-late-sweep`). Effy windows have none.

**Status of 19-22: ✅ built 2026-11-30, not migrated or deployed.** Five new customer notifications, push and email,
under "Order updates" (migration `20261202120000_customer_order_notices.sql`; senders in
`@effy/edge-shared/notifications` `customer-notices.ts`; five email-kit templates; the worker renders each from the
records). The banners carry no amount, item or reason; the emails do.
- **19 refund** (`order_refunded`): when a refund is issued (card, points or both), saying how much, what for and when it
  arrives. A cancellation's refund isn't told twice.
- **20 cancelled** (`order_cancelled`): once per order, with the refund. **Unavailable** (`order_items_unavailable`):
  when a part is packed short or can't be supplied, listing the items; told again only when the list grows.
- **21 failed delivery** (`order_delivery_failed`): at the driver's failed attempt, with the reason in plain words
  (never the driver's note), and "we'll be in touch".
- **22 running late** (`order_running_late`): once per order, sold a time only. It goes when its window's collection run
  went without it, or its window ended with it not delivered.

Deploy: `make db-up ENV=dev`, then `SERVICE=notifications` first (templates), then `shared`-using services:
`commerce`, `orders` (refunds and cancellations live in both), `shop`, `driver`, `fleet`. Two status tests (`consignment`
P6, orders `status` S4) fail on the current code too: they expect " - " where the status words say "—".

## 23. Delivery proof in back-office: Development

**What we need:** The back-office order page shows each package's delivery photo or signature (through a presigned
link), with the method, time and driver.

**Why:** Nothing reads the photos drivers upload. The order page only says "By an Effy driver, with proof"
(`apps/back-office/src/features/orders/components/PackageRows.tsx:216`). Support can't answer "I never got it". The
client asked for this (PRD R6).

## 24. Delivery photo for the customer: Development

**What we need:** The customer's order page, on the website and in the app, shows the delivery photo once delivered.
The "delivered" email links to it.

**Why:** Standard practice for leave-at-door delivery, and it answers most "where is my order" questions before they
reach support.

**Status of 23-24: ✅ built 2026-11-30, not deployed.**
- **23:** back-office's order page shows each package's proof under its arrival: method, driver, time, the driver's note
  and the picture, through a short-lived signed link. The `orders` stack can now read `proof/*`.
- **24:** the customer's order page shows the door photo ("Where we left it") on the website and in the app. Commerce
  signs a link for it: its only storage access, read-only `proof/*`, with the guards narrowed to exactly that. The
  "Delivered" email links to it (`#delivery-photo`) when one exists. Signatures aren't shown to customers, and nothing
  names the driver.

Deploy: `SERVICE=orders`, `commerce`, `notifications`; push (website, back-office); a new customer app build.

## 25. Staff can correct a paid order's address: Development

**What we need:** A back-office action to change a paid order's address, phone and delivery instructions until it is
out for delivery. It re-checks coverage, and is audited.

**Why:** Checkout is the only thing that writes `delivery_address`. A typo in the address means a certain failed
delivery, and nobody can fix it.

**Status of 25: ✅ built 2026-11-30, not migrated or deployed.** Back-office › order › More › **Correct address…**:
recipient, phone, street, suburb, state, postcode, hand-over and note, plus a required reason. New route `PUT
/orders/v1/orders/{orderId}/delivery-details` (admin/manager; staff gateway +1).
- **Refuses:** an unpaid order; one already out for delivery, delivered or handed to the courier; an Effy order moved
  to a postcode Effy doesn't deliver (send it by courier first); a phone a driver can't call.
- **Keeps:** the change in a new append-only table, `order_delivery_details_change` (migration
  `20261202130000_order_delivery_details_change.sql`). It's shown in the order's activity drawer and deleted when the
  customer's account is erased.
- **Updates:** drivers, the customer's page and back-office re-read; drivers read the address live from the order.
- **Not handled:** labels already printed keep the old address (the dialog says to reprint), and a postcode change
  doesn't re-price the delivery fee.

Deploy: `make db-up ENV=dev`, `SERVICE=orders`, `customer` (erasure), push (back-office).

## 26. Evidence on a failed drop: Development

**What we need:** An optional photo and an "I called the customer" tick on the driver's Can't-deliver screen, stored
with the failure and shown on Exceptions.

**Why:** A failure is a reason and a note only (`DropFailRequest`). There's nothing to show when a customer says "I was
home".

**Status of 26: ✅ built 2026-11-30, not migrated or deployed.**
- **Driver app:** the Can't-deliver screen has "I called <name>" (ticked by itself when the driver taps Call) and
  "Add a photo of the door (optional)", using the proof camera.
- **Server:** the photo goes to the drop's proof slot and is held to item 11's rule. With no signal, the failure is
  still recorded, without the photo. Migration `20261202140000_failed_drop_evidence.sql` adds `media_key` and
  `called_customer`.
- **Exceptions:** shows "Called the customer" and a "Photo of the door" signed link. The `fleet` stack gains read-only
  `proof/*`, with its guard narrowed to exactly that.

Deploy: `make db-up ENV=dev`, `SERVICE=driver`, `fleet`, push (back-office), a new driver app build.

## 27. Driver hours report: Development

**What we need:** A back-office report of duty time per driver per day and per period, from duty sessions, with a CSV
export.

**Why:** Drivers are employees and must be paid for hours worked. Duty sessions are recorded, but back-office can only
see who is on duty now.

## 28. Money exports: Development

**What we need:** CSV exports in back-office for:
- orders and sales by day
- refunds
- points used
- what each shop is owed for a period, at shop prices, less shortfalls

**Why:** Back-office's only report is hand-overs, and console lists have no export. Paying suppliers and reconciling
Stripe can't be done from the platform today.

**Status of 27-28: ✅ built 2026-11-30, not deployed.** New back-office page **Orders › Exports** (`/reports/exports`;
its tour is in spec 107 as RX). Admin and manager only. Periods are up to 92 days, with days on Effy's clock.
- **27 driver hours:** `GET /fleet/v1/reports/driver-hours` (`export=csv` for the file). Duty time per driver per day
  from duty sessions; a session past midnight counts on each day, and an open one counts to now. Totals per driver.
- **28 money:** `GET /orders/v1/reports/money?report=sales|refunds|points|shops`, each a CSV:
  - sales by day (items, discounts, delivery fees, total, by points, by card);
  - every refund with its status and provider reference;
  - the points ledger;
  - what each shop is owed at shop prices, less shortfalls (parts not supplied are owed nothing).

Deploy: `SERVICE=fleet`, `orders`, push (back-office). Staff gateway +2 routes (+3 with item 25).

## 29. A shop can pause or close for a day: Development

**What we need:**
- A shop can pause itself, or set closed dates, in shop-web.
- While it is paused or closed, its products are hidden from the storefront and it is skipped for collection.
- Back-office can see and override this.

**Why:** A shop is only `active`, `suspended` or `disabled`, and only back-office can change that. A supplier closed
for the day keeps selling, and those orders then fail.

**Status of 29: ✅ built 2026-11-30, not migrated or deployed.**
- **Rule:** "the shop is selling now" is now part of the one availability rule (`shopSellingSql` in
  `@effy/edge-shared` availability): active, not paused, and not closed today on Effy's clock. Listings, cart and
  checkout all follow it. ⚠ **This also fixes a gap:** a suspended or disabled shop's products were still on sale.
- **Collection:** a paused or closed shop isn't visited (`shopOpenNowSql` in the planner). A suspended one still is,
  since it may hold paid orders. Staff can still assign one by hand.
- **Shop-web:** Catalog › Availability has an **Opening** strip: Pause sales (an hour, 4 hours, until I reopen), Reopen,
  and Closed days. Saving needs a shop manager. Routes `GET`/`PUT /shop/v1/opening`.
- **Back-office:** shop page › **Opening** panel shows both and can pause, reopen, add or clear closed days. What Effy
  sets, the shop can't lift. Routes `GET`/`PUT /admin/v1/shops/{id}/opening`, audited.
- **Writer:** one, `replaceOpening`. Migration `20261202150000_shop_pause_and_closed_days.sql`.

Deploy: `make db-up ENV=dev`, then every service built on `@effy/edge-shared` availability: `storefront`, `commerce`,
`customer`, `shop`, `admin`, `fleet` (and `inventory` if it sells). Then push (shop-web, back-office). Staff gateway is
now 258/300 (86%); at 90% the rule is to stop adding routes.

## 30. Drops ordered by location: Development

**What we need:** A delivery round's drops ordered nearest-first from the hub, using the postcode's centre point (already
stored in `locality`), then by window.

**Why:** Drops are ordered by id (`apis/edge-api/fleet/src/planner/sql.ts:227`), which is effectively random. Drivers
and dispatch have to work out the route themselves.

## 31. Orders shared between drivers by area: Development

**What we need:** When more than one driver is on a window, orders are grouped by area or postcode before choosing a
driver, so each driver gets one part of town.

**Why:** Today each order goes to whichever qualifying driver has the fewest packages today
(`apis/edge-api/fleet/src/planner/assign.ts`, `pickByLoad`). With two drivers, both cross the whole area. Each stop also
counts as the same fixed time with no travel, so a far postcode costs the same as one next door.

**Status of 30-31: ⏸ skipped for the pilot (decision 2026-11-30).** Both break the rule in specs 063/072, "sequencing is
ordering, not geometry, and distance must never become a tie-break" (`fleet/src/planner/no-location.guard.test.ts`).
Building them means amending that rule first.

## 32. A real decision for failed deliveries: Development

**What we need:** On Exceptions, a returned failed parcel gets a decision, and each choice does the work:
- **Redeliver**: choose a new day and window (`changeEffyWindow`).
- **Send by courier** (`moveToCourier`).
- **Refund and return to the shop**: the parcel is never planned again.

It should also count attempts (for example, at most 2), tell the customer (item 21), and show the attempt history on
the order page.

**Why:** "Resolve" only saves an outcome label and hands the parcel back to the planner
(`apis/edge-api/fleet/src/exceptions/service.ts`, `planner/sql.ts:118-126`). Its window has passed, so it is planned
again for today with no window chosen. That happens even when the outcome was "Refunded", unless staff also cancel the
order. The correct tools already exist in `apis/edge-api/shared/src/delivery/override.ts`. Exceptions doesn't use them.

**Status of 32: ✅ built 2026-11-30, not migrated or deployed.** On Exceptions, "Mark dealt with" now records a
decision whose work has been done; the server refuses it otherwise (`ExceptionDecisionError`, worded in back-office):
- **Redeliver:** needs a window or day still to come (change it on the order first), and is offered only below 2
  attempts (`MAX_DELIVERY_ATTEMPTS`).
- **Send by courier** (new outcome `courier`): needs the order already moved with "Send by courier…".
- **Refund and return to the shop:** needs a refund made after the failure.
- **Customer collected** and **Other** are as before.

The planner re-plans a returned parcel only after **Redeliver**. Every other decision keeps it off the road; until now
any resolution, "Refunded" included, sent it out again today with no window. Each row shows "attempt n of 2" and links
to the order. The order's activity drawer lists each failed attempt (reason, whether the driver called) and the
decision. The customer is told at the failure (item 21). Migration `20261202160000_failed_delivery_decision.sql`.

Deploy: `make db-up ENV=dev`, `SERVICE=fleet`, `orders`, push (back-office).

## 33. Everything built is deployed to dev: Operator step

**What we need:**
- Check which migrations are applied on dev (`goose status`) and which services are deployed.
- Migrate and deploy everything built but not yet live, in the order FEATURE-HISTORY gives. According to FEATURE-HISTORY
  that is 099, 101, 102, the rest of 103, 104–108, 114, 115, the driver half of 116, 122 and 123, plus everything above.

**Why:** These status lines go stale, so confirm them before acting. A pilot on half-deployed code tests the wrong
thing.

## 34. Full end-to-end walk: Operator step

**What we need:** A written walk script, run on dev with real devices, and recorded in FEATURE-HISTORY. It covers:
- A two-shop order: labels → collection run → hub check-in → load the van → one drop delivered, one failed → return to
  hub → decision → redelivery.
- A shortfall at a shop → refund → the customer is told.
- A customer cancellation, and a staff cancellation.
- A website-only customer and an app customer, checking every message each receives.

**Why:** No full delivery run has ever been walked and recorded. Each feature was checked by itself, never the whole
chain.
