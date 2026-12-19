# Feature Specification: Runs, Routes and Failed Deliveries

**Feature Branch**: `135-runs-route-engine`

**Created**: 2026-12-18

**Status**: Draft

**Programme**: Warehouse model, spec C of four (A delivery days and checkout · B warehouse console · **C runs, routes and
drivers** · D cleanup). Source: [docs/prd/2026-12-warehouse-prd.md](../../docs/prd/2026-12-warehouse-prd.md) - decisions
D20-D26 (and D3, D12, D21 where they touch a route), section 2 (Delivery days: run times, attempts limit; Routing; Vans),
formulas F4 (route allocation) and F1 (next delivery day), section 5 (words), backlog tasks C-01 to C-29. Constitution
v4.8.0. Starts from the platform as specs A ([133](../133-delivery-days-checkout/spec.md), built and in dev 2026-12-18)
and B ([134](../134-warehouse-console/spec.md), built and migrated to dev 2026-12-18) left it.

**Input**: User description: "Spec C of the warehouse programme: runs, the route engine, the driver app and failed
deliveries. Run times are a configurable list after the cut-off. At each run, every complete Effy order for the day (all
of its packages Ready) is planned onto routes; an order is never split between drivers. Drivers are not tied to a
warehouse: they start from quarters, pick up at every warehouse their route needs, then deliver. No two drivers should
go the same direction, and the allocation must be deterministic. A failed drop's bags go back to their own warehouse and
the order is retried on the next delivery day; when the attempts limit (3) is reached the order is 'Could not deliver',
its items are refunded automatically, the fee is kept and the warehouse disposes of the goods. Orders not complete after
the last run become exceptions for back-office. Keep duty, vans, vehicle check, PIN, Effy phones, proof photos,
notifications and history; keep the review sets working. Everything an operator would tune is configurable in
back-office. No legacy: delete what the old operation needed outright; dev data may be cleaned."

## Background

**Today (after specs A and B).** Customers are promised a delivery *day* (one daily cut-off, default 11:00). Each order
splits into one package per warehouse; the warehouse packs it, labels every bag and marks it Ready, or marks the whole
order "Can't supply" (cancelled and refunded). When the last package of an order is Ready, the order is complete and that
is announced to the driver operation - but nothing listens yet. Bags in the "Returning" state can be scanned back in at
their own warehouse ("Returned bags"), and a package whose bags are all back reads "Ready - Back from a failed delivery" -
but nothing ever puts a package in "Returning" yet. Every warehouse has a location. The delivery attempts limit (default
3) is already a setting in Settings › Delivery days, read by nothing.

Spec A deleted the whole hub-and-spoke operation's code: the planner, waves, rounds, dispatch screens, the hub and its
check-in, collection runs, area clearances, the per-window "readiness" and stop-order waivers, every driver work route
(today, collection, hub check-in, runs, drops, proof upload, history) and back-office's Dispatch, Round, Exceptions, Hub
and driver Coverage screens. What A left on purpose for C: the **driver app**, which still shows the old collection, hub
and delivery screens and calls routes that no longer exist (it gets "not found" in dev), and the **old operation's
records**, which still exist with nothing writing them.

So today a paid, packed Effy order cannot reach a customer at all.

**The idea.** The day has fixed run times (for example 13:00 main, 15:00 late). At each run, every complete order for the
day that is not yet with a driver is planned onto routes for the drivers on duty: orders are grouped by postcode, the
drivers' areas are cut as slices around the warehouses so no two drivers head the same way, each van's weight and
cold-storage limits are respected, and the same inputs always give the same routes. A driver's first route of the day starts
from the drivers' quarters (a later one from where the driver is), picks up at each warehouse it needs (scanning every bag), then makes its drops. A drop that fails
sends its bags back to their own warehouse; once they are scanned in, the order is retried on the next delivery day,
until the attempts limit, when it is "Could not deliver" and its items are refunded. Back-office watches the runs on a
Dispatch page, can move a drop or re-plan a run that has not started, and handles what is left on an Exceptions page.

## Clarifications

### Session 2026-12-18

- Q: When do a failed drop's bags go back to their warehouse? → A: At the end of the same route: the route gains a
  return stop at each warehouse whose bags are on board, after its last drop (FR-034a).
- Q: Is the customer told when their order becomes a "Not delivered today" exception? → A: Yes, automatically, as soon as
  it becomes one: "Your order is running late - we'll be in touch" (FR-055).
- Q: Can a driver take routes from more than one run in a day, and where does a later route start? → A: Yes, once their
  earlier route is finished; the later route starts from where the driver is. The driver app shares the phone's location
  whenever the platform needs it, so the start point is the driver's current location (FR-013, FR-017, FR-064-FR-066).
  (Planning refinement, 2026-12-18: the app reports location while it is open and with every step; "current" means the
  latest report within the freshness limit - FR-064.)

### Corrections after analysis (2026-12-18)

- A route that never starts is released when its driver goes off duty, and every unstarted route is released at midnight,
  so its orders become exceptions (FR-030a).
- "Retrying" also lists orders back from a route without a failed attempt (route ended, bag missing at pickup); their
  customers get no failure notice, only the new day (FR-048, FR-055).
- Exceptions are raised once the last run TIME has passed, even if that run could not plan (FR-006).
- The could-not-deliver refund is made automatically within minutes, by the service that already makes refunds
  (FR-038).
- Location is the latest the app reported within a freshness limit set in back-office (FR-051, FR-064, SC-013).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A run plans the day's complete orders onto routes (Priority: P1)

At 13:00 the main run plans. There are 240 complete orders for today in 19 postcodes, from two warehouses (one in the
north, one in the west), and six drivers on duty with vans. The run makes five routes: each route is a slice of the city
seen from the warehouses' centre, no two slices overlap, each van carries no more than its payload and only vans that can
carry chilled or frozen goods get orders that need them. Every route lists its pickups first (each warehouse it needs,
nearest first from the route's start - the quarters for a driver's first route of the day) and then its drops. Each order is on exactly one route. Seven orders that are not
complete - one of their packages is still being packed - are listed as "Waiting for the rest of the order" with the
warehouse still packing. Planning the same inputs again gives exactly the same routes.

**Why this priority**: without it nothing that is packed reaches a customer; it is the heart of spec C.

**Independent Test**: with test orders (complete and incomplete), warehouses, drivers on duty and vans, run the planner
for a run time; check every complete order is on exactly one route or listed as waiting with a reason, no incomplete
order is planned, the slices do not overlap, every van limit holds, and a second plan of the same inputs is identical.

**Acceptance Scenarios**:

1. **Given** complete Effy orders for today and drivers on duty with vans, **When** a run time is reached, **Then** the
   run is planned: each complete order not yet with a driver is on exactly one route, or is left waiting with a recorded
   reason.
2. **Given** an order with packages from two warehouses, **When** it is planned, **Then** one route picks up at both
   warehouses and delivers it in one drop; the order is never split between drivers.
3. **Given** an order with one package still Preparing, **When** the run plans, **Then** the order is not planned and is
   listed as "Waiting for the rest of the order", naming (to back-office only) the warehouse still packing.
4. **Given** orders spread around the warehouses and several drivers, **When** the run plans, **Then** each driver's
   drops lie in one slice of directions from the warehouses' centre, and no two drivers' slices overlap (except where
   one postcode's orders had to be split because they do not fit one van).
5. **Given** a van that cannot carry frozen goods, **When** the run plans, **Then** no order containing frozen goods is
   put on that van's route.
6. **Given** the same orders, drivers, vans and settings, **When** the run is planned twice, **Then** both plans are
   identical, stop for stop.
7. **Given** more drops than the drivers on duty can carry or finish in their shifts, **When** the run plans, **Then**
   the orders left over wait for the next run, each with its reason ("No driver free", "No van can carry it", "Too many
   stops", "Not enough shift time left").
8. **Given** no driver on duty at a run time, **When** the run plans, **Then** no route is made, every complete order
   waits for the next run with "No driver free", and back-office sees it.
9. **Given** a run time has passed and the run has been planned, **When** a later run time is reached, **Then** the later
   run plans only orders not already on a route (newly complete ones and those left over).
10. **Given** a driver who finished their 13:00 route at 14:40, **When** the 15:00 run plans, **Then** the driver is
    available, and their new route starts from the location their phone shares at that moment (or, if none can be read,
    from where they finished their last stop).

---

### User Story 2 - A driver works a route: pick up, then deliver (Priority: P1)

Priya comes on duty at 12:30, takes her van and passes the vehicle check. The app's Today says "Next run 13:00 - No route
yet". At 13:00 she is told "Your route is ready": two pickups (Effy Warehouse North, then Effy Warehouse West) and 31
drops. At the first warehouse she taps Arrived and scans every bag listed for her; the app will not let her leave the
stop until every bag is scanned or reported missing. After both pickups she starts the drops: for each she sees the
address, the customer's delivery instructions, the bags to hand over and the storage (chilled, frozen); she completes it
with proof (a photo, a signature, a code or contactless, as today). Each customer is told when their order is on its way
and when it is delivered. At the end her route shows done, and her history shows the route.

**Why this priority**: the route is only useful if a driver can work it; this replaces the driver app's dead screens.

**Independent Test**: plan a route for a test driver; in the app, arrive and scan every bag at each pickup, then deliver
every drop with proof; check each bag's hand-over is recorded once, each package reads "With driver" then "Delivered",
the customer is told, and the route is finished.

**Acceptance Scenarios**:

1. **Given** a driver on duty with a van and no route, **When** they open Today, **Then** they see the next run time and
   "No route yet" (or "No more runs today" after the last run).
2. **Given** a route is planned for a driver, **When** the run completes, **Then** the driver is told ("Your route is
   ready") and the route appears with its pickups, then its drops, each with its stop number.
3. **Given** a pickup stop, **When** the driver scans the bags, **Then** each bag of that warehouse's packages on this
   route is accepted once; a bag of another route, another warehouse or no package on this route is refused with the
   reason; the stop completes only when every bag is scanned or reported missing.
4. **Given** every bag of a package is picked up, **When** the stop completes, **Then** the package reads "With driver"
   (with the driver's name on staff screens), and the warehouse sees it has left.
5. **Given** every bag of an order is with the driver, **When** the last of its pickups completes, **Then** the customer
   is told their order is on its way ("On the way").
6. **Given** any pickup stop of the route is not finished, **When** the driver tries to complete a drop, **Then** it is
   refused - all pickups come first.
7. **Given** a drop, **When** the driver completes it with proof, **Then** every bag of the order is recorded handed
   over, every package reads "Delivered", the customer is told, and the proof is kept as today.
8. **Given** a drop, **When** the driver opens it, **Then** they see the address, the delivery instructions, the number
   of bags and their storage, and can open the address in their phone's own maps app.
9. **Given** the phone has no signal, **When** the driver scans, completes or fails a stop, **Then** the step is kept on
   the phone and sent in order when the signal returns; the result the server gives is what stands.
10. **Given** a driver with bags in the van, **When** they try to end their shift or switch driver on an Effy phone,
    **Then** it is refused until the route is finished or back-office ends it.
11. **Given** a driver comes on duty for the first time on a phone, **When** duty starts, **Then** the app asks to share
    the phone's location, saying it is used only to plan their later routes while on duty; refusing never blocks work.

---

### User Story 3 - A failed drop goes back and is retried (Priority: P1)

Nobody is home at 14 Rose St. The driver taps "Can't deliver", chooses "Nobody home" and takes a photo of the door. The
order's bags are now "Returning". The customer is told: "We couldn't deliver your order today. We'll try again on the next
delivery day." The driver's route gains a return stop at Effy Warehouse North, after the last drop. At the end of the
route the driver hands the bags over and staff scan them in (Returned bags, built in spec B). When every bag of the order is back, the
order is moved to the next delivery day - worked out from that moment, skipping closed days, not limited by the daily
order limit - and is planned again on that day's runs like any other complete order. The customer is told the new day.

**Why this priority**: failures happen every day; without this a failed order is stuck with no path forward.

**Independent Test**: fail a drop for a test order with packages from two warehouses; check the attempt is counted, both
packages read "Returning", the customer is told; scan the bags in at each warehouse; check the order moves to the next
delivery day only when both packages are back, and is planned by that day's first run.

**Acceptance Scenarios**:

1. **Given** a drop, **When** the driver fails it with a reason (Nobody home, Wrong address, Customer refused, Access
   blocked, Other with a note) and, where required, a photo, **Then** the order's attempt count goes up by one, every
   package of the order reads "Returning", and the customer is told.
2. **Given** an order with packages from two warehouses, **When** its drop fails, **Then** each warehouse's bags go back
   to that warehouse (never to the other), and each warehouse's Returned bags list shows its own bags expected.
3. **Given** every bag of one package is scanned back in, **When** the other package's bags are not back yet, **Then** the
   order is not moved to a new day and is not planned.
4. **Given** every bag of every package of the order is back, **When** the last one is scanned in, **Then** the order's
   delivery day becomes the next delivery day from that moment (closed weekdays, closed dates and a closed or paused
   warehouse skip a day; the daily limit does not), the customer is told the new day, and the order is complete again
   for that day's runs.
5. **Given** a failed drop's bags are scanned back in before that day's cut-off on a delivery day, **When** the order is
   moved, **Then** its new day is that same day and the day's runs plan it.
6. **Given** a drop that failed, **When** the customer opens their order, **Then** they see "Delivery attempt failed -
   we'll try again on the next delivery day", and the new day once it is set.
7. **Given** a route with failed drops, **When** its last drop is done, **Then** the route shows a return stop at each
   warehouse whose bags are on board (nearest first from the last drop), and the route is finished only when the bags
   are scanned in at each of them.

---

### User Story 4 - The attempts limit: "Could not deliver" (Priority: P1)

The same order fails a third time (the attempts limit is 3). At once the order is "Could not deliver": within minutes its items
are refunded in full automatically (the delivery fee is kept), the customer is told why and how much is refunded, and the
order leaves every route and run. Its bags still come back to their warehouse; when they are scanned in, the warehouse's
Returned bags list says "Could not deliver - dispose of the goods".

**Why this priority**: the rule closes every failed order; it is money and a customer promise (written in the terms).

**Independent Test**: fail a test order's drop as many times as the attempts limit; check the last failure makes it
"Could not deliver", refunds exactly the items' amount once (not the fee), tells the customer, and the returned bags
read "dispose".

**Acceptance Scenarios**:

1. **Given** an order whose attempt count reaches the attempts limit, **When** the failing drop is recorded, **Then** the
   order is "Could not deliver" and is never planned again.
2. **Given** such an order, **When** it becomes "Could not deliver", **Then** the amount paid for its items (after
   promotions) is refunded the way it was paid (card and points), the delivery fee (and any small-order fee) is kept,
   and the refund is made exactly once even if the failure is sent twice.
3. **Given** the order's payment is under an open card dispute, **When** it becomes "Could not deliver", **Then** the
   refund is held as for every other refund during a dispute, and back-office sees it.
4. **Given** the bags of a "Could not deliver" order are scanned in, **When** the warehouse looks at Returned bags,
   **Then** they read "Could not deliver - dispose of the goods", and each package reads "Could not deliver".
5. **Given** back-office changes the attempts limit, **When** an order next fails, **Then** the new limit is used (an
   order already over a lowered limit becomes "Could not deliver" at its next failure, never earlier).

---

### User Story 5 - Back-office Dispatch: watch runs, move a drop, re-plan (Priority: P2)

A dispatcher opens Dispatch. Today shows the runs (13:00 planned, 15:00 not yet), each planned run's routes by driver -
van, stops, km, minutes, kg, chilled/frozen - and the orders waiting, each with its reason. A route can be opened to see
its stops in order with their state. A drop on a route that has not started can be moved to another route of the same
run that has not started, or taken off to wait for the next run. A run whose routes have not started can be re-planned
(for example after a driver called in sick). Every change is told to the drivers concerned and recorded.

**Why this priority**: the engine plans by itself; people need to see it and fix the few cases it cannot know about.

**Independent Test**: plan a run; move a drop from one not-started route to another; re-plan the run; check the routes,
the drivers' apps and the activity record follow each change, and that moves on a started route are refused.

**Acceptance Scenarios**:

1. **Given** a day, **When** a dispatcher opens Dispatch, **Then** they see each run time with its state (not planned
   yet, planned with its time, could not be planned with its reason), its routes and the waiting orders with reasons.
2. **Given** a planned route, **When** they open it, **Then** they see the driver, van, every stop in order (pickup or
   drop, warehouse or address, bags, state, arrival and finish times) and the route's km, minutes and kg.
3. **Given** two routes of a run that have not started, **When** a dispatcher moves a drop from one to the other,
   **Then** the drop leaves the first route, the second route gains it (and any pickup it now needs), the van limits are
   checked (a move that breaks one is refused with the reason), both drivers are told, and the move is recorded.
4. **Given** a route that has started (any stop arrived at or any bag picked up), **When** a dispatcher tries to move a
   drop on it or re-plan it, **Then** it is refused.
5. **Given** a run whose routes have not started, **When** a dispatcher re-plans it, **Then** those routes and the run's
   waiting orders are planned again with the drivers available now (started routes are left alone), the drivers whose
   route changed or was withdrawn are told, and the re-plan is recorded.
6. **Given** a run that could not be planned (for example the quarters are not set), **When** the dispatcher fixes the
   cause and chooses "Plan now", **Then** the run is planned.
7. **Given** a driver who cannot continue a started route (a breakdown), **When** back-office ends the route, **Then**
   drops whose bags are not yet picked up go back to waiting, bags already in the van are returned to their own
   warehouses (not counted as a customer's attempt), and those orders are retried as in Story 3.

---

### User Story 6 - Back-office Exceptions (Priority: P2)

After the 15:00 run (the last), four orders are still not on a route: three because a package is still not Ready, one
because no van can carry it. They are now exceptions, and each customer is told at once: "Your order is running late -
we'll be in touch". Exceptions lists them, plus orders retrying after a failed drop and
orders that could not be delivered. For each "Not delivered today" exception staff choose "Move to next delivery day" or
"Cancel and refund".

**Why this priority**: the operator's rule is that anything not done by the last run is a person's decision.

**Independent Test**: leave test orders incomplete or unplannable after the last run; check each appears once as an
exception with its reason, that moving one sets the next delivery day and tells the customer, and that cancelling one
refunds it in full.

**Acceptance Scenarios**:

1. **Given** the day's last run time has passed, **When** an Effy order for that day is not on a route (incomplete or
   left over), **Then** it becomes a "Not delivered today" exception with its reason, once.
2. **Given** such an exception, **When** staff choose "Move to next delivery day", **Then** the order's day becomes the
   next delivery day (closed days respected, the daily limit not), the customer is told, and the change is recorded
   (spec A's "Change day", which also lets staff pick a later day).
3. **Given** such an exception, **When** staff choose "Cancel and refund" and confirm, **Then** the whole order is
   cancelled and refunded in full (delivery fee included), every warehouse holding a package of it is told, and the
   customer is told.
4. **Given** an order retrying after a failed drop (or back from an ended route or a missing bag), **When** staff open
   Exceptions, **Then** it is listed under "Retrying" with why, its attempts (for example "2 of 3"), where its bags are
   (returning / back), and its new day.
5. **Given** an order that could not be delivered, **When** staff open Exceptions, **Then** it is listed under "Could not
   deliver" with its refund's state.
6. **Given** a day's exceptions pass the alert threshold set in back-office, **When** the last run plans, **Then** the
   operator is alerted.
7. **Given** an order becomes a "Not delivered today" exception, **When** it does, **Then** its customer is told once,
   automatically: "Your order is running late - we'll be in touch"; staff's later move or cancel tells them the outcome.

---

### User Story 7 - Run times and routing settings (Priority: P2)

A manager opens Settings › Delivery days and sets the run times (13:00 main, 15:00 late). In the new Settings › Routing
page they set the drivers' quarters (address and location), the maximum stops per route, average speed, minutes per
pickup and per drop, the road factor, the balance weight, and the exceptions alert threshold. Changes apply from the next
run that has not been planned.

**Why this priority**: the operator's rule - every value the operation is tuned by is changeable in back-office.

**Independent Test**: change each value; check it is saved, validated, recorded, and used by the next run's plan.

**Acceptance Scenarios**:

1. **Given** Settings › Delivery days, **When** a manager edits the run times, **Then** they must keep at least one, each
   after the cut-off and before midnight, with no two the same; the list is shown in time order, and the last one is
   named "Last run".
2. **Given** a cut-off change that would put a run time at or before it, **When** it is saved, **Then** it is refused
   with the run time named.
3. **Given** Settings › Routing, **When** a manager edits a value, **Then** each is checked against a sensible range
   (stops 1-100, speed 5-120 km/h, minutes 0-60, road factor 1.0-3.0, balance weight 0-10, location current for 1-120
   minutes, threshold 0-1,000) and saved.
4. **Given** the quarters are not set, **When** a run time is reached, **Then** the run is not planned, it reads "Could
   not plan: drivers' quarters are not set", and the operator is alerted.
5. **Given** a value is changed, **When** the next run plans, **Then** it uses the new value; a run already planned is
   not changed unless it is re-planned.

---

### User Story 8 - Review sets keep working on routes (Priority: P3)

An App Store reviewer signs in as a review driver. They always find a demo route at their set's demo warehouse: a pickup
with bags to scan and a few drops to complete or fail, in the demo area. Nothing of it reaches real runs, real dispatch
figures or the other review set.

**Why this priority**: the apps are reviewed by the stores; the review drivers must have work to see (spec 129).

**Independent Test**: turn a review set on; sign in as each of its drivers; work the demo route to the end; check a new
demo route appears, real runs never include demo orders or review drivers, and the other set sees nothing of it.

**Acceptance Scenarios**:

1. **Given** a review set is on, **When** its review driver opens Today, **Then** they have a demo route (one pickup at
   their set's demo warehouse, a few drops) they can work end to end, including a failed drop.
2. **Given** a demo route is finished or left idle, **When** the review upkeep runs, **Then** a fresh demo route is made
   for that driver.
3. **Given** real runs plan, **When** a review set is on, **Then** no review order, review driver or review van is in any
   real run, and no real order or driver is in a demo route.
4. **Given** a demo drop fails, **When** the review upkeep runs, **Then** no customer is told, no money moves and no
   attempts rule applies.
5. **Given** the operator tools for review sets, **When** they check a set is ready, **Then** they check the demo route
   exists for each driver.

---

### Edge Cases

- **An order heavier than any van** (or needing frozen when no frozen van is on duty) can never be planned; it waits with
  "No van can carry it" and becomes an exception after the last run.
- **One postcode's orders do not fit one van**: the postcode's orders are split between routes, whole orders only; this
  is the only case two drivers share a direction.
- **A postcode with no known location**: the order cannot be placed; it waits with "No location for this postcode" and
  becomes an exception after the last run. Adding a postcode to the Effy delivery list without a known location is
  refused (so this only happens with data from before this rule).
- **A warehouse with no location** cannot be active (spec B), so every pickup has a location.
- **A driver on duty without a van, or with a van whose payload is not recorded, or with a vehicle check not cleared
  (when the check is required)** gets no route; Dispatch shows the driver as not available with the reason.
- **A driver gave no expected shift end**: their route is not limited by shift time.
- **A driver goes off duty with a route not yet started**: the route is released and its orders wait for a later run
  (FR-030a). **A route still not started at midnight** is released and its orders become exceptions.
- **A driver still on an earlier run's route at a later run time** is not given a route at that run; once their route is
  finished they are available to the next run, starting from where they are.
- **The driver's location cannot be read at planning** (location off, no fix, phone offline): the later route starts from
  the last place the driver finished a stop (on their earlier route, usually a warehouse return stop or a drop), and
  Dispatch shows "Location not shared" beside the driver. A driver with no route yet that day starts from the quarters.
- **A driver turns location sharing off** on their phone while on duty: the app asks them to turn it back on; work is not
  blocked (the fallback above applies).
- **The warehouse cannot take back a route's bags** (closed, nobody to scan): the return stop stays open and the driver
  cannot end the shift; back-office ends the route with a reason, and the bags stay "Returning" until scanned in (shown on
  Exceptions as "Bags not back").
- **A bag missing at a pickup** (the warehouse cannot find it): the driver reports it missing. The order cannot travel in
  part, so it leaves the route: bags of that order already in the van go back to their own warehouse at the end of the
  route (not counted as a customer's attempt), the package with the missing bag goes back to Preparing for its warehouse
  to find or re-label and mark Ready again, and the order can be planned by a later run that day or becomes an exception.
- **A package is un-Readied** (the warehouse reopens it) after its order was planned but before pickup: the order leaves
  the route (the driver is told) and waits; a later run plans it when it is complete again.
- **An order is cancelled** (can't supply, staff cancel) after it was planned but before pickup: it leaves the route and
  the driver is told. After pickup it cannot be cancelled by a warehouse (spec B's "already left").
- **Staff change the day** of a planned order before pickup: it leaves the route. After pickup, "Change day" is refused.
- **A failed drop's bags are never scanned back in**: the order stays "Retrying - bags returning" in Exceptions; after a
  day it is marked "Bags not back" so staff can chase them.
- **Bags scanned in at the wrong warehouse** are refused (spec B), so a two-warehouse order is only moved when each
  warehouse has its own bags back.
- **The same step sent twice** (a retry, an offline queue replay): recorded once; a second "fail" never counts a second
  attempt; a second "could not deliver" never refunds twice.
- **A courier order** is never on a route, never an exception of this kind and never counts attempts (courier parcels
  are sent by hand, spec B).
- **A run time passes while the planning service is down**: the run is planned as soon as it can be, the same day, and
  marked late; a run is never planned twice.
- **The daily limit is full** for the next delivery day when a failed order is moved: the order still goes on that day
  (the limit counts customers' choices, not retries).
- **Closed day for a warehouse of the order** at the retry: the order moves to the first day every warehouse of the order
  is open (as spec A's day rule).
- **A refund at "Could not deliver" fails** at the payment provider: the order is still "Could not deliver"; the refund
  is shown as not gone through on the order page and in Exceptions, as for every other refund.
- **A driver's Effy phone locks mid-route**: the route is the driver's, not the phone's; after unlocking (or on another
  phone) the driver continues where they were.
- **No run times left today** when an order becomes complete (after the last run): it is an exception at once.

## Requirements *(mandatory)*

### Functional Requirements

**Runs (C-01, C-07, C-08)**

- **FR-001**: The day's run times MUST be a list kept in Settings › Delivery days: at least one, each after the cut-off
  and before midnight, all different, shown in time order; the latest is the day's last run. Launch values: 13:00 and
  15:00.
- **FR-002**: At each run time on a delivery day, the system MUST plan that run exactly once, by itself, with no person
  starting it. A run planned late (the system was unavailable) is planned as soon as possible that day and marked late.
- **FR-003**: A run MUST plan every Effy order whose delivery day is today, that is paid and not cancelled, not a review
  order, not already on a route of an earlier run, and whose every live package is Ready (including "Ready - back from a
  failed delivery"). Nothing else is planned.
- **FR-004**: An order with any package not Ready MUST NOT be planned; it is listed as "Waiting for the rest of the
  order", and back-office (never the warehouse or the customer) sees which warehouse is still packing.
- **FR-005**: Every order a run could not place MUST carry one recorded reason from a fixed list: waiting for the rest of
  the order, no driver free, no van can carry it, too many stops, not enough shift time, no location for this postcode.
- **FR-006**: When the day's last run time has passed (whatever that run's state - planned or could not plan), every
  Effy order for that day not on a route MUST become a "Not delivered today" exception with its reason, once, and its customer MUST be told at once (FR-055). An order that
  becomes complete after the last run is an exception at once.
- **FR-007**: A run that cannot be planned (quarters not set, no settings, an internal failure) MUST be shown as "Could
  not plan" with its reason, MUST alert the operator, and MUST be plannable again by a dispatcher ("Plan now").

**The route engine (C-05, C-06; formula F4)**

- **FR-008**: Planning MUST use only straight-line distances between known points - each order's postcode location, each
  warehouse's location and each route's start point (FR-013a) - multiplied by the road factor; there is no address lookup and no map
  service (D23).
- **FR-009**: Planning MUST treat an order as one unit: one driver, one drop, every package of the order picked up by that
  driver. It MUST NOT split an order across routes, drivers or runs.
- **FR-010**: Orders MUST be grouped by postcode into blocks; a block is split (by whole orders) only when it does not fit
  one van.
- **FR-011**: The number of routes MUST be the fewest that fits the run's total weight (by the average van payload), its
  drops (by the maximum stops per route) and its estimated time (by the drivers' average shift time left), and never
  more than the drivers available.
- **FR-012**: Routes MUST be formed as slices of direction around the centre of the warehouses: blocks are ordered by
  their direction from that centre, cut where the largest empty gap is, and divided into as many contiguous slices as
  there are routes, each with about the same drops and weight. The biggest slice goes to the biggest van; slices with
  chilled or frozen goods go only to vans that can carry them; where two drivers' vans fit a slice equally, it goes to
  the driver whose start point is nearer to it.
- **FR-013**: Each route MUST visit its pickups first - every warehouse its orders need, nearest first from the route's
  start point - then its drops, nearest next from the last warehouse, then improved by reversing parts of the drop order wherever that
  shortens the route.
- **FR-013a**: A route's start point MUST be the drivers' quarters for a driver's first route of the day, and the
  driver's latest fresh location for a later route that day (FR-064); when there is none, the place where the
  driver last finished a stop.
- **FR-014**: Planning MUST then improve the routes by moving or swapping blocks at the edge of neighbouring slices while
  the sum of the routes' lengths plus the balance weight times the gap between the longest and shortest route time goes
  down, and every van's payload, cold storage and driver's shift still fit. Slices stay contiguous.
- **FR-015**: A route's estimated time MUST be its length divided by the average speed, plus minutes per pickup for each
  pickup and minutes per drop for each drop. A route MUST NOT exceed its van's payload, its stops limit, or its driver's
  shift time left (when the driver gave a shift end).
- **FR-016**: Planning MUST be deterministic: the same orders, drivers, vans, locations and settings MUST give the same
  routes, stop for stop. Every tie is broken by a fixed order (order number for orders; a fixed order for drivers and
  vans).
- **FR-017**: A driver is available to a run only if on duty, holding a van with a recorded payload, with the vehicle
  check cleared when the check is required, and with no unfinished route. A driver whose earlier route that day is
  finished is available to every later run.
- **FR-018**: Planning MUST NOT depend on anything outside its inputs (no clock, no randomness, no outside service), so it
  can be checked on its own.

**Driver work (C-13, C-17, C-19)**

- **FR-019**: A driver MUST see their route for today: its pickups then its drops, in planned order, each with its stop
  number and state. With no route they see the next run time and "No route yet", or "No more runs today".
- **FR-020**: A driver MUST be able to mark a stop "Arrived" (recorded with the time).
- **FR-021**: At a pickup the driver MUST scan every bag of that warehouse's packages on the route. Each bag is accepted
  once; a bag not on this route at this warehouse is refused with its reason. The stop is complete only when every bag
  is scanned or reported missing with a reason. Each accepted bag's hand-over (warehouse to driver) is recorded through
  the one hand-over record.
- **FR-022**: When every bag of a package is picked up, the package MUST read "With driver" (staff screens show the
  driver's name; the warehouse console does not).
- **FR-023**: A drop MUST NOT be completed or failed while any pickup of the route is unfinished. Drops may then be done
  in any order; the planned order is the suggestion.
- **FR-024**: A drop MUST show the address, the customer's delivery instructions, the bags and their storage, and MUST let
  the driver open the address in the phone's own maps app.
- **FR-025**: A drop MUST be completed with proof by one of the existing ways (photo, signature, code, contactless, as the
  customer's instructions lead). Completion records every bag handed over, makes every package "Delivered", tells the
  customer, and keeps the proof as today (proof photos erased on the existing schedule).
- **FR-026**: A drop MUST be failable with one reason from a fixed list (Nobody home, Wrong address, Customer refused,
  Access blocked, Other - with a note) and a photo of the place, except when the reason is Other and the note says why no
  photo could be taken.
- **FR-027**: Every driver step MUST be accepted once: repeating a step (a retry, a replay from the offline queue) changes
  nothing and returns the first result.
- **FR-028**: Driver steps taken without signal MUST be kept on the phone and sent in order when the signal returns, as
  today; the app shows what is still sending.
- **FR-029**: A route MUST be finished when every stop is complete, return stops included; the driver then becomes
  available to later runs.
- **FR-030**: A driver with bags in the van MUST NOT be able to end their shift, switch driver or hand over an Effy phone
  until the route is finished or back-office ends it.
- **FR-030a**: A driver going off duty with a route that has not started MUST release it: its drops go back to waiting
  (planned by a later run or becoming exceptions) and Dispatch shows it. At the end of the day (midnight, Effy's clock)
  every route still not started MUST be released the same way, so its orders become "Not delivered today" exceptions.
- **FR-031**: Duty, vans (issue and return), the vehicle check, the PIN, Effy phones, avatars, notifications and the inbox
  MUST keep working as today.
- **FR-032**: The driver's history MUST list their past routes by day (stops, delivered, failed, km, minutes) and open
  one route's stops and proof, as the old history did for rounds.

**Failed drops and retries (C-03, C-14, C-15)**

- **FR-033**: A failed drop MUST add one to the order's delivery attempts, make every package of the order "Returning",
  record the reason, photo and time, and tell the customer ("We couldn't deliver your order today. We'll try again on the
  next delivery day.").
- **FR-034**: The bags of a failed drop MUST go back to the warehouse each bag came from, never another, and be scanned in
  there through spec B's Returned bags.
- **FR-034a**: When a drop fails (or a missing bag takes an order off the route with bags already on board), the route
  MUST gain a return stop at each warehouse whose bags are on board, after its last drop, nearest first from the last
  drop. A return stop is complete when every one of that warehouse's returning bags on the route has been scanned in
  there. One return stop per warehouse, however many failed drops it serves.
- **FR-035**: When every live bag of every package of a failed order is back, the order MUST move, in the same step, to
  the next delivery day from that moment by spec A's day rule (closed weekdays, closed dates, a warehouse of the order
  closed or paused) without the daily limit, become complete again for that day's runs, and the customer MUST be told
  the new day.
- **FR-036**: Only a failed drop counts as an attempt. A bag reported missing at pickup, a drop taken off a route, and a
  route ended by back-office MUST NOT count.

**Could not deliver (C-03, C-16)**

- **FR-037**: The delivery attempts limit MUST be the value in Settings › Delivery days (default 3, built by spec A).
- **FR-038**: When a failed drop brings an order's attempts to the limit, the order MUST at once become "Could not
  deliver" and never be planned again; its items' amount (after promotions) MUST be refunded automatically within
  minutes, the way it was paid, the
  delivery fee and any small-order fee kept, through the one refund path (held while a card dispute is open), exactly
  once.
- **FR-039**: The customer MUST be told the order could not be delivered and the amount refunded (notification and
  email); the customer's order page MUST read "Couldn't be delivered" with the refund.
- **FR-040**: The bags of a "Could not deliver" order MUST still come back to their warehouses; once scanned in, the
  warehouse's Returned bags list MUST read "Could not deliver - dispose of the goods" and every package reads "Could not
  deliver". Disposal is not recorded further.

**Back-office Dispatch (C-10, C-21)**

- **FR-041**: Back-office MUST have a Dispatch page for a chosen day (today by default): each run time with its state
  (not yet planned, planned at a time, planned late, could not plan with reason), each run's routes (driver, van, drops,
  pickups, km, minutes, kg, chilled/frozen, progress), waiting orders with reasons, and drivers on duty without a route
  with the reason.
- **FR-042**: A route MUST open to show every stop in order with its kind, place, bags, state and times.
- **FR-043**: A dispatcher MUST be able to move a drop from a route that has not started to another route of the same
  run that has not started, or back to waiting. A move that breaks the receiving van's payload, cold storage or stops
  limit MUST be refused with the reason. The receiving route gains any pickup it now needs.
- **FR-044**: A dispatcher MUST be able to re-plan a run: its routes that have not started and its waiting orders are
  planned again by the same engine with the drivers available now; started routes are kept as they are.
- **FR-045**: Back-office MUST be able to end a started route (a breakdown, a driver taken ill), with a reason: drops whose
  bags are not picked up go back to waiting; bags in the van are returned to their own warehouses and those orders are
  retried as after a failed drop, without counting an attempt.
- **FR-046**: Every Dispatch action MUST be recorded (who, when, what) and told to the drivers concerned ("Your route
  changed", "Your route was withdrawn").
- **FR-047**: Dispatch MUST update by itself when a run plans, a route changes, a stop is done or an order becomes
  complete, without a timer.

**Back-office Exceptions (C-10, C-22)**

- **FR-048**: Back-office MUST have an Exceptions page with three lists: "Not delivered today" (with reason), "Retrying"
  (every order not delivered and not "Could not deliver" that has at least one attempt or any package returning or back
  from a route; shown with why - "Failed drop", "Route ended" or "Bag missing at pickup" - attempts n of limit, bags
  returning or back, new day, "Bags not back" after a day) and "Could not deliver" (refund state).
- **FR-049**: For a "Not delivered today" exception, staff MUST be able to move the order to the next delivery day (or
  another day by spec A's Change day) or cancel the whole order with a full refund, including the delivery fee, after a
  confirmation.
- **FR-050**: The operator MUST be alerted when a day's exceptions pass the threshold set in Settings › Routing, and when
  a run cannot be planned.

**Settings (C-01, C-23)**

- **FR-051**: Settings › Routing MUST hold: the drivers' quarters (address and location, one point for all drivers),
  maximum stops per route (default 25), average speed (30 km/h), minutes per pickup (5), minutes per drop (4), road
  factor (1.3), balance weight (0.5), how long a driver's reported location counts as current (default 15 minutes) and
  the exceptions alert threshold (default 10). Each is validated, recorded and used from the next run planned.
- **FR-052**: The quarters MUST be set before any run can plan (FR-007).
- **FR-053**: Adding a postcode to the Effy delivery list MUST be refused when its location is not known.

**Words and notifications (C-18, C-20)**

- **FR-054**: Drivers MUST be told, by push and inbox: "Your route is ready", "Your route changed", "Your route was
  withdrawn", and the catch-up notice when their route was made while no phone of theirs could be told. The driver
  notification kinds that described the hub operation (run opening, overdue, go-ahead, report closed, hold settled,
  returns due, run opens soon) MUST be deleted with their settings rows; vehicle, duty, PIN, test and message notices
  stay.
- **FR-055**: Customers MUST be told: on the way (every bag with the driver), delivered, a failed attempt, the new day
  after a failed attempt, could not deliver (with the refund), and - once, automatically, when their order becomes a "Not
  delivered today" exception - "Your order is running late - we'll be in touch". The customer's failed-attempt words MUST say the order
  will be tried again on the next delivery day (no "we'll be in touch to arrange"). An order taken off a route without a
  failed attempt (back-office ended the route, a bag missing at pickup) sends no failure notice; its customer is told only
  the new day once it is set.
- **FR-056**: The driver app MUST use the eight package words (spec B) and route words only; no "hub", "collection",
  "round", "At hub", "Out for delivery" or "shop" wording anywhere in it, enforced by the automatic word checks.
- **FR-057**: The driver handbook (in the apps' documents) MUST be rewritten for routes: quarters, pickups with every bag
  scanned, drops, failed drops and return stops, the attempts rule, location sharing. The driver privacy notice MUST say
  what location is collected, when (only on duty), why (planning a later route) and for how long. Other documents that
  state the attempts rule MUST agree with the launch value.

**Removal of the old operation (C-04, C-11, C-12, C-18, C-23)**

- **FR-058**: Every record kept only for the old hub-and-spoke operation MUST be deleted outright with its remaining
  readers: rounds, round stops and round packages, stop-order waivers, dispatch waves, hub check-ins, collection runs,
  area clearances, assignment exclusions, package holds, the old per-round arrival and failure records, the round-opening
  rule and its four timing settings (planning lead, per-stop allowance, load overdue, check-in overdue). Proof of delivery
  is kept, attached to drops.
- **FR-059**: The driver app's collection feature, hub screens, round screens and their words MUST be deleted, and what
  the app and the server agree on is replaced for routes, with nothing kept for older app builds (none are installed).
- **FR-060**: Wording left in back-office from the old operation (for example "clearances" in a driver's activity) MUST be
  removed.

**Review sets (C-24)**

- **FR-061**: Each review set MUST have, while on, a demo route per review driver at that set's demo warehouse (one pickup,
  a few drops in the demo area), rebuilt when finished or idle, never visible in real runs, real Dispatch figures or the
  other set; a demo failure moves no money and tells no customer. The review operator tools MUST check and rebuild demo
  routes.

**Platform (C-25 to C-28)**

- **FR-062**: Every screen that shows runs, routes or the day's batch MUST be told when they change and re-read, as every
  other live screen is (no timers).
- **FR-063**: Route and stop records MUST hold no customer personal data beyond what a drop needs to be worked, and
  everything a customer's erasure must remove from them MUST be removed by it; a driver's leaving rules (spec 131) MUST
  cover their routes as part of their work record.

**Driver location (clarification 3)**

- **FR-064**: While a driver is on duty, the driver app MUST report the phone's location with every driver step and
  regularly while the app is open. Planning MUST use the latest position reported within the freshness limit in
  Settings › Routing (FR-051), otherwise the driver's last finished stop (FR-013a). Never while the driver is off duty.
- **FR-065**: The driver app MUST ask for location permission when a driver first comes on duty, in the driver's words,
  saying why; if it is refused or turned off, the app asks again at the next duty start and work is never blocked (the
  start point falls back, FR-013a). Dispatch shows "Location not shared" beside such a driver.
- **FR-066**: Only a driver's latest location MUST be kept, with its time, and it MUST be cleared when the shift ends; no
  trail of positions is kept, it is never shown to customers or warehouses, and it is used only to choose a route's start
  point. A driver's leaving rules (spec 131) cover it.

### Key Entities *(include if feature involves data)*

- **Run time**: one time of day in the run-times list (after the cut-off). The latest is the last run.
- **Run**: one run time on one date: state (not yet planned, planned, planned late, could not plan with reason), when it
  was planned, its routes and the orders it left waiting with their reasons.
- **Route**: one driver's work in one run: driver, van, state (planned, started, finished, ended by back-office), its
  stops in order, length (km), estimated minutes, weight, chilled/frozen.
- **Stop**: one place on a route: a pickup (a warehouse), a drop (an order's delivery address) or a return (bags going
  back to a warehouse); its position, state and times (arrived, finished); for a drop, its proof or failure.
- **Driver location**: a driver's latest position and its time, while on duty only; the start point of a later route.
- **Bag on a route**: one labelled bag of a package carried by a route; its state (to pick up, with driver, delivered,
  missing, returning, returned) follows the hand-over record.
- **Delivery attempt**: one failed drop of an order (reason, photo, time, driver). An order's attempt count is the number
  of these.
- **Exception**: an order needing a person's decision - not delivered today (reason), retrying, could not deliver.
- **Routing settings**: the quarters, maximum stops, speed, minutes per pickup and per drop, road factor, balance weight
  and exceptions threshold.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In every test plan, every complete order for the day is on exactly one route or waiting with one reason, no
  incomplete order is on a route, and no order is split - 100%.
- **SC-002**: Planning the same inputs twice gives identical routes, stop for stop, in 100% of test cases (including
  ties).
- **SC-003**: In every test plan, the drivers' drops form one slice of direction each around the warehouses' centre and
  no two slices overlap, except where a postcode was split because it did not fit one van.
- **SC-004**: No planned route exceeds its van's payload, carries chilled or frozen goods in a van that cannot, exceeds
  the maximum stops, or (when the driver gave a shift end) exceeds the driver's shift time left - 100%.
- **SC-005**: A run of 500 drops, 2 warehouses and 20 drivers is planned in under 3 seconds.
- **SC-006**: Every bag picked up, delivered or returned is recorded exactly once; every bag scanned at the wrong pickup
  or the wrong warehouse is refused - 100% in the test run.
- **SC-007**: A failed order with its bags back is on the next delivery day's runs with no person's action, and the
  customer is told the day, in 100% of test cases.
- **SC-008**: An order reaching the attempts limit is refunded its items' amount exactly once (never the fee), even with
  20 duplicate failure reports sent at once.
- **SC-009**: Every order not on a route after the last run appears as exactly one exception within one minute of the
  last run planning.
- **SC-010**: A driver can complete a 10-bag pickup in under 2 minutes and a drop with photo proof in under 1 minute.
- **SC-011**: Every value in Settings › Routing and the run times can be changed by a manager in back-office, and the next
  run uses it.
- **SC-012**: A search of the driver app, back-office, notifications and documents finds no hub, collection-run, round,
  "At hub" or "Out for delivery" wording for drivers or staff; and no record or code of the old operation is left.
- **SC-013**: Every route that is a driver's second or later of the day starts from the driver's latest location reported
  within the freshness limit, or from their last finished stop when there is none; every first route starts from the quarters - 100% in the test
  run.

## Assumptions

- **Programme order.** Specs A and B are built. Spec D deletes what is left of the old model across the repository
  (dead words, unused shared words and client methods, the old spec folders and documents), collapses the data changes and
  rewrites the platform's description; C deletes only what its own area still holds.
- **What specs A and B already did or made moot** (not respecified here):
  - **C-09** (delete the old fleet routes: hub, delivery slots, old delivery days, dispatch windows, waive-sequence,
    capabilities, readiness, the old dispatch round routes and the planner) - **done by A**. Nothing is left to delete.
  - **C-11** (delete the old fleet modules and shared helpers: planner, hub, slots, old delivery days, capabilities,
    sequence, readiness, hub check-in, hub sort, round stage, shop collection, collection deadline, driver work, held) -
    **done by A**. The vans' "holdings" (issuing a van to a driver) are not hub-only and stay (FR-031). Left for C in this
    area: a few small helpers about rounds and custody and the shared round and dispatch word lists (FR-058).
  - **C-12** (delete the driver service's collection, hub check-in, run load and return routes) - **done by A**, together
    with every other driver work route (today, runs, drops, proof upload, history). C builds the route versions
    (FR-019 to FR-032); proof and history therefore come back as part of routes rather than being kept.
  - **C-04** (drop the old operation's records) - **not done**: A and B removed their code but kept the records; they and
    the four timing settings are still there, with a few remaining readers (order activity and detail, live moves,
    phones' roster, notification audiences, erasure, reports, review). C does it (FR-058).
  - **C-23 in part** - the Hub page and the driver area-permission panel were deleted by A; only a leftover word remains
    (FR-060). The Routing page and tours are C's.
  - **C-21, C-22 in part** - A deleted the old Dispatch, Round and Exceptions pages; C builds new ones (FR-041 to FR-050).
  - **C-03 in part** - the attempts limit setting exists (A, Settings › Delivery days); C adds the count and the "Could
    not deliver" outcome.
  - **C-01 in part** - not done: the run times and the routing settings are new.
  - **Package words** - B made the eight words from the package's own state and defined "With driver", "Delivered",
    "Returning" and "Could not deliver"; C only puts packages in those states.
- **What C picks up from B**: the **Ready signal** (B announces when an order becomes complete) feeds Dispatch's waiting
  list live; runs plan from the packages' states at the run time, not from the signal. The **return scan** (B's Returned
  bags) is the only way bags come back: C puts packages in "Returning" (FR-033), and when B's scan makes the last package
  of a failed order "returned", C moves the order to its next day (FR-035) or, for a "Could not deliver" order, B's list
  says dispose (FR-040).
- **One quarters point** for all drivers (PRD section 7); not each driver's home. It is the start of every driver's
  first route of the day; later routes start where the driver is (clarification 3).
- **A route ends at its last drop, or its last return stop** when a drop failed; the drive back to the quarters is not
  counted. Return stops are added as drops fail, not planned in advance, so they never change the run's plan.
- **"Maximum stops"** counts drops; pickups and returns are not counted against it.
- **Order weight and cold storage** come from the order's items (their weights and storage), as checkout's fee uses.
- **Driver location is for planning only**: no live map of drivers in back-office, no tracking for customers and no
  arrival time promised (customers are promised a day). A later feature may use it for more.
- **Review drivers' phones** may refuse location; demo routes never need it.
- **Delivery instructions and proof methods** stay as built (066, 049); the failure reasons are the existing list.
- **Refund on "Could not deliver"** follows the final failed drop within minutes, not when the bags are back, so the
  customer is not kept waiting on a warehouse. It is made by the service that already makes refunds, so no new part of
  the platform moves money.
- **Exceptions alert threshold** default 10 a day (an assumption; editable).
- **Documents**: terms and delivery policy already state the attempts rule (spec A, marked for legal review); C rewrites
  the driver handbook. A change of the attempts limit in back-office is a wording change for the documents (they state the
  launch value).
- **Gateways**: C's new back-office pages and driver work add routes; the counts are checked during planning and the
  operator's 75% rule applies (C-27). Not behaviour.
- **Rollout (operator, never run by Claude)**: the data change → fleet → driver → shop → orders → back-office → driver app
  (C-29).

## Backlog Coverage

| Task | Behaviour | Where |
|------|-----------|-------|
| C-01 | Run times; routing settings | FR-001, FR-051-FR-053, US7 |
| C-02 | Runs, routes, stops, bags on routes | Key Entities, FR-001-FR-032 |
| C-03 | Delivery attempts; "Could not deliver" | FR-033-FR-040, US3, US4 (limit setting: done by A) |
| C-04 | Drop the old operation's records | FR-058 (not done by A/B) |
| C-05, C-06 | The route engine and its checks | FR-008-FR-018, SC-001-SC-005 |
| C-07 | Runs plan themselves at their times | FR-002-FR-007, US1 |
| C-08 | Exceptions after the last run; the customer told (clarification 2) | FR-006, FR-048-FR-050, FR-055, US6 |
| C-09 | Delete old fleet routes | Done by A |
| C-10 | Fleet actions: runs, routes, move drop, re-plan, exceptions, settings | FR-041-FR-051 |
| C-11 | Delete old fleet modules and helpers | Done by A; leftovers FR-058 |
| C-12 | Delete old driver routes | Done by A |
| C-13 | Driver route work: route, arrive, pickup, deliver, fail; driver location (clarification 3) | FR-019-FR-030a, FR-064-FR-066, US2 |
| C-14 | Failed drop; return stops (clarification 1) | FR-033, FR-034, FR-034a, FR-036, US3 |
| C-15 | Return scan → next delivery day (B-12 edge) | FR-035, US3 |
| C-16 | Attempts limit → could not deliver, refund | FR-037-FR-040, US4 |
| C-17 | Keep duty, vans, vehicle check, PIN, phones, proof, notifications, history | FR-025, FR-031, FR-032 |
| C-18 | Delete the app's collection and hub screens and words | FR-056, FR-059 |
| C-19 | Route screen | FR-019-FR-028, US2 |
| C-20 | Word checks, history, notification wording | FR-032, FR-054-FR-056 |
| C-21 | Dispatch page | FR-041-FR-047, US5 |
| C-22 | Exceptions page | FR-048-FR-050, US6 |
| C-23 | Settings › Routing; tours | FR-051, FR-060, US7 (Hub page, area permissions: done by A) |
| C-24 | Review sets on routes | FR-061, US8 |
| C-25 | Live updates | FR-047, FR-062 |
| C-26 | Alerts | FR-007, FR-050 |
| C-27 | Gateway recount | Assumptions (planning) |
| C-28 | Erasure | FR-063 |
| C-29 | Rollout order | Assumptions |
