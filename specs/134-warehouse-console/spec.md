# Feature Specification: Warehouse Console

**Feature Branch**: `134-warehouse-console`

**Created**: 2026-12-18

**Status**: Draft

**Programme**: Warehouse model, spec B of four (A delivery days and checkout · **B warehouse console** · C runs, routes and
drivers · D cleanup). Source: [docs/prd/2026-12-warehouse-prd.md](../../docs/prd/2026-12-warehouse-prd.md) - decisions
D1-D4, D12, D16-D19 and D21-D25 where they touch a warehouse, section 2 (Warehouses), section 5 (words), backlog tasks
B-01 to B-19, and the edges with spec C (B-11, B-12). Constitution v4.8.0. Starts from the platform as spec A
([133](../133-delivery-days-checkout/spec.md), built and in dev 2026-12-18) left it.

**Input**: User description: "Spec B of the warehouse programme: the warehouse console. Shops are Effy's own warehouses
and every user-facing word says 'Warehouse' (the code name `shop` stays). At the daily cut-off each warehouse's batch for
the day is fixed; it gets a buy list and pack sheets. Staff take items from the shelf or buy them from a supplier, pack,
label every bag and mark each package Ready. A warehouse runs its own orders without back-office approval: when it cannot
supply an order, managers or staff mark 'Can't supply' and the whole order is cancelled and refunded in full at once.
Courier orders are sent by hand and marked Sent with an optional tracking link. Returned bags are scanned back in. One
list of package statuses: Preparing · Ready · With driver · Delivered · Returning · Could not deliver · Sent by courier ·
Cancelled. Back-office manages warehouses (address, location, staff, closed days, pause). Stock never blocks a sale; only
a manual 'unavailable' does; stock stops at zero and the shortfall is 'to buy'. Everything an operator would tune is
configurable in back-office. No legacy: what the old model needed is deleted outright; dev data may be cleaned."

## Background

**Today (after spec A).** Customers are promised a delivery *day*: paid before the daily cut-off (default 11:00), the order
is for today; after it, the next delivery day; or a later day the customer chose. Stock no longer limits a sale - an
order's item that was not on the shelf at payment carries a "to buy" quantity. Courier orders (outside the postcode list)
have no day and are sent by hand. Spec A deleted the hub, collection runs, rounds, dispatch, courier services and
consignments, and the warehouse console's collection pickups, courier hand-over and "next collection" line.

What spec A left in the console is still the third-party-shop console: it says "shop" everywhere; it works order by order
as they arrive, with no idea of a day's batch; it caps a pick-list print at a fixed number of packages; a part that cannot
be filled waits for back-office to decide a refund; its Today page and Insights still show collection runs that no longer
exist; and the package status list still has "At hub", "Out for delivery", "With carrier" and "Problem", words from the
hub model.

**The idea.** A warehouse works by the day. Before the cut-off it sees a live preview of the day's work; at the cut-off
the batch is fixed, and the warehouse gets everything it needs to fill it: one buy list (what to buy from suppliers,
summed across the batch) and pack sheets (one per package, every line marked when it is not on the shelf). Staff fill each
package, label every bag and mark it Ready. When a warehouse cannot supply an order it says so, and the customer is
refunded in full at once - nobody in back-office has to approve it. Courier orders are packed the same way and sent by
hand. Bags that come back from a failed delivery are scanned in. Every screen says "Warehouse", and one short list of
package statuses is used everywhere.

## Clarifications

### Session 2026-12-18

- Q: Several courier parts send separately - how are their tracking links shown? → A: The order says "Sent by courier"
  only when the last part is sent, with every link listed as "Track parcel"; one notification.
- Q: Does the warehouse manager's existing line refund stay? → A: No. It is removed; "Can't supply" is a warehouse's only
  money action (partial refunds come later, D19).

### Corrections during planning (2026-12-18, operator: "do what is simple")

- A courier order joins the batch of the first cut-off after payment, with no closed-day skipping (FR-022).
- The can't-supply reasons are a fixed list, not a setting (FR-018, FR-037).
- There is no "packed short": Ready needs every line in full; otherwise the order is "Can't supply" (FR-015, FR-041).
- The "ready within an hour of payment" target and its "at risk" flag are removed (FR-041).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The day's batch (Priority: P1)

At 09:30 a warehouse manager opens Today's batch. It shows today's packages so far - 312 of them - marked "Not final:
orders can still come in until 11:00". At 11:00 the batch is fixed: 418 packages, the time it was fixed, and the counts by
status (Preparing, Ready, Cancelled) and by who delivers (Effy driver, Courier). Tomorrow's batch can be opened as a
preview too.

**Why this priority**: the batch is the warehouse's unit of work in the new model (D16); the buy list and pack sheets
are built from it, and nothing else in this spec makes sense without it.

**Independent Test**: with a test clock, pay orders for a warehouse before and after the cut-off; before the cut-off the
batch is a preview that grows; at the cut-off it is fixed and contains exactly the warehouse's packages for that day.

**Acceptance Scenarios**:

1. **Given** the time is before today's cut-off, **When** a warehouse user opens today's batch, **Then** it lists every
   package of this warehouse in paid orders for today, clearly marked as not final, and updates on its own as orders
   are paid, cancelled or moved, without a reload.
2. **Given** the cut-off has passed, **When** a warehouse user opens today's batch, **Then** it is marked fixed, with the
   time it was fixed, and lists the same packages the buy list and pack sheets are built from.
3. **Given** a later day, **When** a warehouse user opens its batch, **Then** it is a preview of the packages paid for that
   day so far, marked as not final.
4. **Given** a batch, **When** it is shown, **Then** each package shows its order number, who delivers ("Effy driver" or
   "Courier - send by hand"), its status in the one list's words, its bag count once packed, and - when the warehouse's
   own package is Ready but another part of the order is not - "Waiting for the rest of the order", never naming the other
   warehouse.
5. **Given** a fixed batch, **When** an order for that day is paid after the cut-off (a payment started before it and
   confirmed after), or staff cancel an order or change its day, **Then** the batch shows the change: a late order is
   added and marked as added after the cut-off, and a cancelled or moved package is shown as such rather than silently
   disappearing.
6. **Given** a day the warehouse is closed or paused, **When** its batch is opened, **Then** it says the warehouse is closed
   that day and lists whatever paid orders staff left on it.

---

### User Story 2 - Buy list (Priority: P1)

After the cut-off the manager opens the Buy list for today. It shows, for every product and size in the batch, the total
quantity ordered and how much of it is "to buy", grouped by storage (Frozen, Chilled, Room temperature). They print it and
send a staff member to the supplier.

**Why this priority**: stock never blocks a sale (D17), so the buy list is how the warehouse turns today's shortfall into
goods on the bench; without it the "to buy" quantities recorded at payment go unused.

**Independent Test**: build a batch where some items were short at payment; the buy list's totals equal the sum of the
batch's order lines and the sum of their "to buy" quantities, per product and size.

**Acceptance Scenarios**:

1. **Given** a batch, **When** the buy list is opened, **Then** it shows one row per product and size with the product,
   the size, the total quantity in the batch, the total "to buy" quantity and its storage, summed over every package in
   the batch that is still coming (cancelled packages are left out).
2. **Given** the buy list, **When** it is printed, **Then** the printout is the same list, headed with the warehouse, the
   day, whether the batch was fixed or a preview at print time, and the time printed.
3. **Given** the batch is still a preview (before the cut-off), **When** the buy list is opened or printed, **Then** it is
   clearly marked "Not final".
4. **Given** an item whose shelf count was unknown at payment, **When** the buy list is shown, **Then** that row says
   "Check the shelf" instead of a "to buy" figure.
5. **Given** a row with nothing to buy, **When** the list is shown, **Then** it can be filtered to "To buy only" so staff
   going to a supplier see only what to buy.

---

### User Story 3 - Pack sheets, bags and Ready (Priority: P1)

A staff member prints the pack sheets for the batch - one sheet per package, every line with its quantity, the lines not on
the shelf marked "Not on shelf - buy from supplier". They fill each package from the shelf and the supplier goods, pack it
into bags, print a label for every bag and mark the package Ready. The order's other warehouse is still packing, so the
package shows "Waiting for the rest of the order". When the second warehouse marks its package Ready, the order is
complete and back-office (and, from spec C, the run planner) can see it is ready to go.

**Why this priority**: packing and marking Ready is the warehouse's daily output (D18); an order can only be delivered
once every package is Ready (D20, D21).

**Independent Test**: print pack sheets for a batch of more than a hundred packages, pack two packages of a
two-warehouse order, label every bag and mark both Ready; the order becomes complete only after the second.

**Acceptance Scenarios**:

1. **Given** a batch, **When** pack sheets are printed, **Then** every package in the batch that is still coming gets
   one sheet, in one print, with no limit on how many packages a batch may print; each sheet lists the package's lines and
   marks every line with a "to buy" quantity "Not on shelf - buy from supplier".
2. **Given** a package being packed, **When** staff mark it Ready, **Then** the existing rule still holds: every bag of the
   package must have been labelled and accounted for, otherwise Ready is refused with which bags are missing.
3. **Given** a package is marked Ready, **When** it was the last package of its order not yet Ready, **Then** the order is
   complete, every screen that shows it updates without a reload, and the readiness is announced so the run planner of
   spec C can act on it.
4. **Given** a package is Ready but another package of the same order is not, **When** the warehouse looks at it,
   **Then** it shows "Waiting for the rest of the order"; back-office's order page names the warehouse still preparing.
5. **Given** a package is Ready and has not left the warehouse, **When** staff find a problem and reopen it, **Then** it
   goes back to Preparing (the existing one reversal) and the order is no longer complete.
6. **Given** a courier package, **When** it is packed and marked Ready, **Then** it moves to the courier list (User
   Story 5) and is never offered to a driver.

---

### User Story 4 - Can't supply (Priority: P1)

The supplier has no saffron and the warehouse has none on the shelf. A staff member opens the package, chooses "Can't
supply", picks a reason ("Supplier out of stock"), reads the confirmation - "This cancels the whole order and refunds the
customer in full. This can't be undone." - and confirms. At once the whole order is cancelled, the customer is refunded in
full and told so, the other warehouse's package for the same order shows Cancelled and that warehouse is told to stop
packing it, and back-office sees the cancellation with its reason. No one in back-office had to approve anything.

**Why this priority**: the operator decided a warehouse runs its own orders (D4) and that can't-supply cancels and refunds
the whole order at once (D19); until now a part that could not be filled waited for back-office.

**Independent Test**: mark a package of a two-warehouse order "Can't supply" as a staff member (not a manager); the order
is cancelled, the full amount refunded (card and points), the other package shows Cancelled, and the customer and the
other warehouse are notified.

**Acceptance Scenarios**:

1. **Given** a package that has not left the warehouse (Preparing or Ready), **When** a warehouse manager or a warehouse
   staff member chooses "Can't supply", **Then** they must pick a reason and confirm a step that says the whole order will
   be cancelled and refunded in full and that this cannot be undone.
2. **Given** they confirm, **When** it is saved, **Then** in one step the whole order is cancelled: every package of the
   order, in every warehouse, becomes Cancelled; the customer is refunded everything they paid (items, delivery fee, and
   points given back); any promotion use is given back as for any cancellation; and nothing waits for back-office.
3. **Given** the cancellation, **When** it is done, **Then** the customer is notified "Order cancelled - we couldn't supply
   it. We're refunding you in full" through their usual notification choices as a service notification they cannot
   turn off; every other warehouse with a package in the order is told the order was cancelled (without being told
   which warehouse or why); and every open screen updates without a reload.
4. **Given** the cancellation, **When** back-office opens the order, **Then** it shows Cancelled, "Couldn't supply", the
   warehouse that marked it, the reason, the person, the time and the refund, and the order's activity log records it.
5. **Given** a package that has already left the warehouse (with a driver, sent by courier, delivered) or an order already
   cancelled, **When** staff look at it, **Then** "Can't supply" is not offered, and a request to do it is refused.
6. **Given** two warehouses mark the same order "Can't supply" at the same moment, **When** both are saved, **Then** the
   order is cancelled and refunded exactly once, and the second is told the order was already cancelled.
7. **Given** the refund cannot be completed at once (the payment provider refuses or is unreachable), **When** the
   cancellation is saved, **Then** the order is still cancelled, the refund is retried as refunds are today, and
   back-office sees a refund that has not gone through as it does today; the customer's words only ever say the refund
   is under way.

---

### User Story 5 - Courier: send by hand (Priority: P2)

A customer outside the postcode list bought two items from one warehouse. In the warehouse, the order's package says
"Courier - send by hand". Staff pack it, label its bags and mark it Ready; it appears on the "Courier to send" list. They
take the parcel to the post office, then mark it Sent and paste the tracking link. The customer's order now says "Sent by
courier" with a Track parcel link and they receive a notification saying so.

**Why this priority**: courier orders are rarer than Effy deliveries (spec A, User Story 5) but each one must leave the
warehouse; without "Sent" a courier order can never be finished.

**Independent Test**: pay a courier order, pack it, mark it Sent with and without a tracking link; the customer's order
and notification follow, and the package never appears to drivers.

**Acceptance Scenarios**:

1. **Given** a courier order's package, **When** it is shown anywhere in the warehouse console, **Then** it says
   "Courier - send by hand" and nothing about drivers or runs.
2. **Given** the "Courier to send" list, **When** it is opened, **Then** it lists every courier package of this warehouse
   that is Ready and not yet sent, oldest first, with the order number, the bag count and the customer's delivery address
   for the label.
3. **Given** a Ready courier package, **When** staff mark it Sent, optionally with one tracking link, **Then** its status
   becomes "Sent by courier", the time and person are recorded, and it leaves the list. A tracking link that is not a
   web address is refused with a sentence saying so.
4. **Given** a courier order whose packages have all been sent, **When** the customer views it, **Then** it says "Sent by
   courier" with the tracking link (or "Tracking will follow by email" when none was given) and the estimate it was sold
   with, and the customer is notified once that their order was sent.
5. **Given** a courier order with packages in two warehouses, **When** each warehouse sends its own, **Then** each marks
   its own package Sent separately (the whole-order rule does not apply to courier); the customer's order keeps its earlier
   step until the last part is sent, then says "Sent by courier" once, with every tracking link listed as "Track
   parcel", and they are notified once.
6. **Given** a link was entered wrongly, **When** staff edit the tracking link of a sent package, **Then** the new link
   replaces it, the change is recorded, and the customer sees the new link without a second notification.
7. **Given** a courier package, **When** "Can't supply" is chosen before it is sent, **Then** User Story 4 applies.

---

### User Story 6 - Returned bags (Priority: P2)

A driver brings back two bags from a failed delivery. At the warehouse, a staff member opens Returned bags, scans each
bag's label, and the list shows them as returned, with the order, the attempt number and what happens next. A bag from
another warehouse is refused with "This bag belongs to another warehouse".

**Why this priority**: failed deliveries are spec C's, but the bags come back to the warehouse that packed them (D25),
and the warehouse needs one place to take them in. The scan is the edge spec C builds on (C-15, C-20).

**Independent Test**: put bags of a package in the returning state (as spec C's failed drop will), scan them at their
warehouse and at another warehouse; the first are taken in, the second refused.

**Acceptance Scenarios**:

1. **Given** a bag that is on its way back to its warehouse, **When** staff of that warehouse scan its label (or type its
   code), **Then** the bag is recorded as returned - who, when, at which warehouse - and the scan screen confirms it with
   the order number.
2. **Given** every bag of a package has been scanned back in, **When** the last one is scanned, **Then** the package is
   back in the warehouse, and the return is announced so spec C can put the order on its next delivery day.
3. **Given** a bag of another warehouse, a bag not on its way back, or a code that is no bag, **When** it is scanned,
   **Then** it is refused with a sentence that says which, and nothing is recorded.
4. **Given** the same bag is scanned twice, **When** the second scan arrives, **Then** it is accepted without recording a
   second return.
5. **Given** the Returned bags page, **When** it is opened, **Then** it lists the bags on their way back to this warehouse
   and the bags returned in the last days, each with the order, the attempt number and its state.
6. **Given** an order that could not be delivered after the last attempt (spec C), **When** its bags are returned,
   **Then** the list says "Could not deliver - dispose of the goods", so staff know not to repack it.

---

### User Story 7 - Every screen says "Warehouse" (Priority: P1)

A new warehouse staff member signs in. The browser tab and the installed app say "Effy Warehouse". Menus, page titles,
tours, notifications, emails to staff and the back-office pages about warehouses all say "Warehouse". Drivers' screens say
"Warehouse" for a pickup place. No user-facing text in these surfaces says "shop".

**Why this priority**: the warehouses are Effy's own (D1, D2); words that describe third-party shops mislead staff and
drivers and would ship to the stores.

**Independent Test**: walk every page of the warehouse console and back-office's warehouse pages, read the driver app,
staff emails and notifications; the automatic word check finds no user-facing "shop".

**Acceptance Scenarios**:

1. **Given** the warehouse console, back-office, the driver app, staff and customer emails, notifications and tours,
   **When** any user-facing text refers to a fulfilment place, **Then** it says "Warehouse" (or "warehouses"), never
   "shop", "store", "supplier's shop" or "partner".
2. **Given** the warehouse console, **When** it is opened in a browser or installed, **Then** its name and title are
   "Effy Warehouse".
3. **Given** a guided tour whose words change because of this rename, **When** a user opens its page, **Then** the tour
   has been rewritten word for word to its new text and its version raised, so they see it again.
4. **Given** any customer surface, **When** a customer reads it, **Then** it still never names or counts a warehouse.
5. **Given** a new piece of user-facing text that says "shop", **When** the automatic checks run, **Then** they fail.

---

### User Story 8 - Back-office manages warehouses (Priority: P1)

An operations manager opens Warehouses in back-office, adds "Dandenong warehouse" with its address and its location
(latitude and longitude, entered or pasted), adds its staff, sets its closed days (25 and 26 December) and activates it.
Later they pause it for an afternoon. A warehouse without a location cannot be activated.

**Why this priority**: warehouses are the platform's fulfilment nodes, and spec C's routes start from their locations
(D23); without a location there is no route.

**Independent Test**: create a warehouse without a location and try to activate it (refused); add the location and
activate it; pause it and close a day; customer availability and delivery days follow (as spec A's rules say).

**Acceptance Scenarios**:

1. **Given** the Warehouses list, **When** a manager opens it, **Then** it lists every warehouse with its name, status
   (Active, Paused, Closed today, Suspended, Disabled), suburb, staff count and products on sale, as a searchable,
   sortable list.
2. **Given** a warehouse's page, **When** a manager edits it, **Then** they can set its name, address, location (latitude
   and longitude), contact phone, notes, staff (add, change role, remove), closed days and pause, and every change is
   recorded in its activity log.
3. **Given** a location outside Australia, latitude or longitude out of range, or one missing, **When** a manager saves or
   activates, **Then** saving an incomplete location is refused with a sentence, and activating a warehouse without a
   location is refused with "Add the warehouse's location before activating it".
4. **Given** an active warehouse, **When** a manager tries to clear its location, **Then** it is refused.
5. **Given** a warehouse is paused, closed on a day or suspended, **When** customers browse or check out, **Then** spec
   A's rules apply unchanged (its products are off sale; its closed days skip a delivery day for baskets with its
   products).
6. **Given** the page's tour, **When** the page's words or layout change, **Then** the tour is rewritten and its version
   raised.

---

### User Story 9 - One list of package statuses (Priority: P1)

Wherever staff see a package - the warehouse console, back-office's order page and lists, the driver app - its status is
one of eight words: Preparing · Ready · With driver · Delivered · Returning · Could not deliver · Sent by courier ·
Cancelled. "At hub", "Out for delivery", "With carrier" and "Problem" are gone.

**Why this priority**: the status words are how the three staff audiences talk about the same package; a second
vocabulary sends people to the wrong place.

**Independent Test**: drive one package through each state (packing, Ready, sent by courier, can't supply, cancelled, and
- with test data standing in for spec C - with driver, delivered, returning, could not deliver); every staff surface shows
the same word.

**Acceptance Scenarios**:

1. **Given** a package, **When** any staff surface shows its status, **Then** it is exactly one of the eight words, worked
   out in one place from what happened to the package, and drawn by the one shared status pill on the web and its twin in
   the driver app.
2. **Given** a package that cannot be supplied or whose order was cancelled, **When** it is shown, **Then** it says
   Cancelled, with a one-line reason ("Couldn't supply", "Cancelled by the customer", "Cancelled by Effy").
3. **Given** an order with several packages, **When** a list shows one word for the order, **Then** it shows the least
   advanced package, with Cancelled only when all are cancelled.
4. **Given** the customer, **When** they follow an order, **Then** they keep their own simpler steps; a courier order that
   has been sent says "Sent by courier", and a cancelled order says "Cancelled".
5. **Given** a warehouse screen, **When** it shows a package delivered by Effy, **Then** it still says only "Effy driver"
   or "Courier" about who delivers, never "same-day" or "standard".

---

### User Story 10 - Today and Insights without collection runs (Priority: P2)

The warehouse manager's Today page shows the day's batch (fixed or not, counts by status, what is waiting for the rest of
the order, courier parcels to send, bags coming back) and the cut-off countdown. Insights shows sales, packing and
can't-supply figures. Neither shows collection runs, run times or what a driver took, which no longer exist.

**Why this priority**: the pages must describe the warehouse's real day; stale run figures are wrong, not just unused.

**Independent Test**: open Today and Insights; nothing refers to collection runs, the next collection or the hub.

**Acceptance Scenarios**:

1. **Given** the Today page, **When** it is opened, **Then** it shows today's batch summary (preview or fixed), the time
   left to the cut-off before it, the counts by status, packages waiting for the rest of their order, courier parcels to
   send, bags on their way back, and links to the buy list, pack sheets and the batch.
2. **Given** Insights, **When** it is opened, **Then** it shows no collection-run figures (what drivers came for, what was
   ready when a run arrived), and the figures that remain are unchanged in meaning.
3. **Given** an order's activity in the warehouse console, **When** it is shown, **Then** it no longer says "Collected by
   an Effy driver" or any hub step; Ready, Sent by courier, Can't supply, Cancelled and returned bags are recorded in it.

---

### Edge Cases

- **A payment confirmed just after the cut-off for today** (started before it, as spec A allows): the order joins the fixed
  batch as "added after the cut-off"; the buy list and pack sheets include it, and a print made before it does not.
- **Staff change an order's day into a fixed batch or out of one**: the order leaves the old day's batch (shown as moved)
  and joins the new one (shown as added after the cut-off when that batch is already fixed).
- **A customer cancels while the warehouse is packing**: the package becomes Cancelled, the batch and lists show it, and
  the warehouse is told to stop.
- **Can't supply on a disputed payment** (130): the order is cancelled at once; the refund waits as a held refund while
  the dispute is open (130's rule for a refund not started by staff); the customer is told only once it is paid.
- **Can't supply on an order paid partly or wholly with points**: the points are given back in full with the card refund.
- **Can't supply on a review-set order** (129): it is cancelled; it has no packages, so this cannot arise from a warehouse.
- **Can't supply after a package is Ready**: allowed while no package of the order has left a warehouse.
- **Can't supply after another warehouse's package left** (a courier part already sent): not offered; staff contact
  back-office, who cancel and refund by their own tools.
- **A warehouse with no orders for a day**: the batch, buy list and pack sheets say there is nothing for that day.
- **Shelf counts change during the day**: the buy list uses the "to buy" quantities recorded at payment; it does not
  recompute from the shelf, so it does not change under the person shopping.
- **A size marked unavailable after it was paid for**: the paid order is unaffected; the warehouse fills it or marks the
  order "Can't supply".
- **The cut-off moved during the day** (spec A allows it): the batch is fixed at the new cut-off.
- **A warehouse paused after its batch was fixed**: the paid orders stay in the batch; pausing only stops new sales.
- **A bag scanned back in before every bag of its package**: the package is shown as partly returned until all are in.
- **A courier tracking link for an order later cancelled by staff**: the cancellation and refund follow back-office's
  existing rules; the warehouse sees the package Cancelled.
- **Two staff mark the same package Ready or Sent at once**: one succeeds; the other sees it already done.
- **A location typed with latitude and longitude swapped**: refused because it falls outside Australia.

## Requirements *(mandatory)*

### Functional Requirements

**Words (B-01, B-14, B-16)**

- **FR-001**: Every user-facing text in the warehouse console, back-office, the driver app, staff and customer emails,
  notifications, guided tours and staff documents MUST call a fulfilment place a "warehouse", never a "shop". The code
  name stays as it is; only what people read changes.
- **FR-002**: The warehouse console's name and title MUST be "Effy Warehouse", in the browser and when installed.
- **FR-003**: An automatic check MUST fail any user-facing text in those surfaces that says "shop" (allowing only words
  that are not about a fulfilment place, such as "shopping" or "shopper").
- **FR-004**: Customer surfaces MUST still never name or count a warehouse.

**The day's batch (B-05)**

- **FR-005**: A warehouse's batch for a day MUST be every package of that warehouse in paid orders for that day, plus its
  courier packages assigned to that day (FR-022).
- **FR-006**: Before the day's cut-off the batch MUST be a live preview, marked "Not final", that updates without a
  reload. At the cut-off it MUST be fixed: the time it was fixed is recorded and shown, and the buy list and pack sheets
  are built from it.
- **FR-007**: After the batch is fixed, a change to it (a late-confirmed payment for the day, a cancellation, a staff
  change of day, can't supply) MUST be shown as a change - "added after the cut-off", "moved to another day",
  "cancelled" - never as a silent addition or disappearance.
- **FR-008**: A warehouse user MUST be able to open the batch for today and for any later day within the days a customer
  may choose ahead, and for past days to look back.
- **FR-009**: Each package in a batch MUST show its order number, who delivers ("Effy driver" or "Courier - send by
  hand"), its status in the one list's words (FR-031), its bag count once packed, and "Waiting for the rest of the order"
  when it is Ready and another package of the order is not.

**Buy list (B-06)**

- **FR-010**: The buy list for a batch MUST show one row per product and size with the total quantity and the total "to
  buy" quantity across every package of the batch that is still coming, and the storage (Frozen, Chilled, Room
  temperature); rows MUST be grouped by storage and can be filtered to those with something to buy.
- **FR-011**: A row whose shelf count was unknown at payment MUST say "Check the shelf" instead of a "to buy" figure.
- **FR-012**: The buy list MUST be printable, headed with the warehouse, the day, "Fixed at 11:00" or "Not final", and
  the time printed.

**Pack sheets (B-07)**

- **FR-013**: Pack sheets MUST be one sheet per package of the batch that is still coming, each listing the package's
  lines and quantities, with every line that has a "to buy" quantity marked "Not on shelf - buy from supplier".
- **FR-014**: A whole batch's pack sheets MUST print in one go, however many packages the batch has - no fixed maximum -
  and staff MUST still be able to print one package's sheet on its own.

**Ready (B-11)**

- **FR-015**: Marking a package Ready MUST keep the existing every-bag rule: every bag labelled and accounted for, or
  Ready is refused naming the missing bags. Every line MUST also be gathered in full: there is no "packed short" - a line
  that cannot be found or bought makes the order "Can't supply" (FR-018). Reopening a Ready package that has not left
  MUST stay allowed.
- **FR-016**: When an order's last package becomes Ready, the order MUST become complete, and its completion MUST be
  announced to every screen that shows it and to the driver operation (for spec C's runs). A courier order's completion
  is never offered to drivers.
- **FR-017**: Back-office's order page MUST show which warehouses are Ready and which are still preparing, naming them;
  the warehouse console MUST show only "Waiting for the rest of the order".

**Can't supply (B-08)**

- **FR-018**: A warehouse manager or warehouse staff member MUST be able to mark a package of their own warehouse "Can't
  supply" while no package of its order has left a warehouse (not with a driver, sent by courier or delivered) and the
  order is not cancelled. A reason MUST be chosen from a short list ("Supplier out of stock", "Damaged or unfit",
  "Discontinued", "Other" with a note) and a confirmation step MUST say the whole order will be cancelled and refunded in
  full and that this cannot be undone.
- **FR-019**: Confirming MUST, in one step and with no back-office approval: cancel the whole order; mark every package
  of it in every warehouse Cancelled; refund the customer everything they paid (items and delivery fee, card and points)
  through the platform's one refund path; give back any promotion use as any cancellation does; and record who, when,
  which warehouse and why.
- **FR-020**: It MUST notify the customer ("Order cancelled - we couldn't supply it. We're refunding you in full"),
  as a service notification through their usual choices; tell every other warehouse with a package in the order that it
  was cancelled, without naming the warehouse or the reason; and update every open screen without a reload. The words say the refund is under way, never that it has arrived; a
  refund that cannot be completed at once is retried and shown to back-office as it is today.
- **FR-021**: Two "Can't supply" requests for the same order MUST cancel and refund it exactly once. The old path - a
  part that cannot be filled waiting for back-office to propose or decide a refund - MUST be removed.

**Courier (B-09)**

- **FR-022**: A courier order MUST join the batch of the first cut-off after it was paid: paid before a day's cut-off, that
  day's batch; after it, the next day's - no daily limit and no closed-day skipping (courier orders have no delivery day).
  It MUST appear on that batch's buy list and pack sheets, and stays on "Courier to send" until it is sent, whatever the
  day.
- **FR-023**: Courier packages MUST be shown as "Courier - send by hand" and MUST NOT be offered to drivers or runs.
- **FR-024**: A "Courier to send" list MUST show every Ready, unsent courier package of the warehouse, oldest first, with
  the order number, bag count and the customer's delivery address and name for the label.
- **FR-025**: Staff MUST be able to mark a Ready courier package Sent, with one optional tracking link (a web address,
  checked), recording who and when; its status becomes "Sent by courier". Each warehouse sends its own packages; the
  whole-order rule does not apply. Staff MUST be able to correct a tracking link afterwards (recorded, no second
  notification).
- **FR-026**: The customer's order MUST say "Sent by courier", with the tracking link or "Tracking will follow by email",
  and the estimate it was sold with. With several parts, the order MUST say "Sent by courier" only when the last part is
  sent, listing every part's link as "Track parcel", and the customer MUST be notified once, then.

**Returned bags (B-12; the edge with spec C)**

- **FR-027**: Warehouse staff MUST be able to scan (or type) a bag's code to record that a bag on its way back to their
  warehouse has returned - who, when, where. A bag of another warehouse, a bag not on its way back or an unknown code
  MUST be refused with a sentence that says which; a repeat scan MUST be accepted without a second record.
- **FR-028**: When every bag of a package has returned, the package MUST be recorded as back in its warehouse and the
  return announced, so spec C can retry the order or close it.
- **FR-029**: A Returned bags page MUST list the bags on their way back to the warehouse and those returned recently,
  with the order, the attempt number and what happens next ("Will be retried", or "Could not deliver - dispose of the
  goods").
- **FR-030**: Putting bags on their way back (a failed drop), retrying the order on its next day, the attempts limit and
  "Could not deliver" with its refund are spec C's; this spec only takes bags in and shows them.

**Package statuses (B-03, B-16)**

- **FR-031**: A package's status MUST be one of eight words, the same on every staff surface and in the driver app:
  **Preparing · Ready · With driver · Delivered · Returning · Could not deliver · Sent by courier · Cancelled**, worked
  out in one place from what happened to the package, with one shared pill on the web and its twin in the driver app.
  "At hub", "Out for delivery", "With carrier" and "Problem", and the "collected" step, MUST be removed.
- **FR-032**: A package returned to its warehouse and waiting to be retried MUST read "Ready" (it is packed and waiting
  for its next run); a package cancelled for any reason MUST read "Cancelled" with a one-line reason.
- **FR-033**: An order shown with one word MUST show its least advanced package; Cancelled only when every package is.
- **FR-034**: The customer's order steps MUST stay the customer's own simpler words, with "Sent by courier" for a sent
  courier order and "Cancelled" for a cancelled one; the automatic word checks for warehouse and driver screens MUST be
  updated to the new list.

**Warehouses in back-office (B-02, B-15)**

- **FR-035**: Back-office's "Shops" area MUST become "Warehouses": a list (name, status, suburb, staff count, products on
  sale) and a page per warehouse to edit its name, address, location (latitude and longitude), contact phone, notes,
  staff, closed days and pause, with every change in its activity log.
- **FR-036**: A warehouse's location MUST be required while it is active: activating one without a location MUST be
  refused, an active one's location cannot be cleared, and a location outside Australia or out of range MUST be refused.
  The location is entered by hand; nothing looks addresses up.
- **FR-037**: Every value an operator would tune for a warehouse - its name, address, location, closed days, pause and
  staff - MUST be editable in back-office without a release. The can't-supply reasons are a fixed list of four words
  (FR-018), not a setting.

**Warehouse console pages (B-13, B-14)**

- **FR-038**: The warehouse console MUST have: Today (the batch summary, User Story 10), the day's batch, Buy list,
  Pack sheets, Courier to send and Returned bags, beside the existing orders, catalogue, availability, insights,
  notifications and settings. Every new or changed page MUST have its guided tour (word for word from this spec's plan,
  version raised when rewritten) and a loading state in the page's own shape.
- **FR-039**: "Can't supply" MUST be offered from a package's page and from the batch, always through the confirmation
  step of FR-018.

**Stock words (D17)**

- **FR-040**: No warehouse or back-office screen may call a shelf count of zero "out of stock" or suggest a product is
  not selling because of it. Shelf counts are shown as what is on the shelf ("None on shelf", "Low on shelf"); the only
  way to stop a sale is marking a product or size Unavailable, and that word is used for it alone.

**Removal (no legacy; B-04, B-10, B-18)**

- **FR-041**: Everything only the old model needed in the warehouse console MUST be removed outright: the collection-run
  figures in Insights and what records them; the collection runs, courier pickups and "what the driver took" on Today;
  "Collected by an Effy driver" and hub steps in order activity; run-time and next-collection displays; the "collected"
  status; the cap on how many packages one pick-list print may hold; and the back-office refund proposal for a part that
  cannot be filled; recording a line as short while packing, and the customer's "some items aren't available" notice it
  sent; the "ready within an hour of payment" target and its "at risk" flag (the batch and the day replace them); and the
  warehouse manager's line refund of their own share of an order. Their tests, checks, words
  and tours MUST go with them.
- **FR-042**: Dev data MAY be cleaned to match (statuses, figures); no old record is converted.

**Notifications and emails (B-17)**

- **FR-043**: Customers MUST get two new notifications, each by their usual channels as service notifications: "Order
  cancelled - we couldn't supply it" (with the refund) and "Your order was sent by courier" (with the tracking link when
  there is one). Warehouse staff MUST be told when an order they hold a package of is cancelled.

**Checks**

- **FR-044**: Automatic checks MUST keep in one place: the package status words; the can't-supply cancellation (one way
  to cancel and refund from a warehouse); the return scan (one writer of a returned bag); and every action that changes a
  package or order announces it to open screens.

### Key Entities *(include if feature involves data)*

- **Warehouse** (existing "shop"): name, address, location (latitude, longitude - required while active), contact,
  status, staff, closed days, pause.
- **Batch**: a warehouse's packages for one delivery day; a preview until the cut-off, then fixed with the time it was
  fixed; later changes recorded as added, moved or cancelled.
- **Buy list row**: product, size, storage, total quantity and total "to buy" quantity over a batch (derived, not kept).
- **Pack sheet**: one package's lines, with "not on shelf" marks (derived, not kept).
- **Package** (existing): one warehouse's share of an order; its status from the one list; bags; Ready; can't supply
  with reason; sent by courier with time and tracking link.
- **Can't-supply record**: which package, warehouse, person, reason, note, time, and the order cancellation and refund it
  caused; never edited.
- **Returned bag record**: which bag, warehouse, person, time; never edited.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every test batch, the packages listed, the buy list's totals and the pack sheets agree exactly: the buy
  list's quantity and "to buy" per product and size equal the sums over the batch's live order lines - 100%.
- **SC-002**: A warehouse can print the buy list and the pack sheets of a 1,000-package batch, each in one action, with
  every package present.
- **SC-003**: "Can't supply" goes from the staff member's confirmation to a cancelled order, a full refund requested and
  the customer and other warehouses notified with no back-office step - in 100% of test cases, with no order refunded
  twice under 20 simultaneous requests.
- **SC-004**: A staff member can mark a package "Can't supply" in three taps or fewer from the package, and a courier
  package Sent (with a link) in two taps and a paste.
- **SC-005**: Every staff surface and the driver app shows the same one of the eight status words for the same package,
  across a test run covering every state.
- **SC-006**: A search of the user-facing text of the warehouse console, back-office, the driver app, emails,
  notifications and tours finds no "shop" referring to a fulfilment place, and no collection-run, hub, "At hub", "Out for
  delivery", "With carrier" or "Problem" status wording.
- **SC-007**: No warehouse can be active without a location, and every warehouse value in section 2 of the PRD is
  editable in back-office.
- **SC-008**: Every bag scanned back in at its own warehouse is recorded once; every bag scanned at the wrong warehouse is
  refused - 100% in the test run.

## Assumptions

- **Programme order.** Spec A is built (delivery days, to-buy quantities, courier as one estimate and fee, the old
  operation's code deleted). Spec C builds runs, routes, the driver app's new work, failed drops, the attempts rule and
  "Could not deliver"; this spec only defines their words, receives the returned bags and announces readiness and returns
  for C to use. Between B and C no package reaches "With driver", "Delivered" by a driver, "Returning" or "Could not
  deliver" in dev; those words are proved with test data.
- **What spec A already did or made moot** (not respecified here):
  - **B-10** - the collection pickup actions, the courier hand-over action, the courier-pickup rule and the next-collection rule
    (099) with its fields were deleted by A. What is left for B is the screen remains: the Today page's collection runs
    and courier pickups, "Collected by an Effy driver" in order activity, and the "collected" status (FR-041).
  - **B-03** in part - A removed the consignment and hand-off facts the "With carrier" status was worked out from, so
    "With carrier" cannot arise today; B replaces it with "Sent by courier".
  - **B-17** in part - A deleted the old "sent with a courier" email; B brings its successor.
  - **The stock rule** (D17) - A made "on sale" mean active and recorded the shortfall as "to buy"; B only uses the
    figure and fixes the stock words (FR-040).
  - **The day rule, the cut-off and closed days/pause** - A's; B reads them and adds nothing to them.
- **A batch is not something staff create or close**; it is fixed by the clock at the cut-off. Nothing in this spec lets
  a warehouse refuse or move an order other than "Can't supply"; moving a day is back-office's "Change day" (spec A).
- **Courier orders' batch** (FR-022) is the first cut-off after payment, so they are packed with the same batch work; the
  "Courier to send" list is the backstop for any day.
- **The buy list records nothing**: buying is not ticked off or tracked; staff work from the printout. Goods bought for an
  order go into its package and do not change the shelf count.
- **Shelf-count alerts** (low on shelf, none on shelf) stay as restocking information under the new words (FR-040);
  they never stop a sale.
- **No partial refunds by a warehouse** (Clarifications, 2026-12-18): the warehouse manager's line refund is removed;
  "Can't supply" is a warehouse's only money action. A partial refund is back-office's until the later spec (D19).
- **Can't-supply reasons** are a fixed list of four (FR-018); a new reason is a release, not a setting (operator: "do
  what is simple").
- **"Can't supply" is a whole-order decision only**: there is no line-level can't supply and no substitution in this
  spec (partial handling comes later, D19).
- **Location**: latitude and longitude are entered by hand (D23: no geocoding). Spec C uses them and the postcode
  centroids; B only requires and checks them.
- **Back-office exceptions** (incomplete after the last run, failed, could not deliver) are spec C's pages; B shows a
  refund that has not gone through on the order page and in back-office's existing refund views.
- **Staff roles**: managers and staff may both mark Ready, Sent, Can't supply and scan returns; managing the warehouse's
  team stays with managers, and the warehouse's details with back-office.
- **Review sets (129)**: each set's hidden demo shop becomes a demo warehouse in words only; its demo work is rebuilt in
  spec C (C-24).
- **Rollout (operator, never run by Claude)**: the data change → warehouse service → staff orders service → back-office
  settings service → warehouse console → back-office console (B-19), then the driver app build for its words.

## Backlog Coverage

Every task of spec B in the PRD backlog, and where its behaviour is specified (so `/speckit-plan` and `/speckit-tasks`
miss none).

| Tasks | Behaviour | Requirements |
|-------|-----------|--------------|
| B-01 | "Warehouse" in every user-facing word; automatic check | FR-001 to FR-004, US7, SC-006 |
| B-02 | Warehouse location, required while active | FR-036, US8, SC-007 |
| B-03 | Package states: can't supply, sent by courier, returning, returned; "collected" removed | FR-018, FR-025, FR-027, FR-031, FR-041 |
| B-04, B-18 | Collection-run figures removed from Insights | FR-041, US10 |
| B-05 | The day's batch, preview then fixed | FR-005 to FR-009, US1 |
| B-06 | Buy list | FR-010 to FR-012, US2, SC-001 |
| B-07 | Pack sheets, no print cap | FR-013, FR-014, US3, SC-002 |
| B-08 | Can't supply → whole order cancelled and refunded, no approval, managers and staff | FR-018 to FR-021, US4, SC-003 |
| B-09 | Courier to send, Sent with tracking link | FR-022 to FR-026, US5 |
| B-10 | Deletions - mostly done by spec A (see Assumptions); screen remains | FR-041 |
| B-11 | Ready keeps the every-bag check; completion announced for spec C | FR-015 to FR-017, US3 |
| B-12 | Return scan and Returned bags (edge with C-15, C-20) | FR-027 to FR-030, US6, SC-008 |
| B-13 | Console pages; can't supply with a confirm step; run displays removed | FR-038, FR-039, FR-041 |
| B-14 | Tours, "Effy Warehouse", skeletons | FR-002, FR-038 |
| B-15 | Back-office Warehouses | FR-035 to FR-037, US8 |
| B-16 | Package status words, one list, twins, word checks | FR-031 to FR-034, US9, SC-005 |
| B-17 | Customer notifications: cancelled (can't supply), sent by courier | FR-020, FR-026, FR-043 |
| B-19 | Rollout order | Assumptions (Rollout) |
