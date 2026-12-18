# Research: Delivery Days and Checkout (133)

Phase 0 decisions. Each is **Decision / Rationale / Alternatives**. Facts were read from the tree on 2026-12-17; the PRD
(`docs/prd/2026-12-warehouse-prd.md`) is the source of the backlog IDs cited.

---

## R1. Code outside checkout that reads what A drops: deleted in A

**Decision** (operator, 2026-12-17, "pull deletions into A"). A's migration drops every table, column and function the
PRD lists for A (A-01 to A-08). Every module whose only job was that data is **deleted in A**, bringing forward the matching
deletions of specs B and C; modules that survive into C lose only their reads of dropped data. Precisely:

| Area | Deleted in A (brought forward) | Edited in A (reads of dropped data removed) |
|------|-------------------------------|---------------------------------------------|
| fleet | `slots/`, `deliverydays/`, `hub/`, `planner/` + `plan-waves-scheduled`, `dispatch/` (rounds, windows, reassign, unassign, reorder, return, waive-sequence), `assignments/`, `capabilities/`, `coverage/`, `readiness/`, `sequence/`, `exceptions/` + `held-package-resolve` (C-09, C-11) | `drivers/` (no zone clearances), `duty/`, `activity/sources.ts`, `shared/audit.ts` (no `delivery_slot.*`), `review/` (no demo rounds from slots) |
| driver | `work/` and its routes: `today`, `collection/*`, `hub/checkin`, `delivery/runs/*`, `delivery/drops/{id}` (GET, status, fail), runs `return`, `load` (C-12) | `proof/` kept (C-17) - its routes stay, unused until C |
| shop | `collection/`, `POST fulfillments/{id}/courier-handover`, `lib/courier-pickup.ts`, the next-collection rule and fields (B-10) | `today/board.ts` (no courier block), `orders/` (no consignment), `fulfillments/service.ts` (no `courier_handover` step) |
| orders | `handoff/`, `consignments/`, `delivery-move/`, `arrival/`, the delivery-window and courier-collection routes (A-20), `orders/assignments.ts` and the Assign/Unassign helpers (073; C-10 replaces them with move-drop) | `orders/` list/detail/views (no hub-late, courier-problem, window, promise), `activity/` |
| shared | `delivery/{slots,windows,schedule,plan(window parts),override,consignment,courier-pickup,zone,hub-checkin,hub-sort,round-stage,shop-collection,driver-work,held,parcel-return}.ts`, `lib/{collection-deadline,driver-coverage,driver-eligibility}.ts`, `stock/holds.ts`, their tests and guards (A-12, A-13, C-11) | `status/` (no consignment or hand-off input; "With carrier" cannot arise until B-09), `review/demo-work.ts` (writes no per-package delivery), `payments/finalize.ts`, `notifications/` |
| back-office | Settings › Delivery windows, Courier delivery, Hub and runs; Dispatch, Round detail, Exceptions, Hub station, Assign sheet, driver Coverage panel, Orders › Courier (A-37, C-21-C-23) | Settings › Delivery days, Pricing → Delivery fees, Coverage, the order page |
| shop-web | courier pickup / hand-over UI, next-collection and run-time displays (B-13 part) | Today, order queue and detail |

- The **driver app is not changed in A** and its generated wire contract (`contract-driver/`) is left as is, so it still
  builds. In dev its work screens get "not found" until C rebuilds them (C-18 to C-20). Accepted: dev data is dummy and
  there is no production.
- Tables of the driver operation that **A does not drop** (rounds, round stops/packages, dispatch waves, hub check-in rows,
  collection runs, clearances, package holds; C-04) stay until C. Code that only reads them and nothing A drops (fleet
  overview, reports, shop insights rollup, proof) is untouched.

**Rationale.** Leaving readers of dropped data breaks the build and the container tests; rewriting doomed code to compile
is wasted work. The operator's rule is no legacy.

**Alternatives.** Defer the drops of slots, per-package delivery, zone groups, hub location and courier tables to B/C -
rejected by the operator (dead tables would live on and A would still have to stop writing them).

---

## R2. Counting a day: from the order itself, serialised by a per-day advisory lock

**Decision.** `order.delivery_date` is the only record of a day's load - no booking table. A day's count is

```
orders with delivery_date = d AND delivery_type = 'effy' AND review IS NULL
  AND status IN ('pending_payment', 'paid')
```

Every write that can add an order to day `d` (the intent) takes `pg_advisory_xact_lock(hashtext('delivery_day:' || d))`
first, counts, refuses at the limit, then writes the order's day - all in one transaction. A cancellation (`status =
'canceled'`) or an abandonment (113's `finalizeAbandoned` sets the order out of `pending_payment`) stops it counting with
no extra code (A-15 is satisfied by the existing sweep). Staff "Change day" moves the count by updating the column (no lock
needed: the limit does not bind staff, FR-030).

**Rationale.** One fact in one place: a separate booking row could disagree with the order. The advisory-lock pattern is
already the platform's (`phones/registry.ts`, `team/writer.ts`, `notifications/preferences.ts`); a lock on the `order` row
alone cannot serialise two *different* orders for the same day. A pending order holds its place exactly until it is paid or
abandoned, which is what FR-008 asks.

**Alternatives.** A `delivery_day` row per date locked `FOR UPDATE` (needs an upsert and a table nobody else reads); a
booking table like `delivery_slot_booking` with `held_until` (a second record of the same fact, and a hold that expires on
its own would let a slow payer exceed the limit - the late-payer problem 069 had to alarm on).

**Index.** `order (delivery_date) WHERE delivery_type = 'effy' AND status IN ('pending_payment','paid') AND review IS NULL`.

---

## R3. A payment that completes after the cut-off keeps its day

**Decision.** The day is fixed when the place is held (the intent). A customer told "Arrives today" at 10:58 whose card
confirms at 11:02 keeps today. Spec B's batch (B-05) must therefore include orders for today that become paid after the
cut-off (a "late payment" line, not a refusal). If an order is paid after its `delivery_date` has passed (a payment stuck
for a day), finalize moves it to the next delivery day (ignoring the limit), records a day change by `checkout`, and
notifies the customer.

**Rationale.** The customer confirmed before the cut-off; moving the day after the charge would break the promise they
paid for. Abandonment (113) closes payments that never complete, so the late window is minutes.

**Alternatives.** Re-judge the day at payment (a charged customer silently gets a later day); refuse the payment (the money
has already moved).

---

## R4. The day rule: one pure function plus one reader

**Decision.** New `@effy/edge-shared/delivery` `days.ts`:

- `nextDeliveryDay(input)` and `choosableDays(input)` are **pure** (F1). Input: `now`, the settings (cut-off, days ahead,
  closed weekdays), closed dates, per-day counts and the limit, and the basket's warehouses' closed days and pauses.
- `loadDayInputs(q, shopIds, from, to)` is the **one reader** of those facts for a range.
- `dayIsFull(count, limit)`.
- A fixed search horizon of **60 days** beyond today (FR-004); none found → `no_delivery_day`.
- All dates are on Effy's clock (`OPERATING_TZ`), using the existing `instantAtLocalTime` / operating-date helpers; the
  cut-off is a local time, so DST days work by construction. `test-clock.ts` gives the unit tests their instants.
- The warehouse part: a day is skipped when any warehouse in the basket has a `shop_closed_day` on it, or a pause covering
  it (`paused_at` on or before the end of that day and `paused_until` null or after its start). Products of a warehouse
  paused or closed **now** are already off sale through `shopSellingSql` (Clarification Q1 = C), unchanged.

`days.guard.test.ts` (A-44) fails any other file that compares a time with `cutoff_time`, reads `delivery_closed_date` or
`closed_weekdays`, or counts orders by `delivery_date` outside `days.ts` and the intent's locked count.

**Rationale.** The window era had three places that knew the calendar (`windows.ts`, `slots.ts`, `schedule.ts`) and the
guards existed because they drifted. A pure core makes the SC-001 table a unit test.

---

## R5. The fee engine keeps its shape; three things change

**Decision.** `engine.ts` keeps `effyFee` and `courierFee` as the one sum (`fee.guard`).

- Remove the premium input, the `window_surcharge` line kind and every "today" input (A-11).
- `courierFee` becomes per parcel (F3): input is the list of warehouse weights; each warehouse makes
  `ceil(g / maxParcelGrams)` parcels of `g / n` grams (integer grams, the remainder spread one gram at a time so the parts
  sum to `g`); each parcel costs base + weight band; the sum is rounded up, clamped, then free-over. One line,
  `courier`, labelled "Courier delivery".
- Distance: unchanged mechanism (the postcode's stored `distance_km`), but `coverage_computed_distance_km` measures from
  the **pricing point** (`pricing_latitude/longitude`) instead of the hub. Moving the point recomputes computed rows in the
  same transaction (as the hub move does today); `manual` rows are untouched.
- Plan activation refuses a courier plan whose heaviest weight band is below `max_parcel_grams` (new gap code
  `courier_top_band_below_parcel`).

The fee is computed once per quote and once per intent; nothing about the day enters it (FR-010).

**Alternatives.** Price courier on the whole basket (D15 says per parcel); compute distance live from the locality table
on every quote (the stored, reviewable `distance_km` with its manual override is what staff already maintain).

---

## R6. Courier availability: the existing switch, renamed by meaning, plus an active plan

**Decision** (Clarification Q3 = A). Keep `delivery_settings.courier_offered` as the switch - it *is* that switch, and
dropping it to re-add the same boolean would be churn. Its editor moves from the deleted Courier delivery page to Settings
› Delivery fees. `courier_delivery_state()` is rewritten without courier services: `courier_off` | `courier_not_ready`
(no active courier plan) | `courier_offered`. `courier_reaches_postcode(p)` keeps its first rule (a postcode the
`locality` data does not know → `unknown_postcode`) and loses exclusions. `coverage_for_postcode(p, review)` returns
`(kind, reason, distance_km)` only - no group, no `today_offered`; the `review_only` rule (129) stays.

**Rationale.** D11's "unknown postcode → refused" is exactly the existing `locality` check. The PRD's A-01 listed
`courier_offered` for dropping; the clarification reversed that, and keeping the column is the least change.

---

## R7. Stock: on sale means active; the shortfall becomes "to buy"

**Decision.**
- `lib/availability.ts`: `variantSellable` becomes `v.state = 'active'` (plus the existing product and `shopSellingSql`
  rules). `stockHeldSql`, the `except` customer parameter and every stock comparison go; `availability.guard` is rewritten
  to fail any reintroduced stock comparison in shopper code (A-13).
- `stock/holds.ts`, `stock_hold`, the `stock_hold_min` housekeeping setting, `holds.guard`, the `StockHold*` metrics and
  the intent's hold/release calls are deleted (A-08, FR-024).
- `finalize.ts` (A-14): no `fulfillment_item.unavailable_quantity` flagging at payment (that was the shortfall-refund
  path); for **tracked** sizes, `order_item.to_buy_quantity = greatest(0, quantity - stock_on_hand_before)` summed per
  variant in line order, and the shelf goes to `greatest(0, stock - quantity)`. Untracked sizes leave `to_buy_quantity`
  NULL ("not counted") - spec B's buy list shows them as "check the shelf". The `StockDeducted` metric keeps an outcome
  `full | to_buy`.
- The cart, saved items and lists lose `requestedQuantity > quantity` capping and every "only N left" / "temporarily
  unavailable" state driven by the count (A-19, A-30, A-33); a manual unavailable still shows as unavailable.
- `shownLines` (114) stays on the intent: the check compares product, size, quantity and price; a difference only arises
  from a manual unavailable or a price change → 409 `stock_changed` renamed **`item_unavailable`** (the old name says
  stock, which no longer decides anything).
- Low-stock alerts for warehouse staff (`lib/low-stock.ts`) are unaffected: they are staff information, not a sale rule.

---

## R8. Who delivers: the order column only; the type history goes

**Decision.** `order.delivery_type` is written once, by checkout, before payment. With no moves (FR-016), the append-only
`order_delivery_type_change`, `order.delivery_type_reason`, `recordDeliveryType` / `changeDeliveryType` and
`deliveryTypeChangeNotes` are deleted; `delivery-type.guard` is rewritten to (a) fail a reader that decides who delivers
from anything but `order.delivery_type` and (b) fail a second writer of the column outside checkout's order insert.
`order_paid_delivery_type_ck` stays; a new `order_paid_effy_day_ck` requires `delivery_date` for a paid Effy order, and
`order_courier_no_day_ck` forbids a date on a courier order.

**Rationale.** A one-entry history is noise; "no compatibility fields". The activity log keeps "Placed - delivered by
Effy, Fri 19 Dec" from the order and day changes from `order_delivery_day_change`.

---

## R9. Staff change of day: one route, one writer, one notification

**Decision.** `POST /orders/v1/orders/{orderId}/delivery-day` plus `GET …/delivery-day/options` for the staff day
picker (staff gateway, `orders` stack; together they replace nine deleted routes). One writer, `@effy/edge-shared/delivery` `changeDeliveryDay(tx, …)`, used by the route and by finalize's R3 case.
It locks the order row, refuses (409) when the order is not a paid Effy order, is with a driver, delivered or cancelled
(`day_change_not_allowed`), or the day is not open for the order's warehouses (`day_closed`), or out of range
(`day_out_of_range`: before the earliest day the rule allows ignoring fullness, or more than 30 days ahead); writes
`order.delivery_date`, appends `order_delivery_day_change` (who, from, to, reason, at; append-only by grant), calls
`notify()` with type `order_delivery_changed` (reworded "Your delivery day changed") after commit, and `announceOrder`.
Roles: admin, manager and CSA (customer service) - the same set that may edit delivery details today.

**"With a driver"** in A = a round package exists for any of the order's packages (rounds survive until C; C re-points it
to route bags).

---

## R10. Settings: one admin route for the day rules, two for closed dates

**Decision.**
- `GET/PUT /admin/v1/delivery/settings` (exists) carries: `cutoffTime`, `dailyOrderLimit` (1-100000), `daysAhead`
  (0-30), `attemptsLimit` (1-10), `closedWeekdays` (never all seven), `courierOffered`, `courierEstimate` (1-80 chars),
  `pricingPoint {latitude, longitude}`, `costModel {driverPerHour, vanPerHour, dropsPerHour}`. Run times are C (C-01).
- `POST /admin/v1/delivery/closed-dates` `{day, note}` → `{day, note, paidOrders}` and
  `DELETE /admin/v1/delivery/closed-dates/{day}` replace fleet's four `delivery-days` routes; the GET returns the dates in
  `settings`. Adding a date with paid orders on it succeeds and returns the count (US7-3).
- Back-office: Settings › Delivery days (cut-off, limit, days ahead, attempts, closed weekdays, closed dates) and
  Settings › Delivery fees (plans, simulator, cost model, pricing point, courier switch and estimate) are both views of this
  one settings resource. The Delivery group's index entries become: Coverage, Delivery fees, Delivery days.
- `delivery_settings` columns renamed by meaning (no legacy): `standard_no_delivery_weekdays` → `closed_weekdays`; table
  `delivery_non_delivery_date` → `delivery_closed_date`.

**Gateway.** Staff gateway −45 routes net (49 removed, 4 added); shared gateway −12. Exact list:
[contracts/removed-routes.md](contracts/removed-routes.md). `gateway-capacity.contract.test.ts` and
`docs/api/path-assignment.md` take the new numbers.

---

## R11. The quote and the intent

**Decision.** `POST /commerce/v1/checkout/quote` and `/intent` keep their paths (shared gateway). Shapes in
[contracts/commerce-checkout.md](contracts/commerce-checkout.md):

- Quote, Effy: `{coverage:'effy', nextDay, choosableDays[], cutoffAt|null, fee, freeDeliveryRemainingAmount}`; `cutoffAt`
  is present only while `nextDay` is today (drives the countdown). Courier: `{coverage:'courier', estimate, fee, ...}`.
  None: `{coverage:'none'}` (+ `reason: 'no_delivery_day'` when FR-004's horizon finds nothing, said with its own
  sentence).
- Intent adds `deliveryDate` and `deliveryChoice` (`next` | `chosen`) for Effy and requires `courierAccepted: true` for
  courier; it drops `deliveryWindow` and `deliveryPromise`. Refusals (409, nothing written, a fresh quote in the body):
  `delivery_day_changed`, `day_full`, `delivery_type_changed`, `delivery_fee_changed`, `item_unavailable`,
  `courier_not_accepted`, `no_delivery_day`.
- Order of checks: lines → address → policy → quote → type → day (cheap, unlocked) → fee → promotions → points → order
  upsert → **day lock + count + write** (the last refusal before the provider is called) → provider intent.
- `slotHeldUntil` disappears from the intent response.

**Rationale.** Same paths keep the clients' plumbing; the day is checked last under the lock exactly where the slot hold
was, so losing the last place costs nothing.

---

## R12. Words: one TypeScript list, one Kotlin twin, one fixture file

**Decision.** `packages/shared-types/src/delivery-day.ts` exports `DELIVERY_DAY_WORDS` and `arrivesLine(date, now)`,
`countdownLine(cutoffAt, now)`, `courierSentence(estimate)`; `delivery-day.fixtures.json` pins inputs → outputs (today,
tomorrow, later, year boundary, DST day, countdown hours/minutes/under an hour/at zero). The customer app's
`DeliveryDayWords.kt` is tested against the same file (as `effy-windows.fixtures.json` was). Emails use the TypeScript
functions. `delivery-type.ts` keeps `DELIVERY_TYPE_WORDS` (shops/drivers: "Effy driver" / "Courier"), rewrites
`courierLines` and `deliverySummary` (day or courier sentence; no window, promise or ASAP), and loses `compensationLine`,
`movedLines`, `asapSentence`, `deliveryMethodWord`. Deleted: `effy-windows.ts` + fixtures, `delivery-window.ts` window
parts (`formatDeliveryWindow`, `distinctArrivals`, `ARRIVAL_UNCONFIRMED`, `windowStateAt`) - `formatDeliveryDay` and the
operating-date helper move into `delivery-day.ts`.

Countdown rule: shown only while the quote's `nextDay` is today; "Order within 1 h 20 m for today"; under an hour
"Order within 20 m for today"; rounded down to the minute; hidden at or below zero.

---

## R13. Analytics

**Decision.** customer-web `telemetry.ts` and the app's event taxonomy: add `checkout_delivery_day_chosen {choice:
'next'|'chosen', daysAhead}` (sent at Pay) and `checkout_refused {reason}` (one of the R11 codes plus
`address_not_covered`); delete `checkout_delivery_slot_selected`, `checkout_delivery_date_selected`,
`checkout_window_selected`, `checkout_windows_unavailable`, `checkout_delivery_choice_refused`. No dates or postcodes in
properties (FR-036).

---

## R14. Notifications, emails, terms

- `order_delivery_changed` keeps its type key, rewritten: title "Your delivery day changed", body "Tap to see the new
  day." (no date on the lock screen, as for every order banner); its email states the new day in `arrivesLine` words.
  Category: service (cannot be turned off).
- Receipts (`notifications/src/receipts`) and the confirmation email print the day line or courier sentence from
  `delivery-day.ts`; window, promise and ASAP inputs are removed.
- Terms: `packages/legal-content/src/documents/terms-of-service` and `delivery-policy` get a new version with the
  sections of FR-035, each new paragraph carrying `[GAP]` so `make legal-docs ENV=prod` refuses until legal review (128's
  rule). Dev publishes with the gaps visible.

---

## R15. Seeds, data clearing and the migration

- Dev orders are cleared by the existing operator command `make purge-orders ENV=dev` (it already deletes every order
  and all order-derived data) **before** the migration - a migration never deletes business data itself. The
  migration's Up begins with a guard that **refuses** (raises) while any row exists in `public."order"`, so it cannot run
  against kept orders by mistake (FR-038). Then the schema changes in [data-model.md](data-model.md), in one file,
  `db/migrations/20261218090000_delivery_days.sql`, with a Down that restores the shape (not the data).
- `db/seeds/047_delivery_dev.sql` is rewritten to the launch values (FR-041): settings, the two active plans with bands,
  the pricing point (the current dev hub coordinates are reused as the first pricing point), the postcode list. Courier
  plan step/floor/cap $0.50 / $11.50 / $150 (spec assumption).
- `scripts/purge-orders.sh` and `scripts/seed-list-volumes.sh` lose the dropped tables.
- Erasure (`customer/src/erasure`) loses the courier and override tables and gains `order_delivery_day_change` (staff
  reason text) in its scan (`erasure.container.test.ts`).

---

## R16. Guards (A-44)

| Guard | Change |
|-------|--------|
| `delivery/days.guard.test.ts` | **New** (R4). |
| `delivery/fee.guard.test.ts` | Rewritten: one sum; no surcharge or `today` word in the engine or the quote. |
| `delivery/delivery-type.guard.test.ts` | Rewritten (R8). |
| `delivery/coverage.guard.test.ts` | Kept rules (one sentence, one reader of the list, no group/distance/reason on a customer contract); group and `today_offered` clauses removed. |
| `live/change-map.guard.test.ts` | The new delivery-day route must announce; deleted routes leave its map. |
| `lib/availability.guard.test.ts` | Rewritten (R7). |
| `scripts/check-shop-delivery-words.sh`, `check-driver-delivery-words.sh` | Kept; "same-day"/"standard" stay forbidden on shop/driver screens. |
| `windows.guard`, `override.guard`, `consignment.guard`, `holds.guard`, `driver-method.guard`, `no-single-zone.guard`, `no-delivery-window.guard`, `standing-reasons.guard`, `open.guard`, `sequence.guard`, `route-inventory.guard` and the other guards of deleted code | Deleted with their code. |
| `mobile-guard.sh` | Unchanged rules; still no package count in cart/checkout. |
| `tours.guard` (back-office) | Holds the rewritten and deleted tours (A-39). |

Container tests (A-45): day count and limit under 50 concurrent intents for 10 places (SC-002); fee grid of ≥ 200 cases
through quote, intent and simulator (SC-003); every intent refusal; finalize's to-buy quantities; staff change of day.

---

## R17. Deploy order (A-47; operator only)

`make purge-orders ENV=dev` → `make db-up-one ENV=dev` (the migration) → `make seed-delivery ENV=dev` (rewritten 047) →
`make edge-deploy SERVICE=… ENV=dev` for admin, orders, fleet, fleet-review, driver, shop, commerce, storefront,
notifications → customer-web → back-office → shop-web → customer app build. Every stack whose code read dropped data
(fleet, fleet-review, driver, shop, orders, notifications) errors on those routes between the migration and its deploy,
so they follow the migration at once; commerce and customer-web go together (the intent's new required fields). The
removed fleet/driver/shop/orders/admin routes disappear when their stack deploys.
