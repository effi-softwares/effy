# Warehouse model - PRD and backlog (2026-12)

Status: decided 2026-12-17 (operator); constitution v4.8.0. Nothing built yet.
Use: the source for `/speckit-specify` on specs A → D. Each task has an ID; a spec's `tasks.md` cites them.
Rule: **no legacy**. Delete superseded code, tables, routes, screens, guards, fixtures, specs and docs outright. Wipe dev
data (it is dummy). Write logic again from scratch where the old shape does not fit. Do not add compatibility fields.

---

## 1. Decisions

**Model**
- D1. No third-party shops. Shops are **Effy warehouses** (one or more), run by Effy staff in the shop console.
- D2. Shop becomes "Warehouse" in all user-facing words. Code, tables, routes and the Cognito pool keep `shop`.
- D3. Each product belongs to exactly one warehouse (warehouses carry themed ranges). An order splits into one package per warehouse. Customers never see a warehouse.
- D4. A warehouse runs its own orders end to end, with no back-office approval. Back-office handles exceptions only.
- D5. Product creation, review and Effy margin stay as built.

**Delivery days**
- D6. One daily cut-off (configurable, default 11:00). Paid before it → delivered today. Paid after → the next delivery day.
- D7. The customer may choose a later day instead (up to N days ahead). They are always told the day.
- D8. No time windows, slots, "any time", ASAP or Same-day/Standard sections.
- D9. Daily order limit (configurable, default 1,000). A full day → the next open day.
- D10. Closed weekdays and closed dates stay. A warehouse's own closed days and pause also skip a day for baskets containing its products.

**Coverage and courier**
- D11. A postcode on the list is delivered by Effy drivers. Off the list → courier, offered only if the customer accepts it. Unknown postcode → refused with the one sentence.
- D12. Courier is handled by hand. The warehouse sees "Courier - send by hand", sends its bags separately (the whole-order rule does not apply) and marks them Sent, with an optional tracking link. There are no courier services, consignments, labels or collection modes.

**Fee**
- D13. Fee plans stay: many plans per kind (Effy, courier), one active per kind, edited and activated in back-office, with a simulator. Every value is configurable.
- D14. No surcharges (no window, "today" or weekday surcharge). A chosen later day costs the same.
- D15. The courier fee is per parcel (each warehouse's bags travel separately), shown as one line.

**The warehouse's day**
- D16. At the cut-off, the day's batch is fixed. Each warehouse gets a buy list and pack sheets.
- D17. Stock never blocks a sale. Only a manual "out of stock / unavailable" on a product or size hides it. Stock goes down to zero and no further; the shortfall is "to buy".
- D18. Staff take items from the shelf or buy from a supplier, pack, label every bag, then mark each package Ready.
- D19. Can't supply → the warehouse marks it → the **whole order** is cancelled and fully refunded at once. Partial refund comes later.

**Runs and drivers**
- D20. Run times are a configurable list (e.g. 13:00 main, 15:00 late). Each run plans every **complete** order (all packages Ready, none with a driver).
- D21. An order is never split across drivers. One driver picks up at each warehouse it needs, then makes one drop.
- D22. There is no hub, no collection run and no hub check-in. Drivers start from their quarters.
- D23. The route engine is postcode based (postcode centroid + warehouse coordinates, straight-line distance). There is no geocoding and no map service.
- D24. An order not complete by the last run is a back-office exception: staff move it to the next day or cancel and refund it.
- D25. Failed delivery: bags return to their own warehouse and are scanned in → the order is retried on the next delivery day automatically. After 3 attempts it is "Could not deliver" and disposed of. Items are refunded automatically and the delivery fee is kept.
- D26. Delivery attempts limit is configurable (default 3).

---

## 2. Everything configurable (back-office)

**Settings › Delivery days**
- Cut-off time (default 11:00).
- Run times list (each after the cut-off; at least one).
- Daily order limit (default 1,000).
- Days ahead a customer may choose (default 7).
- Closed weekdays and closed dates.
- Delivery attempts limit (default 3).

**Settings › Delivery fees** (plans: create, edit draft, activate, simulate; one active per kind)
- Effy plan: base, distance bands, weight bands, rounding step, floor, cap, free-over, small-order threshold, small-order fee.
- Courier plan: per-parcel base, weight bands, rounding step, floor, cap, maximum parcel weight (default 22 kg), free-over (optional, default none).
- Pricing point (lat/lng) for the distance bands.
- Courier estimate wording (e.g. "3-5 business days").
- Cost model, for the simulator only: driver cost per hour, van cost per hour, drops per hour. The simulator shows fee vs estimated cost per drop.

**Settings › Routing**
- Drivers' quarters (lat/lng, address).
- Maximum stops per route (default 25).
- Average speed (default 30 km/h).
- Minutes per pickup (default 5) and minutes per drop (default 4).
- Road factor (default 1.3).
- Balance weight λ (default 0.5).

**Coverage**: the postcode list (add, remove, import).

**Warehouses**: name, address, lat/lng, status, staff, closed days, pause.

**Vans** (exist): payload kg, chilled, frozen.

---

## 3. Formulas

**F1. Next delivery day**
```
candidate = (now < today's cut-off) ? today : tomorrow
while candidate is a closed weekday/date, OR full (paid + held orders ≥ daily limit),
      OR a warehouse in the basket is closed/paused that day:  candidate += 1 day
nextDeliveryDay = candidate
choosableDays   = open, not-full days in [nextDeliveryDay, today + daysAhead]
```
- Held at the payment intent under a lock (counts toward the limit). Confirmed at payment, released when an unpaid order is abandoned.
- If the day changed at the intent → 409 `delivery_day_changed`. If it is full → 409 `day_full`.

**F2. Effy fee** (cents, GST included)
```
km     = haversine(pricing point, centroid(postcode))
basket = items after promotions (points never reduce it)
raw    = base + distanceBand(km) + weightBand(order grams)
fee    = clamp(roundUp(raw, step), floor, cap)
if basket ≥ freeOver   → fee = 0
if basket < smallUnder → fee += smallOrderFee        (after rounding and cap)
lines shown: Delivery, Small order, Free delivery
```

**F3. Courier fee**
```
for each warehouse w in the order:
    parcels(w) = ceil(grams(w) / maxParcelGrams)      (weight split evenly across parcels)
    for each parcel p: fee += base + weightBand(grams(p))
fee = clamp(roundUp(fee, step), floor, cap)
if freeOver set and basket ≥ freeOver → fee = 0
shown as ONE line ("Courier delivery"); no parcel count is shown
```

**F4. Route allocation** (per run)
```
input   complete, unassigned, today's orders; drivers on duty (van kg, chilled, frozen, shift end)
dist    = haversine(a,b) × roadFactor
time(r) = length(r)/speed + pickups×minPickup + drops×minDrop
1 group   orders by postcode → blocks (split a block only if it exceeds a van)
2 count   m = min(drivers, max(ceil(Σkg/avg van kg), ceil(drops/maxStops), ceil(Σtime/avg shift left)))
3 sweep   C = centroid of the warehouses; θ(block) = atan2(east offset, north offset) from C;
          sort by θ, start at the widest gap, cut into m contiguous arcs of ≈ equal drops+kg;
          biggest arc → biggest van; chilled/frozen arcs → capable vans only
4 route   pickups: each needed warehouse, nearest-first from quarters;
          drops: nearest-next from the last warehouse; then 2-opt on drops
5 improve relocate/swap boundary blocks between neighbouring arcs while
          score = Σ length(r) + λ × (max time(r) − min time(r)) falls and kg/chilled/shift fit
rules   an order is atomic (one driver, one drop); deterministic (ties by order number);
        leftovers wait for the next run with a recorded reason; after the last run → exception
```

**F5. Cost per drop** (simulator display only)
```
costPerDrop = (driver $/h + van $/h) / drops per hour
```

---

## 4. Launch values (seed; edited in back-office)

**Effy plan**
- Base $8.00.
- Distance bands: ≤6 km +$0 · ≤10 +$1 · ≤15 +$2 · ≤20 +$3.50 · ≤30 +$5 · >30 +$8.
- Weight bands: ≤10 kg +$0 · ≤20 +$1.50 · ≤30 +$3 · ≤45 +$5 · ≤70 +$8 · ≤100 +$12.
- Rounding step $0.50, floor $8, cap $25.
- Free over $99. Small-order fee +$5 under $40.

**Courier plan** (per parcel; Australia Post Parcel Post 2025 + 4.95% July 2026)
- Base $11.50.
- Weight bands: ≤0.5 kg +$0 · ≤3 +$6.50 · ≤5 +$12.50 · ≤10 +$18.50 · ≤22 +$26.50.
- Maximum parcel weight 22 kg. No free-over.

**Cost model**: driver $36/h, van $18/h, 5 drops/h → about $10.80 a drop.

**Checked against the market** (Melbourne):
- Woolworths: from $15, $0 over $75 with subscription, minimum spend $50.
- Coles: Rapid $15, free over $250.
- Indian grocers: free over $69-99.
- QVM: $16.
- Typical Effy fee: $9-13.
- Free-over $99 needs ≥ ~11% goods margin.
- Sources: woolworths.com.au/shop/services/delivery, coles.com.au/ways-to-shop/delivery, desikart.com.au, velspices.com.au,
  indiaathome.com.au, auspost.com.au post-charges-guide-ms11.pdf + 2026 pricing update.

---

## 5. Words

**Package status** (one list, `package-status.ts` + Kotlin twins): Preparing · Ready · With driver · Delivered · Returning ·
Could not deliver · Sent by courier · Cancelled.

**Customer delivery words** (`delivery-day.ts` + Kotlin twin + fixtures):
- "Arrives today"
- "Arrives tomorrow"
- "Arrives Fri 19 Dec"
- "Order within 1 h 20 m for today"
- "Choose another day"
- The courier sentence: "Courier delivery - usually 3-5 business days" (always said as an estimate)
- `COVERAGE_REFUSAL_SENTENCE` is unchanged.

**Warehouse console words**:
- "Courier - send by hand"
- "Not on shelf - buy from supplier"
- "Can't supply"
- "Waiting for the rest of the order" (back-office only names the other warehouse)

---

## 6. Backlog

### Spec A - Delivery days, fees, checkout, stock rule

**Database** (one migration; dev order data cleared)
- A-01. `delivery_settings`: add `cutoff_time`, `run_times` (in C), `daily_order_limit`, `days_ahead`, `attempts_limit`, `courier_estimate`, `pricing_lat/lng`. Drop `hub_*`, `sameday_prep_buffer_min`, `slot_hold_min`, `sameday_hub_turnaround_min`, `effy_lookahead_days`, `courier_offered`, `courier_when_no_windows`, `courier_collection_default`, `legacy_orders_alert_days`, `asap_estimate`.
- A-02. `order`: add `delivery_date`, `delivery_choice` (`next` | `chosen`) and the check "paid Effy order has a date". Drop `delivery_promise`, `courier_collection`, `courier_service_id`, slot columns.
- A-03. Drop `delivery_slot`, `delivery_slot_booking`, `delivery_slot_premium`, `order_package_delivery`.
- A-04. Drop the courier tables: `courier_service`, `courier_consignment`, `courier_consignment_event`, `carrier_handoff`, `order_courier_collection_change`, `delivery_override`, `courier_excluded_postcode`, and the function `courier_parcel_collection`.
- A-05. Drop `delivery_zone` (groups), `delivery_zone_postcode.zone_id` and `today_offered`.
- A-06. Rewrite `coverage_for_postcode` → `effy` | `courier` | `none` (courier = plan active and setting on); drop `courier_reaches_postcode` and `courier_delivery_state` if unused.
- A-07. `delivery_fee_plan`: drop `today_premium_amount`; add `max_parcel_grams` (courier).
- A-08. Drop `stock_hold`. Add `order_item.to_buy_quantity`.
- A-09. Day hold: a held/paid order counts toward its `delivery_date`, using the existing intent row lock.

**Backend - shared**
- A-10. New `delivery/days.ts`: `nextDeliveryDay`, `choosableDays`, `dayIsFull` (F1), with test-clock unit tests (cut-off edge, DST, closed day, full day, closed warehouse).
- A-11. `engine.ts`: remove the premium, `window_surcharge` and today lines. Courier per-parcel sum (F3). Distance from the pricing point. Rewrite `fee.guard`.
- A-12. Delete `slots.ts`, `windows.ts`, `schedule.ts`, `plan.ts` (if window only), `override.ts`, `consignment.ts`, `courier-pickup.ts`, `zone.ts` and their tests and guards.
- A-13. `lib/availability.ts`: available = product active AND size active (no stock). Delete `stockHeldSql`, `stock/holds.ts` and `holds.guard`.
- A-14. `payments/finalize.ts`: stock down to zero (already clamps); write `to_buy_quantity` = the shortfall.
- A-15. Abandon (113): release the day hold.

**Backend - commerce**
- A-16. Quote returns:
  - `effy`: `{ nextDay, choosableDays[], fee lines }`
  - `courier`: `{ estimate, fee lines }`
  - `none`: the refusal
- A-17. Intent takes `deliveryType`, `deliveryDate`, `deliveryChoice` and `shownLines`. Refusals: 409 `delivery_day_changed`, `day_full`, `delivery_type_changed`, `delivery_fee_changed`, `stock_changed` (only a manual unavailable).
- A-18. Order written with `delivery_date`, the fee breakdown and its lines.
- A-19. Saved items and lists: drop "temporarily unavailable" because of stock.

**Backend - orders (staff)**
- A-20. Delete routes: `delivery-window`, `delivery-move` (GET/POST), `courier-collection`, `consignment` (PUT, events, label), `handoff`, `arrival`.
- A-21. New `POST /orders/v1/orders/{id}/delivery-day` (staff change the day; respects closed days, not the limit), with an audit and an announcement.
- A-22. Order detail DTO: delivery day, delivered by, fee lines.

**Backend - admin**
- A-23. Delete routes: `courier-services` (3), coverage `groups` (3), courier `exclusions` (2), `collection-runs` (3).
- A-24. Delivery settings route: the A-01 fields plus the cost model. Fee plan routes: per-parcel courier and the cost-per-drop simulator (F5).
- A-25. Coverage routes: the flat postcode list only.

**Shared types and words**
- A-26. Delete `effy-windows.ts` + fixtures, `DELIVERY_WINDOW_WORDS`, `soldArrivals`, `distinctArrivals` and the courier-service types.
- A-27. New `delivery-day.ts` + `delivery-day.fixtures.json`. Update `delivery-type.ts` (`courierLines`, `deliverySummary`).

**customer-web**
- A-28. Checkout delivery step: the next day by default, the "Choose another day" calendar, a courier panel with the estimate, the refusal. Matching skeleton.
- A-29. Order list and detail, receipt: the day, no window.
- A-30. Delete the window picker components. Remove the stock-based "out of stock".

**Customer app**
- A-31. Delete `EffyWindowsView.kt`, `DeliveryWindowWords.kt`, `DeliveryWindowText.kt`.
- A-32. New day sheet (`EffySheet`), `DeliveryDayWords.kt` pinned to the fixtures, order detail shows the day.
- A-33. Remove the stock-based unavailable state.

**Back-office**
- A-34. Settings › Delivery days page.
- A-35. Settings › Delivery fees: plans (Effy, courier per parcel), simulator with cost per drop, cost model.
- A-36. Coverage page: flat list (no groups, no today switch, no courier exclusions).
- A-37. Delete the pages: slots, courier services, collection runs, coverage groups.
- A-38. Order page: "Change day" action. Remove the window, move and courier actions.
- A-39. Tours: rewrite the changed pages (raise their versions), delete the tours of deleted pages.

**Emails, notifications, legal**
- A-40. Confirmation and receipt emails show the day wording.
- A-41. Customer notification "Your delivery day changed" (staff change).
- A-42. Terms of sale: delivery promise, courier option, the 3-attempt rule (items refunded, fee kept), can't supply → full refund. Marked `[GAP]` for legal review.

**Telemetry and guards**
- A-43. PostHog: `checkout_delivery_day_chosen` (next | chosen), `checkout_refused` (reason).
- A-44. Guards: `days.guard` (one place computes the day), and rewrite `delivery-type.guard`, `coverage.guard` and `change-map.guard`. Delete the guards of deleted code.
- A-45. Container tests: day hold and limit under concurrency, fee, intent refusals.

**Seed and deploy**
- A-46. Seed: the launch values (section 4), settings, postcode list.
- A-47. Deploy order (operator): migration → admin → orders → commerce → storefront → customer-web → back-office → customer app.

### Spec B - Warehouse console

- B-01. Wording: Shop → Warehouse in shop-web, back-office, the driver app, emails, notifications and tours. A guard fails "shop" in user-facing strings.
- B-02. DB: `shop.latitude` and `shop.longitude` (required when active).
- B-03. DB: package status: add `cant_supply`, `sent_by_courier`, `returning`, `returned`; drop `collected`.
- B-04. DB: drop `shop_run_figures` and the insights columns about collection runs.
- B-05. Shop API: `GET /shop/v1/batch?date=` returns the day's packages (fixed at the cut-off; before it, a live preview marked "not final").
- B-06. Shop API: `GET /shop/v1/batch/buy-list?date=` returns items summed (product, size, quantity, to-buy quantity, storage).
- B-07. Shop API: pack sheets = the existing pick lists, filtered to the batch, with lines marked "not on shelf". Remove `MAX_PICK_LISTS` if the batch makes it moot.
- B-08. Shop API: `POST /shop/v1/fulfillments/{id}/cant-supply` (reason) → cancel the whole order and refund it in full through `@effy/edge-shared/payments`, tell the other warehouses, notify the customer, announce. Manager and staff are both allowed.
- B-09. Shop API: courier: list "send by hand", `POST /shop/v1/fulfillments/{id}/courier-sent` (optional tracking link) → customer sees "With carrier" plus the link.
- B-10. Shop API: delete `collection/*`, `courier-handover`, `lib/courier-pickup`, the next-collection rule (099) and its fields.
- B-11. Mark Ready stays (every-bag check). Ready announces to fleet (for C).
- B-12. Shop API: return scan `POST /shop/v1/returns/scan` + list "Returned bags" (used by C-20).
- B-13. shop-web: pages Today's batch, Buy list (print), Pack sheets (print), Courier to send, Returned bags. "Can't supply" with a confirm step. Remove the collection and run-time displays.
- B-14. shop-web: tours for the new pages; PWA name and title "Effy Warehouse". Skeletons per the loading rule.
- B-15. Back-office: Shops → Warehouses (address, lat/lng, staff, closed days, pause). Update tours.
- B-16. Package status words (section 5): `packageStatus`, `STATUS_WORD`, `PackageStatusPill`, Kotlin twins. Update `check-shop-delivery-words.sh`.
- B-17. Customer notifications: order cancelled (can't supply, refunded), sent by courier.
- B-18. Insights: remove the collection-run figures.
- B-19. Deploy order (operator): migration → shop → orders → admin → shop-web → back-office.

### Spec C - Runs, route engine, driver app, failed deliveries

**Database**
- C-01. `delivery_settings.run_times` (or table `delivery_run_time`) and the routing settings (section 2).
- C-02. New tables:
  - `delivery_run` (date, time, status, planned_at)
  - `route` (run, driver, vehicle, status, length_km, minutes)
  - `route_stop` (route, seq, kind `pickup` | `drop`, shop_id | order_id, status, times)
  - `route_bag` (stop, parcel, state)
- C-03. Order: `delivery_attempts`, state `could_not_deliver`.
- C-04. Drop `driver_round`, `round_stop`, `round_package`, `round_sequence_waiver`, `dispatch_wave`, `hub_checkin`, `delivery_collection_run`, `driver_zone_capability`, `assignment_exclusion`, `package_hold`; the functions `round_opens_at`; and the columns `planning_lead_min`, `per_stop_allowance_min`, `load_overdue_min`, `checkin_overdue_min`.

**Backend - engine**
- C-05. New `shared/src/routing/`: pure F4 (group, count, sweep, route, 2-opt, improve). No I/O.
- C-06. Unit tests:
  - one or two warehouses, a mixed order
  - van full, chilled and frozen
  - one driver, no driver
  - a block bigger than a van
  - same input gives the same output
  - 500 drops in under 3 s

**Backend - fleet**
- C-07. Run scheduler (EventBridge each minute → due runs): gather complete orders → engine → write routes in one transaction → announce → push to drivers.
- C-08. After the last run: incomplete orders → exceptions.
- C-09. Delete routes: `hub/*`, `delivery-slots` (3), `delivery-days` (old 4), `dispatch/windows`, `waive-sequence`, `capabilities` (3), `readiness`, and the old `dispatch/*` round routes and planner.
- C-10. New routes:
  - run times and routing settings (GET/PUT)
  - `GET /fleet/v1/runs?date=`
  - `GET /fleet/v1/routes/{id}`
  - `POST move-drop` (to another route)
  - `POST /fleet/v1/runs/{id}/replan` (not started only)
  - exceptions: move to the next day, cancel and refund
- C-11. Delete `fleet/src/planner`, `hub`, `slots`, `deliverydays` (old), `capabilities`, `sequence`, `readiness`, `holdings` if hub-only, and the shared `hub-checkin.ts`, `hub-sort.ts`, `round-stage.ts`, `shop-collection.ts`, `collection-deadline.ts`, `driver-work.ts`, `held.ts`.

**Backend - driver**
- C-12. Delete `collection/*`, `hub/checkin`, `delivery/runs/{id}/load` (if replaced) and `return`.
- C-13. New:
  - `GET /driver/v1/route` (today's)
  - `POST stops/{id}/arrive`
  - `POST stops/{id}/pickup` (scan every bag; 409 `parcels_unaccounted`)
  - `POST stops/{id}/deliver` (proof)
  - `POST stops/{id}/fail` (reason, evidence)
- C-14. Failed drop: bags → `returning`, `delivery_attempts` + 1, notify the customer.
- C-15. Return scan at the warehouse (B-12): bags → `returned` → order to the next delivery day (F1, ignoring the limit) → ready for that day's runs.
- C-16. Attempt = limit: "Could not deliver", items refunded automatically (fee kept), notify the customer, warehouse disposes.
- C-17. Keep: duty, vans, vehicle check, PIN, Effy phones, proof photos, notifications, history.

**Driver app**
- C-18. Delete the `collection` feature, the hub screens and the "At hub" and collection words.
- C-19. Route screen: pickup stops (warehouse, address, bags to scan) → drop stops (address, notes, proof, fail). Today: the next run or "No route yet".
- C-20. Update `driver-guard.sh`, `check-driver-delivery-words.sh`, the history screen and the notification wording (route assigned, route changed).

**Back-office**
- C-21. Dispatch page: today's runs → routes per driver (stop list, km, minutes, kg) → move a drop, re-plan.
- C-22. Exceptions page: incomplete after the last run, failed, could not deliver.
- C-23. Settings › Routing page. Remove the Hub page and the driver area permissions in driver profiles. Tours.

**Review sets (129)**
- C-24. Rebuild the demo work on routes: a demo warehouse per set, demo routes. Update `review-ready`, `review-check` and `seed-fleet`.

**Platform**
- C-25. Live kinds: `routes`, `batch`. Update `change-map.guard` and `features/live/routes.ts`.
- C-26. Alarms: run planning failed; exceptions above a threshold.
- C-27. Gateway: recount. If staff is above 75%, move fleet delivery routes to the catalogue gateway. Update `gateway-capacity.contract.test.ts` and `path-assignment.md`.
- C-28. Erasure: the new tables pass `erasure.container.test.ts`.
- C-29. Deploy order (operator): migration → fleet → driver → shop → orders → back-office → driver app.

### Spec D - Cleanup

- D-01. Dead-word search over code and tests: `slot`, `window`, `hub`, `collection run`, `consignment`, `override`, `stock_hold`, `today_offered`, `zone group`, `asap`, `any_time`. Delete what is left.
- D-02. Delete unused shared-types exports, API-client methods and Kotlin DTOs.
- D-03. Delete the spec folders 061, 062, 063, 069, 072, 073, 076, 077, 078, 079, 080, 081, 082, 083, 085, 088, 093, 097, 114, and their `FEATURE-HISTORY.md` entries.
- D-04. Delete `docs/archive/delivery-model-v1.md`, `docs/logistics-engine-architecture.md`, `docs/delivery-console-guide.md`, `docs/delivery-review/` and `docs/prd/2026-10-delivery-model-v2-backlog.md`.
- D-05. Rewrite `CLAUDE.md` (what Effy is, delivery model, coverage, fee, windows → days, driver operations, courier, feature list), `ARCHITECTURE.md` and `docs/api/path-assignment.md`. Remove the "decided, not built" note.
- D-06. Collapse all migrations into one new baseline.
- D-07. Rebuild the seeds: warehouses with lat/lng, products per warehouse, postcode list, plans, settings, drivers, vans.
- D-08. Full run: unit, container, every guard, both app builds, gateway count.
- D-09. Operator: wipe the dev DB → `db-up` → seed → deploy everything.
- D-10. Operator walk:
  - before and after 11:00
  - a chosen day
  - full day
  - courier
  - can't supply
  - a two-warehouse order waiting for its other half
  - main and late run
  - failed delivery three times

---

## 7. Assumptions to confirm during specs
- One quarters point for all drivers (not each driver's home).
- Effy's goods margin covers free-over $99 (otherwise raise it to $120-150).
- The courier ≤3 kg price ($18) is an estimate. Check it against your Australia Post business rate.
