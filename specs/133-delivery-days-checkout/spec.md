# Feature Specification: Delivery Days and Checkout

**Feature Branch**: `133-delivery-days-checkout`

**Created**: 2026-12-17

**Status**: Draft (clarified 2026-12-17)

**Programme**: Warehouse model, spec A of four (A delivery days and checkout · B warehouse console · C runs, routes and
drivers · D cleanup). Source: [docs/prd/2026-12-warehouse-prd.md](../../docs/prd/2026-12-warehouse-prd.md) - decisions
D1-D19 as they apply here, section 2 (settings), formulas F1-F3 and F5, section 4 (launch values), section 5 (words),
backlog tasks A-01 to A-47. Constitution v4.8.0.

**Input**: User description: "Spec A of the warehouse programme: delivery days and checkout. One daily cut-off (default
11:00): paid before it, delivered today; after it, the next delivery day. The customer may choose a later day instead (up
to N days ahead) and is always told the day. No time windows, slots, 'any time', ASAP or Same-day/Standard sections. A
daily order limit (default 1,000); a full day moves to the next open day. Closed weekdays and dates stay; a warehouse's own
closed days and pause also skip a day for baskets containing its products. A postcode on the list is delivered by Effy;
off the list, courier - offered only if the customer accepts it, handled by hand; otherwise refused with the one sentence.
Fee plans stay (many per kind, one active, edited, activated and simulated in back-office); no surcharges; the courier fee
is per parcel and shown as one line. Stock never blocks a sale: only a manual 'unavailable' hides a product or size; stock
goes down to zero and the shortfall is 'to buy'. Every value is configurable. No legacy: everything the old model needed
is deleted outright; dev data may be cleared."

## Background

**Today.** A customer buying from Effy picks one delivery *window* - a time band today ("Same-day delivery") or on one of
the next few days ("Standard delivery") - or, for a later day, "any time" or "as soon as possible". Windows have their own
cut-offs, limits and surcharges; delivery today costs more; each postcode can have "today" switched off; postcodes sit in
groups. Off the postcode list, a courier delivers through a catalogue of courier services, consignments, labels and two
collection routes (via the hub or picked up from the supplier), and back-office can move a paid order between Effy and a
courier. At checkout, a product with nothing on the shelf cannot be sold, and stock is held for every customer who starts
paying.

**What changed.** Effy no longer onboards shops (constitution v4.8.0). Its own warehouses fill every order: staff take
items from the shelf or buy them from suppliers after the day's cut-off, so the shelf count no longer limits what can be
sold. Drivers collect from the warehouses and deliver straight to customers. Delivery is planned by the *day*, not the
hour.

**The idea.** One rule decides the day: pay before the daily cut-off and it arrives today; after it, on the next delivery
day. The customer can pick a later day instead and is always told, in plain words, which day it is. Each day takes a
limited number of orders; a full or closed day moves to the next open one. The fee is one sum per order with no
surcharges. Postcodes off the list may be offered a courier, sent by hand, at a per-parcel price the customer accepts
before paying. Anything only the old model needed - windows, slots, surcharges, groups, courier services and
consignments, the move between Effy and courier, stock holds and stock-based "out of stock" - is removed, not hidden.

## Clarifications

### Session 2026-12-17

- Q: Do a paused or closed warehouse's products stay on sale (only the day moves)? → A: No. They are **off sale while the
  warehouse is paused and on its closed days**, as today. Its closed days also skip a delivery day for baskets that
  contain its products.
- Q: Do courier orders count toward the daily order limit? → A: **No.** The limit measures Effy's own delivery capacity;
  courier orders have no delivery day.
- Q: How is courier delivery switched on and off? → A: **Its own on/off switch** in Settings › Delivery fees. Courier is
  offered only while the switch is on **and** a courier plan is active.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pay before the cut-off, get it today (Priority: P1)

At 09:40 a customer in a listed postcode opens checkout. The delivery step says "Arrives today" and, under it, "Order
within 1 h 20 m for today". They pay at 09:45. The confirmation, the order page, the receipt email and the order list all
say "Arrives today" (and, from tomorrow on, the date it was delivered or due). A second customer opens checkout at 11:05:
the step says "Arrives tomorrow" and shows no countdown.

**Why this priority**: this is the whole promise of the new model and the path almost every order takes. Without it
nothing can be bought.

**Independent Test**: with a test clock, check out before and after the cut-off for a listed postcode; the day shown at
each step, stored on the order and repeated in every later view is the one the rule gives.

**Acceptance Scenarios**:

1. **Given** the time is before today's cut-off, today is an open delivery day, today is not full and no warehouse in the
   basket is closed or paused today, **When** the customer opens the delivery step, **Then** it says "Arrives today" and a
   countdown to the cut-off ("Order within 1 h 20 m for today").
2. **Given** the time is at or after today's cut-off, **When** the customer opens the delivery step, **Then** it offers the
   next delivery day after today ("Arrives tomorrow", or "Arrives Fri 19 Dec" when that day is not tomorrow), with no
   countdown.
3. **Given** the customer keeps the offered day and pays, **When** the order is created, **Then** it carries that delivery
   day and the record that the customer kept the next day; every customer view of the order names that day in the same
   words.
4. **Given** the customer was shown "Arrives today" at 10:59 and presses Pay at 11:00, **When** payment starts, **Then** it
   is refused before any money moves, the step now shows the new day, and the customer must confirm again.
5. **Given** a closed weekday, a closed date, or one of the closed days of a warehouse in the basket on the candidate day, **When**
   the day is worked out, **Then** that day is skipped and the next open day is offered.
6. **Given** a warehouse is paused, or today is one of its closed days, **When** a customer browses, **Then** its products
   are off sale (shown unavailable, cannot be added or paid for) until the pause ends or the closed day passes.

---

### User Story 2 - Choose a later day (Priority: P1)

A customer wants their order on Saturday. On the delivery step they tap "Choose another day", see the days they can pick
(from the next delivery day up to seven days from today, closed and full days not offered), choose Sat 20 Dec and pay. The
fee is the same as for the next day. The order and every message about it say "Arrives Sat 20 Dec".

**Why this priority**: the operator chose a customer-chosen later day as part of the core promise (D7); people plan
grocery deliveries around being home.

**Independent Test**: open the day chooser for a basket and address, check the days offered against the settings, choose
one, pay, and confirm the order carries that day and the same fee as the next day.

**Acceptance Scenarios**:

1. **Given** the days-ahead setting is 7, **When** the customer opens "Choose another day", **Then** it offers every open,
   not-full day from the next delivery day to today plus 7 days, and no other day.
2. **Given** the customer chose a later day, **When** they pay, **Then** the order carries that day and the record that
   the customer chose it, and the fee is identical to the fee for the next day.
3. **Given** the chosen day fills up while the customer is paying, **When** payment starts, **Then** it is refused before
   any money moves with "That day is now full", and the step offers the days still open.
4. **Given** the chosen day was closed by staff while the customer was paying, **When** payment starts, **Then** it is
   refused before any money moves, and the customer is asked to choose again.
5. **Given** the customer changes their mind and goes back to the next day, **When** they pay, **Then** only one place is
   held for the order, on the day finally paid for.

---

### User Story 3 - A full day moves to the next open day (Priority: P1)

The daily order limit is 1,000. At 10:30 the 1,000th order for today is paid. A customer who opens checkout at 10:31 is
told "Arrives tomorrow" even though it is before the cut-off. Two customers who pressed Pay at the same moment for the
last place today: one gets it, the other is told today is now full and offered the next day.

**Why this priority**: the limit is what keeps a day's promise deliverable; a limit that lets two buyers through for the
last place breaks the promise to both.

**Independent Test**: set a small limit, fill the day, and race several payments for the last places; exactly the limit
are accepted for the day, the rest are offered the next open day.

**Acceptance Scenarios**:

1. **Given** today's paid orders plus orders in payment for today have reached the daily limit, **When** a customer opens
   the delivery step before the cut-off, **Then** today is not offered and the next open day is.
2. **Given** many customers start paying for the same day's last places at the same moment, **When** their payments start,
   **Then** exactly as many succeed as there are places left; the others are refused before any money moves and offered
   the next open day.
3. **Given** a customer started paying and abandoned the payment, **When** the unpaid order is closed by the regular
   clean-up, **Then** its place on that day is given back.
4. **Given** a paid order is cancelled, **When** it is cancelled, **Then** it no longer counts toward its day.
5. **Given** staff raise the limit for a day that was full, **When** the next customer opens checkout, **Then** that day
   is offered again.

---

### User Story 4 - The fee is one honest sum (Priority: P1)

A customer whose basket is $35 and 6 kg, in a postcode 8 km from Effy's pricing point, sees: "Delivery $9.00" and "Small-order
fee $5.00". With $120 in the basket the fee is "Free delivery". Choosing a later day changes nothing. The amounts shown
are exactly the amounts charged.

**Why this priority**: the fee is charged on every order; a wrong or changing fee is a broken promise and a refund.

**Independent Test**: compute fees for a grid of distances, weights and basket values with the active Effy plan and
compare them with the formula; the checkout shows and charges the same amounts.

**Acceptance Scenarios**:

1. **Given** the active Effy plan, **When** a fee is worked out, **Then** it is the base plus the distance band of the
   postcode's distance from the pricing point plus the weight band of the whole order, rounded up to the rounding step and
   held between the floor and the cap.
2. **Given** the basket (items after promotions, never reduced by points) is at or above the plan's free-over amount,
   **When** the fee is worked out, **Then** delivery is free and shown as "Free delivery".
3. **Given** the basket is below the small-order threshold, **When** the fee is worked out, **Then** the small-order fee is
   added after rounding and the cap, shown as its own "Small-order fee" line.
4. **Given** any day or time of day, **When** the fee is worked out, **Then** it is the same: there is no surcharge for
   today, a weekday or a chosen day.
5. **Given** the fee changed between what the customer saw and the moment they pressed Pay (a plan was activated, the
   basket changed), **When** payment starts, **Then** it is refused before any money moves and the new fee is shown.
6. **Given** a delivery promotion applies, **When** the fee is shown, **Then** it reduces the fee as promotions do today.

---

### User Story 5 - Outside the list: courier, if the customer accepts (Priority: P2)

A customer in a postcode not on Effy's list reaches the delivery step. Instead of a day, a panel says "Courier delivery -
usually 3-5 business days", one line "Courier delivery $18.00", and asks them to accept courier delivery before paying.
They accept and pay. Their order says courier delivery with the same estimate, never a day. A customer at an address with
a postcode that cannot be served at all sees the one refusal sentence and cannot pay.

**Why this priority**: it widens who can buy without promising what Effy's drivers cannot do; it is rarer than Effy
delivery, so it follows the P1 path.

**Independent Test**: check out to an unlisted postcode with courier available, then with courier unavailable; the first
shows the panel and requires acceptance, the second shows the refusal sentence.

**Acceptance Scenarios**:

1. **Given** the address's postcode is on the list, **When** the delivery step opens, **Then** only Effy delivery is
   offered - never a courier.
2. **Given** the postcode is not on the list and courier delivery is available, **When** the delivery step opens, **Then**
   it shows the courier estimate (always said as an estimate), one fee line and a clear accept step; Pay is not possible
   until the customer accepts.
3. **Given** the postcode is not on the list and courier delivery is not available, **When** the delivery step opens,
   **Then** the one refusal sentence is shown and Pay is not possible.
4. **Given** a courier order, **When** the fee is worked out, **Then** each warehouse's items travel as their own parcels
   (split by the maximum parcel weight, the weight shared evenly), each parcel is priced at the base plus its weight band,
   the total is rounded up and held between the floor and the cap, made free if the plan has a free-over amount and the
   basket reaches it, and is shown as ONE "Courier delivery" line with no parcel count.
5. **Given** a paid courier order, **When** the customer views it, **Then** it says courier delivery and the estimate it
   was sold with, even if the estimate wording is later changed.
6. **Given** the customer was shown Effy delivery and the address's answer changed to courier (or the other way) before
   Pay, **When** payment starts, **Then** it is refused before any money moves and the step shows what is now offered.

---

### User Story 6 - Stock never blocks a sale (Priority: P2)

A customer adds six jars of ghee; the warehouse's shelf count says two. The customer can buy all six. After payment the
shelf count is zero, not minus four, and the order records that four jars are "to buy". Only when warehouse or Effy staff
mark the product or one of its sizes unavailable is it hidden and refused.

**Why this priority**: Effy buys from suppliers after the cut-off (D17); turning away sales because of a shelf count would
lose orders the business can fill.

**Independent Test**: sell more than the shelf count of a product; payment succeeds, the shelf count stops at zero and the
order line carries the shortfall. Mark a size unavailable; it disappears from every surface and a checkout that showed it
is refused.

**Acceptance Scenarios**:

1. **Given** a product and size that are on sale, **When** its shelf count is zero or below what the customer wants,
   **Then** it is still shown, can be added to the cart and paid for, on the website, in the app, in saved items and lists.
2. **Given** an order is paid, **When** stock is taken, **Then** each item's shelf count goes down by the quantity but no
   lower than zero, and the shortfall is recorded on that order item as its "to buy" quantity.
3. **Given** staff mark a product or size unavailable, **When** a customer views it anywhere, **Then** it is shown as
   unavailable and cannot be bought; a checkout that showed it before the change is refused before any money moves.
4. **Given** checkout, **When** payment starts, **Then** no stock is reserved for the customer: nothing is held and no
   other customer is affected by someone else's unfinished payment.

---

### User Story 7 - Back-office sets the day rules (Priority: P1)

An operations manager opens Settings › Delivery days and sees the cut-off (11:00), the daily order limit (1,000), the days
a customer may choose ahead (7), the delivery attempts limit (3), the closed weekdays and the closed dates. They add 25
December as a closed date with a note. From that moment no customer is offered 25 December.

**Why this priority**: every value in the rule must be the business's to set (D13 and section 2) - otherwise the first
holiday or busy week needs a code change.

**Independent Test**: change each setting and confirm the next checkout follows it.

**Acceptance Scenarios**:

1. **Given** a manager on Settings › Delivery days, **When** they change the cut-off, daily limit, days ahead, attempts
   limit, closed weekdays or closed dates, **Then** the change is saved, recorded in the settings' activity log, and the
   next customer quote follows it.
2. **Given** a value outside its allowed range (a limit below 1, days ahead below 0 or above its maximum, every weekday
   closed), **When** they save, **Then** it is refused with a sentence saying what is allowed.
3. **Given** a closed date is added for a day that already has paid orders, **When** it is saved, **Then** the manager is
   told how many paid orders are on that day (they keep their day until staff change it), and no new customer is offered
   it.
4. **Given** staff who are not managers, **When** they open the page, **Then** they can read it but not change it, as for
   every settings page today.

---

### User Story 8 - Back-office prices delivery with plans and a simulator (Priority: P1)

The manager opens Settings › Delivery fees. There are Effy plans and courier plans; one of each is active. They copy the
active Effy plan into a draft, raise the free-over amount to $120, try it in the simulator - a 12 km postcode, a $85 basket,
14 kg - which shows the fee lines next to the estimated cost per drop ($10.80 from the cost model), then activate it. The
next quote uses the new plan; orders already paid keep the fee they were charged.

**Why this priority**: the fee is the business's main lever on margin; the operator decided plans and the simulator stay
(D13) with every value editable.

**Independent Test**: create, edit, simulate and activate an Effy plan and a courier plan; quotes follow the active plans
and the simulator's numbers match the formula.

**Acceptance Scenarios**:

1. **Given** the Delivery fees page, **When** a manager creates or edits a draft Effy plan, **Then** they can set the base,
   distance bands, weight bands, rounding step, floor, cap, free-over amount, small-order threshold and small-order fee.
2. **Given** a draft courier plan, **When** a manager edits it, **Then** they can set the per-parcel base, weight bands,
   rounding step, floor, cap, maximum parcel weight and an optional free-over amount.
3. **Given** a draft plan, **When** a manager activates it, **Then** it becomes the one active plan of its kind, the
   previous one stops being active, the change is recorded, and a plan that cannot price every case (no weight bands, no
   open-ended distance band, amounts that do not fit the rounding step, a courier top weight band below the maximum parcel
   weight) is refused with the reason.
4. **Given** the simulator, **When** the manager enters a postcode or distance, a basket value and weights (per warehouse,
   for courier), **Then** it shows the fee lines the customer would see and, for Effy, the estimated cost per drop from
   the cost model and the difference between fee and cost.
5. **Given** the cost model (driver cost per hour, van cost per hour, drops per hour), **When** the manager edits it,
   **Then** only the simulator uses it - never a customer's fee.
6. **Given** the courier switch, **When** the manager turns it off, **Then** no new checkout is offered courier delivery
   (unlisted postcodes get the refusal sentence), paid courier orders are unaffected, and the active courier plan stays
   active for when it is turned back on.
7. **Given** the pricing point and the courier estimate wording, **When** the manager changes them, **Then** new quotes use
   them; moving the pricing point recalculates every computed postcode distance on the list and leaves hand-entered
   distances as they were.

---

### User Story 9 - Back-office keeps one flat postcode list (Priority: P2)

The manager opens Coverage. It is one list of postcodes, each with its distance from the pricing point (computed or entered
by hand). They add three postcodes, import forty more from a file, remove one, and check an address with the postcode
checker, which answers "Delivered by Effy", "Courier delivery" or "Not delivered". There are no groups, no "today" switch
and no courier exclusions.

**Why this priority**: the list decides who delivers; without groups and per-postcode switches it is simpler, but it must
still be maintained.

**Independent Test**: add, import, remove and check postcodes; checkout follows the list at once.

**Acceptance Scenarios**:

1. **Given** the Coverage page, **When** a manager adds or imports postcodes, **Then** each is added once with a computed
   distance, or flagged for a hand-entered distance when it cannot be computed; duplicates and malformed postcodes are
   reported, not added.
2. **Given** a postcode is removed, **When** a customer in it next checks out, **Then** they are offered courier delivery
   if it is available, otherwise the refusal sentence.
3. **Given** the postcode checker, **When** a manager enters a postcode, **Then** it gives the same answer checkout would.

---

### User Story 10 - Staff change an order's day (Priority: P2)

A customer calls: they will be away on Friday. A customer service agent opens the order in back-office, chooses "Change
day", picks Monday, gives a reason and confirms. The order now says Monday everywhere, the order's activity log records who
changed it, from what, to what and why, and the customer is told "Your delivery day changed" with the new day.

**Why this priority**: the old move/re-time tools are deleted; staff still need one way to fix a day, but it is rare.

**Independent Test**: change a paid Effy order's day in back-office; the order, its log, the customer's views and the
customer's notification all follow.

**Acceptance Scenarios**:

1. **Given** a paid Effy order not yet with a driver, delivered or cancelled, **When** staff choose "Change day", **Then**
   they are offered open days only (closed weekdays, closed dates and days a warehouse in the order is closed or paused are
   not offered), including days that are full - the daily limit does not bind staff.
2. **Given** staff confirm a new day with a reason, **When** it is saved, **Then** the order carries the new day, it counts
   toward the new day instead of the old one, the activity log records the change, open screens update without a reload,
   and the customer receives a "Your delivery day changed" notification naming the new day.
3. **Given** a courier order, **When** staff open it, **Then** "Change day" is not offered.
4. **Given** the order page, **When** staff look at the delivery section, **Then** it shows the delivery day, who delivers
   (Effy driver or Courier) and the fee lines - and no window, move-to-courier or courier-service actions.

---

### User Story 11 - What the customer reads afterwards (Priority: P2)

The confirmation email, the receipt, the order list and the order page on the website and in the app all describe delivery
the same way: "Arrives today", "Arrives tomorrow", "Arrives Fri 19 Dec", or the courier sentence. The terms of sale explain
the delivery promise, the courier option, the attempts rule and what happens when Effy cannot supply.

**Why this priority**: the promise must read the same everywhere it is repeated; the terms must match what the platform
does before it goes to the stores.

**Independent Test**: place an Effy order and a courier order and read every surface and email; the words match the one
list.

**Acceptance Scenarios**:

1. **Given** an Effy order, **When** it is shown on any customer surface or in any customer email, **Then** the day is said
   in the words of the one list, relative to Effy's clock ("today" and "tomorrow" only when true on the day it is read;
   otherwise the short date).
2. **Given** a courier order, **When** it is shown anywhere, **Then** it says courier delivery with the estimate it was sold
   with and never a day.
3. **Given** the terms of sale, **When** a customer reads them, **Then** they state the delivery-day promise and the
   cut-off, that courier delivery is an estimate offered outside the list, that after the attempts limit an undeliverable
   order is not delivered and its items are refunded but the delivery fee is kept, and that an order Effy cannot supply is
   cancelled and fully refunded - with every wording that needs legal review marked as a gap.

---

### Edge Cases

- **Cut-off boundary**: a payment started at exactly the cut-off counts as after it. The countdown never shows "0 m"; it
  disappears at the cut-off and the step changes to the next day without a reload.
- **Daylight-saving change**: the cut-off is a time on Effy's clock; on the days clocks change it still falls at the set
  local time, and "today"/"tomorrow" follow Effy's clock, never the device's.
- **Customer in another time zone**: words and the countdown follow Effy's clock.
- **Every day ahead closed or full**: the next delivery day is searched beyond the days-ahead range (the customer is still
  always offered a day); only the chooser is limited to days ahead. If no open day exists within a long horizon (for
  example a long run of closed dates), checkout says no delivery day is available and Pay is not possible.
- **A warehouse is paused while a customer has its products in the cart**: they show as unavailable; a checkout that
  showed them before the pause is refused at payment.
- **Basket spans two warehouses, one closed on Friday**: Friday is skipped for that basket only; a basket from the other
  warehouse alone can still have Friday.
- **Basket changes after the day was shown** (an item from a warehouse closed that day is added): the day is worked out
  again before payment; a change refuses payment and shows the new day.
- **Retried or repeated Pay presses**: the same order never holds two places; a retried payment start does not count twice.
- **Review-set orders** (129): they are paid with points, have no packages and never count toward a day's limit.
- **Basket heavier than the top Effy weight band**: the heaviest band applies, as today.
- **Courier parcel exactly at the maximum weight**: one parcel; one gram more makes two, each half the weight.
- **Courier delivery switched off while a customer is on the courier panel**: payment is refused and the refusal sentence
  shown.
- **A closed date added for a day that has paid orders**: those orders keep their day; staff are told the count and change
  them one by one if needed.
- **Settings changed during the day** (cut-off moved from 11:00 to 10:00 at 10:30): the new cut-off applies to every quote
  and payment start from then on; orders already paid keep their day.
- **A size marked unavailable after it was paid for**: the paid order is unaffected; what happens to it is the warehouse's
  (spec B).
- **Shelf count already zero**: payment still succeeds; the whole quantity is "to buy".
- **The pricing point moved**: computed distances change and new quotes follow; orders already paid keep their fee.
- **A postcode removed while a customer is mid-checkout**: the address's answer changes; payment is refused and the new
  answer is shown.

## Requirements *(mandatory)*

### Functional Requirements

**The delivery day (F1)**

- **FR-001**: The platform MUST work out the next delivery day for a basket and address with one rule, in one place: start
  from today if now is before today's cut-off, otherwise tomorrow; skip any day that is a closed weekday, a closed date,
  full, or a day on which a warehouse with products in the basket is closed or within a pause already set for it (a pause
  that starts later); the first day left is the next delivery day. Every surface MUST show the day this rule gives and no surface may work it out another way.
- **FR-001a**: A warehouse's products MUST be off sale while the warehouse is paused and on each of its closed days (the
  rule as built today), on every customer surface. A paused warehouse's products therefore never reach a payment; a basket
  that held them before the pause is refused at payment as "item unavailable" (FR-018).
- **FR-002**: The platform MUST offer the customer the choosable days: every open, not-full day from the next delivery day
  to today plus the days-ahead setting.
- **FR-003**: A day is full when its paid orders plus orders in payment for it reach the daily order limit. Review-set
  orders, courier orders and cancelled orders do not count: the limit measures Effy's own delivery capacity.
- **FR-004**: The search for the next delivery day MUST NOT be limited by the days-ahead setting, but MUST stop at a fixed
  horizon; when no open day is found (for example a long run of closed dates), checkout MUST say no delivery day is
  available and refuse payment.
- **FR-005**: The customer MUST always be told the day before paying, and the order MUST store the delivery day and whether
  the customer kept the next day or chose a later one. A paid Effy order MUST always have a delivery day.
- **FR-006**: All delivery days, cut-offs and words MUST be on Effy's clock (the operating time zone), including across
  daylight-saving changes.

**Holding a place on the day**

- **FR-007**: When payment starts, the platform MUST hold one place for the order on its day, so it counts toward that
  day's limit. Two payment starts competing for a day's last place MUST NOT both succeed.
- **FR-008**: The place MUST be confirmed when the payment succeeds, moved if the same order starts payment again for
  another day (never two places for one order), and given back when an unpaid order is abandoned by the regular clean-up
  or a paid order is cancelled.

**Effy delivery fee (F2)**

- **FR-009**: The Effy fee MUST be: the plan's base + the distance band of the postcode's distance from the pricing point +
  the weight band of the whole order's weight (the heaviest band beyond the top), rounded up to the rounding step, held
  between the floor and the cap. When the basket (items after promotions; points never reduce it) is at or above the
  free-over amount the fee MUST be zero. When the basket is below the small-order threshold the small-order fee MUST be
  added after rounding and the cap. The lines shown MUST be from: "Delivery", "Small-order fee", "Free delivery" (and "Courier delivery" for courier).
- **FR-010**: There MUST be no surcharge of any kind - no window, "today", weekday or chosen-day surcharge; a chosen later
  day MUST cost the same as the next day.

**Courier (D11, D12, F3)**

- **FR-011**: The answer for an address MUST be one of three, from the postcode alone: on the list → **Effy**; not on the
  list and courier delivery available → **Courier**; otherwise → **None**, with the one refusal sentence (unchanged).
- **FR-012**: Courier delivery is available only while its on/off switch (Settings › Delivery fees) is on **and** a
  courier plan is active. Turning the switch off MUST NOT deactivate the plan; activating a plan MUST NOT turn the switch
  on. Exactly one courier plan stays active as for Effy plans.
- **FR-013**: A courier order MUST be offered only after the customer accepts it explicitly on the delivery step; payment
  MUST NOT start without that acceptance.
- **FR-014**: The courier fee MUST be worked out per parcel: each warehouse's items form ceil(weight ÷ maximum parcel
  weight) parcels with the weight shared evenly; each parcel costs the base plus its weight band; the sum is rounded up to
  the step and held between the floor and the cap; it is zero if the plan has a free-over amount and the basket reaches
  it. It MUST be shown as ONE line, "Courier delivery", and nothing may tell the customer how many parcels or warehouses
  there are.
- **FR-015**: The courier estimate MUST be one configurable wording, always said as an estimate ("Courier delivery -
  usually 3-5 business days"); a courier order MUST keep the wording it was sold with.
- **FR-016**: A courier order MUST NOT carry a delivery day, MUST NOT be offered a day, and MUST NOT be moved to Effy
  delivery or back. There are no courier services, consignments, labels or collection routes; sending is by hand
  (spec B).

**Checkout**

- **FR-017**: The quote for a basket and address MUST return, for Effy: the next delivery day, the choosable days and the
  fee lines; for Courier: the estimate and the fee lines; for None: the refusal. It MUST carry no package or warehouse
  list.
- **FR-018**: When payment starts, the checkout MUST send what it showed - who delivers, the delivery day and whether it was
  kept or chosen (Effy), the fee lines and the item lines - and the platform MUST refuse, before any money moves and
  writing nothing, with a distinct reason when:
  - the day shown is no longer the next delivery day (a kept day) or no longer choosable for a reason other than being
    full (a chosen day) → **delivery day changed**;
  - the chosen or kept day is now full → **day full**;
  - who delivers is no longer the same → **delivery type changed**;
  - the fee is no longer the same → **delivery fee changed**;
  - an item shown has since gone off sale - marked unavailable by staff, or its warehouse paused or closed today →
    **item unavailable** (never because of the shelf count).
  Each refusal MUST show the customer the current answer so they can confirm again.
- **FR-019**: The paid order MUST store who delivers, the delivery day (Effy), the customer's choice (Effy), the courier
  estimate (courier), and the fee breakdown with the lines the customer saw.
- **FR-020**: The delivery step on the website and in the app MUST show: for Effy, the next day in the one list's words, the
  countdown to the cut-off only while today is the next delivery day, and "Choose another day" opening the choosable days
  (a sheet in the app); for Courier, the estimate, the one fee line and the accept step; for None, the refusal sentence.
  While it loads, it MUST show the step's own shape, not a generic spinner.
- **FR-021**: There MUST be no time windows, slots, "any time", "as soon as possible", or "Same-day delivery" / "Standard
  delivery" sections anywhere a customer looks.

**Stock (D17)**

- **FR-022**: A product and size MUST be on sale when, and only when, both are active (not marked unavailable), their
  warehouse is active, not paused and not closed today (FR-001a), and the product is otherwise sellable under the existing
  catalogue rules. The shelf count MUST NOT hide, disable or refuse anything
  on any customer surface - product pages, lists, search, cart, saved items, lists and checkout.
- **FR-023**: At payment, each item's shelf count MUST go down by its quantity but never below zero, and the shortfall MUST
  be recorded on the order item as its "to buy" quantity.
- **FR-024**: No stock MUST be reserved at checkout; the hold time setting and any "held by other customers" figure MUST be
  removed.

**Back-office: settings**

- **FR-025**: Settings › Delivery days MUST let managers set: the cut-off time, the daily order limit, the days a customer
  may choose ahead, the delivery attempts limit, the closed weekdays and the closed dates (each with an optional note).
  Values MUST be checked against their allowed ranges and every change recorded in the settings' activity log.
- **FR-026**: Settings › Delivery fees MUST keep fee plans: many per kind (Effy, courier), exactly one active per kind,
  created, edited as drafts, activated and simulated; activation MUST refuse a plan that cannot price every case and say
  why. The courier plan MUST have a maximum parcel weight (launch 22 kg) whose value its top weight band covers.
- **FR-027**: Settings › Delivery fees MUST also hold the courier delivery on/off switch (FR-012), the pricing point (the
  place distances are measured from), the courier estimate wording, and the cost model (driver cost per hour, van cost per hour, drops per hour). Cost per drop =
  (driver cost per hour + van cost per hour) ÷ drops per hour, shown only in the simulator beside the fee.
- **FR-028**: Moving the pricing point MUST recalculate every computed postcode distance at once and leave hand-entered
  ones; activating a plan or moving the point MUST NOT change any paid order's fee.

**Back-office: coverage**

- **FR-029**: Coverage MUST be one flat list of postcodes with their distances: add, remove, import from a file, enter a
  distance by hand where it cannot be computed, and check a postcode (the same answer as checkout). There MUST be no
  postcode groups, no per-postcode "today" switch and no courier exclusions.

**Back-office: orders**

- **FR-030**: The order page MUST show the delivery day, who delivers ("Effy driver" / "Courier") and the fee lines, and
  offer "Change day" for paid Effy orders not yet with a driver, delivered or cancelled. Change day MUST require a reason,
  offer only open days (closed weekdays, closed dates and days a warehouse in the order is closed or paused excluded) and
  ignore the daily limit; it MUST be recorded in the order's activity log, update open screens without a reload, and
  notify the customer "Your delivery day changed" with the new day.
- **FR-031**: The order page MUST NOT offer re-timing, moving between Effy and courier, a courier collection route,
  consignments, labels, hand-off or arrival actions.

**Words**

- **FR-032**: Customer delivery words MUST come from one list, held identically on the website, in the app and in emails:
  "Arrives today", "Arrives tomorrow", "Arrives Fri 19 Dec" (short weekday, day, short month), "Order within 1 h 20 m for
  today" (hours and minutes; minutes only under an hour), "Choose another day", and the courier sentence "Courier delivery -
  usually 3-5 business days" (the estimate part from the setting). The refusal sentence stays the one sentence it is today.
- **FR-033**: Shops/warehouses and drivers MUST keep being told only "Effy driver" or "Courier" about who delivers.

**Notifications, emails, legal**

- **FR-034**: The confirmation and receipt emails MUST state the delivery day (or the courier sentence) in the one list's
  words. The customer MUST be notified when staff change the day, through their usual notification choices (inbox, push,
  email), as a service notification they cannot turn off.
- **FR-035**: The terms of sale MUST describe: the delivery-day promise and the cut-off; choosing a later day; courier
  delivery outside the list as an estimate; the attempts rule (after the limit the order is not delivered, items are
  refunded, the delivery fee is kept); and that an order Effy cannot supply is cancelled and fully refunded. Wording that
  needs legal review MUST be marked as a gap so it cannot be published to production unreviewed.

**Measurement**

- **FR-036**: Product analytics MUST record when a customer's delivery day is fixed at payment (kept the next day or chose
  a later one) and when checkout is refused (with the reason), with no personal data beyond what analytics already
  carries.

**Removal (no legacy)**

- **FR-037**: Everything only the old model needed MUST be removed outright, not hidden or kept for compatibility:
  delivery windows and slots (and their bookings, surcharges, cut-offs and limits), the "any time" window and ASAP, the
  Same-day/Standard split, per-package delivery promises, the "today" surcharge, the per-postcode "today" switch, postcode
  groups, courier services, consignments and their events and labels, courier hand-offs, courier collection routes and
  their history, courier exclusions, moving an order between Effy and courier and its compensation, stock holds and the
  hold time, the stock-based "out of stock" / "temporarily unavailable" states, the hub's location and the settings only
  the old model used (same-day preparation buffer, slot hold time, hub turnaround, look-ahead days, courier offered,
  courier when no windows, courier collection default, old-orders alert, ASAP estimate). Their back-office pages (slots,
  courier services, collection runs, coverage groups), staff actions, customer screens, words, test fixtures and checks
  MUST go with them.
- **FR-038**: Dev order data MUST be cleared as part of the change; no old order is converted.
- **FR-039**: Every guided tour on a changed back-office page MUST be rewritten (its version raised so staff see it again),
  and the tours of deleted pages deleted.
- **FR-040**: The rules that keep this model in one place MUST be checked automatically: one place works out the day; who
  delivers is read from the order, never re-derived; one coverage answer and one refusal sentence; every route that changes
  an order's day announces it to open screens.

**Launch values**

- **FR-041**: A fresh environment MUST start with: cut-off 11:00; daily limit 1,000; days ahead 7; attempts limit 3; no
  closed weekdays; courier delivery switched on; courier estimate "3-5 business days"; cost model driver $36/h, van $18/h, 5 drops/h; an active Effy
  plan - base $8.00; distance bands ≤6 km +$0, ≤10 +$1, ≤15 +$2, ≤20 +$3.50, ≤30 +$5, beyond +$8; weight bands ≤10 kg +$0,
  ≤20 +$1.50, ≤30 +$3, ≤45 +$5, ≤70 +$8, ≤100 +$12; step $0.50, floor $8, cap $25; free over $99; small-order fee $5
  under $40; an active courier plan - per-parcel base $11.50; weight bands ≤0.5 kg +$0, ≤3 +$6.50, ≤5 +$12.50,
  ≤10 +$18.50, ≤22 +$26.50; maximum parcel 22 kg; no free-over; rounding step $0.50, floor $11.50, cap $150 (the PRD
  gives none; see Assumptions); the pricing point and the postcode list. All of them MUST be editable in back-office afterwards.

### Key Entities *(include if feature involves data)*

- **Delivery day settings**: the cut-off, daily order limit, days ahead, delivery attempts limit, closed weekdays, courier
  on/off switch, courier estimate wording, pricing point and cost model. One set for the business.
- **Closed date**: a date no Effy delivery happens, with an optional note.
- **Warehouse closed day / pause** (existing): a warehouse's own closed dates and pause. While paused and on its closed
  days its products are off sale; its closed days also skip a delivery day for baskets with its products.
- **Fee plan**: Effy or courier; draft or active (one active per kind); base, distance bands (Effy), weight bands, rounding
  step, floor, cap, free-over, small-order threshold and fee (Effy), maximum parcel weight (courier).
- **Listed postcode**: a postcode on the coverage list and its distance from the pricing point, computed or hand-entered.
- **Order (delivery part)**: who delivers, the delivery day and the customer's choice (Effy), the courier estimate sold
  (courier), the fee breakdown and lines.
- **Day place**: an order's hold on its delivery day - held at payment start, confirmed at payment, released on abandonment
  or cancellation; what "full" counts.
- **Order item "to buy" quantity**: how much of the item was not on the shelf at payment.
- **Delivery day change**: who changed an order's day, from what, to what, why and when; never edited.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every test case in the day rule's table (before/at/after the cut-off, closed weekday, closed date, full
  day, a warehouse's closed day, daylight-saving days), the day shown at checkout, stored on the order and repeated on
  every surface and email is the same and matches the table - 100%.
- **SC-002**: With 50 payments started at once for a day with 10 places left, exactly 10 hold a place on that day and 40
  are refused and offered the next open day, in 20 repeated runs.
- **SC-003**: For a grid of at least 200 combinations of distance, weight, basket value and parcels, the fee shown, the fee
  charged and the simulator's fee equal the formula to the cent.
- **SC-004**: A customer can go from the delivery step to Pay with the default day in one tap, and with a chosen day in
  three taps or fewer.
- **SC-005**: No customer is ever charged a fee or promised a day different from what they saw: every such difference is
  refused before payment (0 mismatches between shown and charged across the test runs).
- **SC-006**: A product with a zero shelf count can be bought on every customer surface; after payment no shelf count is
  below zero and every shortfall appears as a "to buy" quantity.
- **SC-007**: Every value in Settings › Delivery days and Settings › Delivery fees can be changed by a manager in back-office
  and takes effect on the next quote, without a release.
- **SC-008**: A search of the customer surfaces, emails, back-office and the shared words finds no window, slot, "any
  time", ASAP, Same-day/Standard, "today" surcharge, courier service, consignment or stock-hold wording, screen or setting
  left behind.

## Assumptions

- **Programme order.** This is spec A. The warehouse console (batch, buy list, pack sheets, can't supply, courier "send by
  hand" and "Sent", package statuses) is spec B; runs, routes, drivers, failed deliveries and the attempts rule's
  behaviour are spec C; the final cleanup is spec D. Spec A only stores the attempts limit and states the rule in the terms.
- **The old driver operation stops working in dev between A and C.** Removing the hub location, collection runs and the
  per-package delivery promises leaves rounds and hub check-in without what they read; dev data is dummy and there is no
  production, so this is accepted rather than bridged.
- **Courier orders have no delivery day** and do not count toward the daily limit (Clarifications, 2026-12-17); they
  reach the warehouse's work by when they are paid (spec B).
- **A closed date added after orders were paid for that day** leaves those orders on their day; staff are told how many
  there are and move them with "Change day" (each customer is notified). The platform does not move them by itself.
- **"Unknown postcode"** in D11 means a postcode the platform's Australian place data does not know: it is never offered
  a courier and gets the refusal sentence. A known postcode off the list gets the refusal only while courier delivery is
  unavailable (FR-012).
- **"Kept" versus "chosen"**: the customer *kept* the next day unless they picked a later one in the chooser; picking the
  next day in the chooser counts as kept.
- **Staff change of day** offers days from the earliest day the rule allows (ignoring fullness) up to 30 days ahead; today
  only before the cut-off.
- **Closed weekdays and closed dates** keep the meaning they have today and are now the only business-wide closures.
- **A warehouse's pause** takes its products off sale (Clarifications, 2026-12-17), so the day rule never needs to skip a
  paused day; staff "Change day" still avoids days a warehouse in the order is paused or closed.
- **Promotions and points** work as today: delivery promotions reduce the fee; points are a way of paying and never reduce
  the basket used for free-over or small-order thresholds.
- **The order's limit in kilograms, van capacity and routing settings** are spec C; run times are listed in section 2 but
  belong to spec C (A-01 notes "run_times (in C)").
- **Courier plan step, floor and cap** are not in the PRD; the seed uses $0.50, $11.50 (one parcel's base) and $150, all
  editable.
- **The courier ≤3 kg price and the goods margin behind free-over $99** are the operator's to confirm (PRD section 7); the
  seed uses the PRD's values and both are editable.
- **Rollout (operator, never run by Claude)**: the data change (clears dev orders) → back-office's settings service →
  staff orders service → checkout service → catalogue service → website → back-office console → customer app. The app
  needs the checkout service first; the website and the checkout service go together.

## Backlog Coverage

Every task of spec A in the PRD backlog, and where its behaviour is specified (so `/speckit-plan` and `/speckit-tasks` miss
none).

| Tasks | Behaviour | Requirements |
|-------|-----------|--------------|
| A-01 | Day settings added, old-model settings removed (run times are spec C) | FR-025, FR-027, FR-037 |
| A-02 | Order stores its day and choice; a paid Effy order always has a day; old delivery columns removed | FR-005, FR-019, FR-037 |
| A-03, A-04, A-05 | Windows, slots, per-package promises, courier services/consignments/hand-offs/override/exclusions, groups and the "today" switch removed | FR-016, FR-029, FR-037 |
| A-06 | Three answers per postcode; courier availability (switch + active plan) | FR-011, FR-012, FR-027 |
| A-07 | No "today" surcharge; maximum parcel weight | FR-010, FR-026 |
| A-08 | No stock holds; "to buy" quantity | FR-023, FR-024 |
| A-09 | A place on the day held, confirmed, counted | FR-003, FR-007, FR-008 |
| A-10 | One day rule (F1) and its tests | FR-001, FR-002, FR-004, FR-006, SC-001 |
| A-11 | One Effy fee (F2) and per-parcel courier fee (F3) | FR-009, FR-010, FR-014, SC-003 |
| A-12 | Old window/courier/zone logic deleted | FR-037 |
| A-13, A-19 | On sale = active product and size in an open warehouse; no stock-based unavailable anywhere | FR-001a, FR-022, FR-024 |
| A-14 | Stock to zero, shortfall to buy | FR-023 |
| A-15 | Abandoned payment gives the place back | FR-008 |
| A-16 | The quote's three shapes | FR-017 |
| A-17 | What payment start checks and its five refusals | FR-018 |
| A-18 | What the paid order stores | FR-019 |
| A-20, A-38 | Staff window/move/courier/consignment/hand-off/arrival actions removed | FR-031, FR-037 |
| A-21, A-22, A-41 | Change day, the order page's delivery section, the customer notification | FR-030, FR-034, US10 |
| A-23, A-25, A-36, A-37 | Courier services, groups, exclusions and collection-runs pages removed; flat coverage list | FR-029, FR-037, US9 |
| A-24, A-34, A-35 | Delivery days page; fee plans, simulator, cost model, pricing point, estimate | FR-025 to FR-028, US7, US8 |
| A-26, A-27 | One list of delivery words; old window words removed | FR-032, FR-033, FR-037 |
| A-28, A-30, A-31 to A-33 | The delivery step on the website and in the app; old pickers removed; no stock-based state | FR-020, FR-021, FR-022 |
| A-29, A-40 | Order list, detail, receipt and emails say the day | FR-034, US11 |
| A-39 | Tours rewritten or deleted | FR-039 |
| A-42 | Terms of sale | FR-035 |
| A-43 | Analytics | FR-036 |
| A-44, A-45 | Automatic checks; concurrency and fee proofs | FR-040, SC-002, SC-003 |
| A-46 | Launch values | FR-041 |
| A-47 | Rollout order | Assumptions (Rollout) |
