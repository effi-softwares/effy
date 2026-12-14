# Feature Specification: Store Reviewer Access

**Feature Branch**: `129-store-review-access`

**Created**: 2026-12-09

**Status**: Draft (corrected by plan research R0, 2026-12-09)

**Input**: User description: "Store reviewer access for both mobile apps (customer and driver), so Apple and Google reviewers can sign in and use every part of each app in production. Four operator decisions are final (docs/store-submission/review-access.md, 'Decided (2026-12-09, the operator)'): (1) two review driver accounts sign in with a fixed six-digit code instead of an emailed one, only while back-office review access is switched on and only until its end date - needs a constitution amendment to Principle IV, done at /plan time; (2) review customers can place orders paid with points (never a card), never reaching a real shop or driver, kept out of reports, and cancelled with the points returned; (3) review accounts use four approved plus-addresses only: hello+review-apple@, hello+review-google@, hello+driver-apple@, hello+driver-google@ effyshopping.com - no other address may be invented; (4) a hidden demo shop and a demo postcode exist in production; real shoppers never see either. Scope: the back-office review-access switch with an end date (off by itself after it); marking the review customer and driver accounts; demo driver work kept open at any hour so a reviewer always has a run to work; demo customers' order history and a points top-up; the review notes and the 'App access' text for App Store Connect and Play Console."

## Background

Both Effy apps are about to be submitted to the App Store and Google Play. Each store has a person review each app, in production, before it is released, and again for every update. The research and the operator's four decisions are in `docs/store-submission/review-access.md`.

- **Apple** wants a working demo account, and every feature a reviewer cannot reach on their own described in the notes (no hidden features).
- **Google** wants sign-in details that work at any time, from anywhere, again and again - and says plainly that if the app normally sends a one-time code, the review account must not need one.
- **The two apps are reviewed separately**, by different people, often days apart, sometimes at the same time. The driver reviewer will never place a customer order to create work; the customer reviewer will never see a driver deliver. Each must find what they need already there.
- **Reviewers are not in Australia.** A US afternoon is early morning on Effy's clock: no real driver work is open, and the reviewer's own address is outside Effy's delivery area.

Today:

- **The customer app** can be signed into with an email and password, so a demo account works. But a reviewer **cannot pay** (production takes real cards only), and a real order would go to a real shop and a real driver.
- **The driver app cannot be signed into at all.** Drivers sign in with a code emailed to their work address, and the PIN works only on a phone Effy registered. A reviewer would also see an empty Today screen, or a run that has not opened.

This feature gives each store's reviewer of each app a ready account, work or orders to look at at any hour, and the words to paste into each store's form - without any reviewer touching a real customer, shop, driver, card, report or stock figure.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A driver app reviewer signs in with the code from the store form (Priority: P1)

An Apple reviewer opens the driver app, enters `hello+driver-apple@effyshopping.com` and, on the code screen, types the six-digit code given in App Store Connect. They are signed in. A Google reviewer does the same with `hello+driver-google@effyshopping.com` and the code given in Play Console, possibly at the same time, and neither affects the other. A week later, after review access has ended, the same code no longer works.

**Why this priority**: Without it the driver app is rejected by both stores before anything else is looked at. It is the only blocker that cannot be worked around by hand.

**Independent Test**: With review access on, sign in to the driver app on a phone Effy has never registered, with each review driver address and its code; then turn review access off and try again.

**Acceptance Scenarios**:

1. **Given** review access is on and before its end date, **When** a person enters a review driver's address and that account's code on the code screen, **Then** they are signed in, and the sign-in is recorded (which account, when, which app).
2. **Given** review access is on, **When** the same code is used again, from another phone or country, the next day, **Then** it still works (it is reusable).
3. **Given** review access is off, or its end date has passed, **When** the code is entered, **Then** it is refused exactly as a wrong code is refused, with no hint that review access exists.
4. **Given** any account that is not a review driver, **When** a review driver's code is entered for it, **Then** it is refused as a wrong code and counts towards that account's wrong-code limit.
5. **Given** a review driver, **Then** while review access is on it signs in with its code only (no code is emailed to it), and while review access is off the account cannot be used at all.
6. **Given** a review driver signed in with the code, **When** review access ends, **Then** within one hour that session can do nothing further and the app returns to sign-in.
7. **Given** the driver app, **When** the reviewer signs in, **Then** there is no new screen, button or wording for reviewers: the code is typed where an emailed code goes.

---

### User Story 2 - A driver app reviewer always finds a run to work, at any hour (Priority: P1)

Signed in at 3 a.m. on Effy's clock, the reviewer's Today screen shows a collection run and, after it, a delivery round, assigned and open. They collect the parcels at a demo shop (typing the code the app shows beside each parcel, or marking it by hand, as there are no printed labels), check them in at the hub, then deliver each one: one is chilled, one comes in two bags, one cannot be delivered and goes back. When they finish, a fresh set appears within minutes, so they can go through it again or explore another path.

**Why this priority**: A reviewer who signs in to an empty screen, or to a run that "hasn't opened yet", rejects the app as unfinished. Signing in (US1) is worthless without it.

**Independent Test**: With review access on, sign in as a review driver at an hour when no real round is open, complete every step of the demo work, and check a new set appears; at the same time, check that no real driver, shop, hub screen or back-office list saw any of it.

**Acceptance Scenarios**:

1. **Given** review access is on, **When** a review driver opens the app at any hour of any day, **Then** they have demo work assigned and open now: a collection run at the demo shop and a delivery round to demo addresses, worked through the same steps and screens real drivers use.
2. **Given** a demo work set, **Then** it holds at least three parcels, including one chilled parcel and one parcel in two bags, each with its code shown in the app.
3. **Given** a review driver who finishes their demo work (every parcel delivered or returned), **When** at most 10 minutes pass, **Then** a fresh set is assigned and open.
4. **Given** demo work left unfinished, **When** it has not been touched for 12 hours, or the operator asks for a reset, **Then** it is replaced by a fresh set.
5. **Given** the two review drivers, **Then** each has their own demo work; one reviewer's actions never change the other's.
6. **Given** demo work, **Then** no real driver is ever offered, assigned or shown it - whatever area they are cleared for, including drivers cleared everywhere - and no review driver is ever offered, assigned or shown real work.
7. **Given** demo work, **Then** the names and addresses on it are plainly demo ones at the demo postcode, never a real person's.
8. **Given** a proof-of-delivery photo or signature taken on demo work, **When** 7 days have passed, **Then** it is deleted.
9. **Given** review access is off, **Then** no new demo work is created.

---

### User Story 3 - A customer app reviewer places an order and pays with points (Priority: P1)

An Apple reviewer signs in to the customer app with `hello+review-apple@effyshopping.com` and the password from App Store Connect. Their saved address is already chosen, so they see real delivery windows. They fill a basket from the real catalogue, choose a window and pay: the whole total is taken from their points and no card is asked for. The order appears in Orders like any other. A day later it shows as cancelled with the points returned. No shop ever saw it.

**Why this priority**: A reviewer who cannot complete checkout reads the app as broken. Paying is the one part of the customer app a reviewer cannot reach today.

**Independent Test**: Sign in as a review customer, place an order, and confirm it is paid wholly in points, shows in Orders, and appears in no shop queue, driver work, back-office order list, report, stock figure or window's room; after the set time, confirm it is cancelled and the points are back.

**Acceptance Scenarios**:

1. **Given** a review customer at checkout, **Then** the order is paid wholly with points, and no card is ever asked for or charged.
2. **Given** a review customer's basket that costs more than their points, **When** they try to pay, **Then** the order is refused with one plain sentence saying this account pays with points only and to remove some items; nothing is written.
3. **Given** a placed review order, **Then** it shows in the customer's Orders and order page like any order, with its receipt.
4. **Given** a placed review order, **Then** no shop, driver, hub screen or back-office order list is ever given it; it takes no place in any delivery window's room; it holds and reduces no stock; it uses up no limited promotion use; and it is counted in no sales, insights, points or delivery report.
5. **Given** a placed review order, **When** 24 hours have passed, **Then** it is cancelled and its points returned, and the customer sees it as cancelled with the points returned, as a real cancellation is shown.
6. **Given** a review customer who cancels their own review order first, **Then** the ordinary cancellation shows and the points are returned.
7. **Given** a review customer, **When** they enter an address outside Effy's area (their own, abroad), **Then** they see the normal refusal; the notes tell them to use the saved address.

---

### User Story 4 - The operator turns review access on before a submission (Priority: P1)

Before submitting a driver app update, the operator opens back-office › Review access, turns it on with an end date two weeks away, and checks one readiness list: all four review accounts exist and are marked, neither customer is closing, both have their saved demo address and enough points, and each review driver has open demo work. Every line is ready, so they submit. Two weeks later review access switches itself off. Turning it on, off and every use of a code are listed in its activity log.

**Why this priority**: The fixed code is a deliberate weakening of driver sign-in; it must be on only while a review needs it, and someone must be able to see at a glance that everything a reviewer needs is in place.

**Independent Test**: Turn review access on with an end date, check the readiness list, wait past the end date (or set one in the past minutes away) and confirm it is off and the code refused.

**Acceptance Scenarios**:

1. **Given** an Administrator on Review access, **When** they turn it on, **Then** they must give an end date at most 30 days ahead; it cannot be turned on without one.
2. **Given** review access is on, **When** its end date passes, **Then** it is off by itself, with no one acting, and the log says it ended by date.
3. **Given** review access is on, **When** an Administrator turns it off or changes the end date, **Then** it takes effect at once and is logged.
4. **Given** a Manager or a customer service agent, **Then** they can see Review access but cannot change it.
5. **Given** Review access, **Then** it shows: on or off and the time left; each of the four review accounts with its readiness (exists, marked, not closing, saved demo address present, points above the floor, demo work open); recent code sign-ins; and the review orders placed and their state.
6. **Given** review access ends within 3 days, **Then** the page says so plainly.

---

### User Story 5 - The operator marks the review accounts and sets each driver's code (Priority: P1)

The operator creates the two review drivers in back-office as Effy creates any driver, using the two approved driver addresses, and registers the two review customers in the customer app with the two approved customer addresses and a password (the confirmation codes arrive in the `hello@` inbox). On Review access they mark each account as a review account; the system knows from the address which store it is for. For each review driver they set a code: it is shown once, to be pasted into that store's form, and afterwards can only be replaced.

**Why this priority**: Nothing in US1-US4 can apply until the accounts exist and are marked; and the four addresses are the only ones the operator approved.

**Independent Test**: Try to mark an account with any other address (refused); mark the four approved ones; set a code, confirm it is never shown again, and replace it.

**Acceptance Scenarios**:

1. **Given** an account whose address is one of the four approved ones (letter case ignored), with the matching audience, **When** an Administrator marks it, **Then** it becomes a review account for that store.
2. **Given** any other address, or an approved customer address on a driver account (or the reverse), **When** marking is attempted, **Then** it is refused.
3. **Given** a review driver, **When** an Administrator sets its code, **Then** a six-digit code is shown once; afterwards back-office shows only that a code is set and when, never the code.
4. **Given** a code is replaced, **Then** the old one stops working at once.
5. **Given** an Administrator unmarks a review account, **Then** its code (for a driver) stops working, its demo work is removed, and the change is logged; its past review orders stay review orders.
6. **Given** a review account, **Then** back-office's customer and driver lists label it "Review account", and back-office's order and dispatch tools do not act on its orders.

---

### User Story 6 - A customer app reviewer finds orders to look at straight away (Priority: P2)

Signed in, the reviewer opens Orders and already finds a delivered order (with its receipt), an order packed and waiting for its delivery time (with tracking), and a cancelled order with its points returned - so tracking, receipts and refunds can be reviewed without waiting for anything. Their points balance is always enough for a full basket.

**Why this priority**: The tracking and receipt screens are a large part of the app and otherwise empty for a new account. US3 alone already lets a reviewer order.

**Independent Test**: Sign in as each review customer; check the three orders and their states; spend points down, then check the balance is restored by the next top-up.

**Acceptance Scenarios**:

1. **Given** a review customer, **Then** their Orders always hold at least one delivered order, one packed and waiting ("Scheduled") and one cancelled with its points returned.
2. **Given** a reviewer who cancels, reorders from or otherwise changes those orders, or removes the saved demo address, **When** the next daily upkeep (or the operator's reset) runs, **Then** they are as described again.
3. **Given** a review customer's points, **When** the daily upkeep runs, or review access is turned on, **Then** the balance is brought back up to the set review amount.
4. **Given** points added to a review customer, **Then** they are counted in no points report or liability figure.
5. **Given** those prepared orders, **Then** like every review order they appear in no shop, driver, report or back-office order list.

---

### User Story 7 - The operator pastes ready-made words into each store's form (Priority: P2)

For each app and each store, the operator finds ready text kept with the other store submission documents: the "App Review Information" notes for App Store Connect and the "App access" instructions for Play Console. Each says which account to use, that the password or code is in the credentials field, what to try, the demo parcel codes, that orders are paid with points and cancelled afterwards, and every feature a reviewer cannot reach on their own (the Effy phone and PIN, returning a parcel). The real password and codes appear in none of it.

**Why this priority**: Without the notes a reviewer gets stuck or meets an undocumented feature (Apple 2.3.1). But they are text, written once; US1-US6 must exist first.

**Independent Test**: Read each of the four texts against the app it describes, follow it from scratch as a reviewer would, and check each fits its store's limit.

**Acceptance Scenarios**:

1. **Given** the four texts (customer and driver app, Apple and Google), **Then** each is in English, fits its store's limit (Apple's notes 4,000 bytes), and names only that store's review account.
2. **Given** a reviewer following a driver app text from scratch, **Then** they can sign in, work the whole run including a hand-over by typed code, a chilled parcel, a two-bag parcel and a returned parcel, and know what the Effy phone and PIN are and why they will not see them.
3. **Given** a reviewer following a customer app text, **Then** they know to use the saved address, that payment is in points with no card, that orders are cancelled afterwards, and to register a throwaway account before testing deletion.
4. **Given** any of the four texts, **Then** it contains no password, code or other address than the approved ones.
5. **Given** the operator's submission checklist, **Then** it lists, before every submission: review access on with an end date past the expected review, the readiness list all ready, the store's credentials fields filled.

---

### Edge Cases

- **Two reviewers at once.** Apple and Google review the same app at the same time: each has their own account, demo work and orders; nothing is shared.
- **A reviewer deletes a review customer.** It closes like any account. Review access shows it as closing; the operator restores it (122) before the next submission, or registers it again. No account is made undeletable.
- **The end date passes mid-review.** The code stops and fixed-code sessions end within an hour; the page warned 3 days earlier. The operator extends it before then.
- **The code leaks.** It reaches only demo work. Every use is listed; the operator replaces the code or turns access off, which takes effect at once.
- **Guessing the code.** Wrong codes count towards the same per-account and per-source limits as emailed codes.
- **A real driver cleared everywhere.** Is never offered demo work, including any area created for it later.
- **A real shopper types the demo postcode.** Gets the one refusal sentence, exactly as for a postcode Effy does not serve; the demo shop's products never appear to anyone, review customers included.
- **A real order to the demo postcode.** Impossible: only review customers are offered delivery there, and back-office's tools that move or re-address orders do not target it.
- **A review customer's basket is over their points.** Refused with the one points-only sentence; no card is asked for.
- **A review customer uses a promotion code.** It applies as for anyone, but uses up none of the promotion's limited uses.
- **A review driver marks a parcel as not delivered.** It goes back to the hub as real work would; the set still counts as finished and is replaced.
- **Review access is off.** Review customers can still sign in with their password and their orders are still review orders (the mark, not the switch, keeps orders away from real work); review drivers cannot be used at all, and no new demo work is made.
- **The reviewer photographs themselves as proof.** The picture is deleted at most 7 days later.
- **An account is unmarked while it has a review order open.** That order stays a review order and is still cancelled with its points returned.
- **The hub's real staff.** Never see demo parcels on the hub station or any hub list.

## Requirements *(mandatory)*

### Functional Requirements

**Review access**

- **FR-001**: Back-office MUST have one Review access switch for the whole platform, with a required end date at most 30 days ahead.
- **FR-002**: Review access MUST turn itself off when its end date passes, with no one acting.
- **FR-003**: Only an Administrator MAY turn review access on or off, change its end date, mark or unmark review accounts, set a review driver's code, or reset demo work; other back-office roles MAY view the page.
- **FR-004**: Every change to review access, every mark and unmark, every code set and every reset MUST be recorded (who, when, what), and shown in the page's activity log.
- **FR-005**: The Review access page MUST show a readiness list for each of the four review accounts: exists, marked, not closing, saved demo address present (customers), points at or above the floor (customers), code set (drivers), demo work open (drivers).
- **FR-006**: The page MUST warn when review access ends within 3 days.

**Review accounts**

- **FR-007**: Exactly four addresses MAY be review accounts: `hello+review-apple@effyshopping.com` and `hello+review-google@effyshopping.com` (customers), `hello+driver-apple@effyshopping.com` and `hello+driver-google@effyshopping.com` (drivers). Marking any other account MUST be refused. No other address may be created for this feature, including for demo recipients.
- **FR-008**: The store a review account is for (Apple or Google) MUST follow from its address.
- **FR-009**: Review accounts MUST be created the ordinary way (drivers by back-office, customers by registering), then marked; nothing about the account's sign-in, profile or deletion is special apart from the driver code.
- **FR-010**: Back-office customer and driver lists MUST label review accounts as such.

**Review driver sign-in**

- **FR-011**: Each review driver MUST have its own six-digit code, set by an Administrator, shown once when set and never readable afterwards.
- **FR-012**: A review driver's code MUST be accepted, in place of an emailed code, only for that account, only while review access is on and before its end date, and only while the account is marked.
- **FR-013**: The code MUST be reusable while those hold, from any phone and any place.
- **FR-014**: A refused code MUST look exactly like a wrong emailed code, and count towards the same wrong-code limits.
- **FR-015**: Every sign-in with a review driver's code MUST be recorded (account, time, app) and listed on Review access.
- **FR-016**: When review access ends, or the code is replaced, or the account is unmarked, a session that began with the code MUST be unable to act within one hour. While review access is off a review driver account MUST NOT be usable, and while it is on no code is emailed to it.
- **FR-017**: The driver app MUST need no new screen or wording for this: the code is typed where an emailed code goes.
- **FR-018**: The Effy phone PIN (124) MUST be unchanged; a review driver signs in with the code on an unregistered phone.

**Demo shop, postcode and work**

- **FR-019**: Production MUST have one demo shop and one demo postcode. The demo shop's products MUST never appear to any shopper (catalogue, search, home, counts), and it MUST never be given a real order.
- **FR-020**: Only review customers MAY be offered delivery to the demo postcode; to everyone else it MUST answer exactly as a postcode Effy does not serve, with the one refusal sentence.
- **FR-021**: While review access is on, each review driver MUST have demo work assigned and open at any hour: a collection run at the demo shop, then a delivery round to demo addresses at the demo postcode, worked through the same steps and screens as real work.
- **FR-022**: Each demo set MUST hold at least three parcels, including one chilled and one in two bags, each with its code shown in the app; the review notes explain typing it or marking a parcel by hand.
- **FR-023**: When a review driver finishes a set (every parcel delivered or returned), a fresh set MUST be open within 10 minutes; a set untouched for 12 hours, or reset by an Administrator, MUST be replaced.
- **FR-024**: Demo work MUST never be offered, assigned or shown to a real driver, whatever their clearance, and real work MUST never be offered, assigned or shown to a review driver.
- **FR-025**: Demo work MUST carry plainly demo names and addresses, never a real person's, and MUST NOT appear in any review customer's Orders.
- **FR-026**: Photos and signatures taken on demo work MUST be deleted at most 7 days after they were taken.
- **FR-027**: Demo work and its parcels MUST appear on no hub station, back-office order or dispatch list, shop screen, report or insights figure, and set off no alert meant for real operations.

**Review orders**

- **FR-028**: Every order placed by a review customer MUST be a review order.
- **FR-029**: A review order MUST be paid wholly with points; a card MUST never be asked for or charged. If the points do not cover the total, the order MUST be refused with one plain sentence (this account pays with points only; remove some items), and nothing written.
- **FR-030**: A review order MUST never be given to a shop, driver or hub; MUST take no place in a delivery window's room; MUST neither hold nor reduce stock; MUST use up no limited promotion use; and MUST be counted in no sales, insights, points, delivery or shop report.
- **FR-031**: A review order MUST show to the customer like any order (Orders, order page, receipt).
- **FR-032**: A review order MUST be cancelled 24 hours after it was placed, with its points returned, shown to the customer as an ordinary cancellation with points returned.
- **FR-033**: Back-office order, dispatch, refund and move tools MUST NOT act on review orders; Review access MUST list them with their state.

**Demo customer history and points**

- **FR-034**: Each review customer MUST have a saved address at the demo postcode, and at least one delivered order (with receipt), one packed and waiting for its delivery time and one cancelled with its points returned.
- **FR-035**: A daily upkeep, review access being turned on, and an Administrator's reset MUST restore the saved address, those three orders and the points balance (to the set review amount) if a reviewer changed them.
- **FR-036**: Points given to review customers MUST be counted in no points report or liability figure.

**Store texts**

- **FR-037**: There MUST be four ready texts, kept with the other store submission documents: the App Review Information notes (App Store Connect) and the App access instructions (Play Console), for the customer app and the driver app.
- **FR-038**: Each text MUST be in English, fit its store's limit, name only that store's review account, point to the credentials field for the password or code, and contain no password, code or unapproved address.
- **FR-039**: The driver texts MUST describe the demo run and how to hand over a parcel without a label (type the code the app shows, or mark it by hand), and every feature a reviewer cannot reach (the Effy phone and its PIN, returning a parcel); the customer texts MUST say to use the saved address, that payment is in points with no card, that orders are cancelled afterwards, and to register a throwaway account before testing deletion.
- **FR-040**: The store submission checklist MUST gain, for every submission: review access on with an end date past the expected review, the readiness list all ready, and each store's credentials fields filled.

### Key Entities

- **Review access**: one platform-wide state - on or off, end date, who changed it and when; its history.
- **Review account mark**: which of the four approved accounts is a review account, its audience (customer or driver) and its store (Apple or Google).
- **Review driver code**: per review driver - a six-digit code that is set, replaced, never readable; when it was set.
- **Code sign-in record**: each sign-in with a review driver's code - account, time, approximate origin.
- **Demo shop** and **demo postcode**: production records that exist only for review; hidden from all shoppers.
- **Demo work set**: one review driver's current collection run and delivery round, its parcels (with fixed codes), demo recipients, and when it was made, last touched and finished.
- **Review order**: an order by a review customer - paid in points, kept from all real work and reports, cancelled after 24 hours with points returned.
- **Demo customer history**: each review customer's saved demo address and three prepared orders.
- **Review points**: points given to review customers, outside every points report.
- **Store texts**: the four notes / App access instructions and the checklist lines.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At any hour of any day while review access is on, a person with only the store form's details signs in to the driver app and completes a whole collection run and delivery round in under 20 minutes, without contacting Effy.
- **SC-002**: In a week of review access with demo work finished repeatedly, every finished set is followed by open work within 10 minutes, every time.
- **SC-003**: A person with only the store form's details signs in to the customer app and places an order with no card in under 5 minutes, at any hour.
- **SC-004**: Over a week of review access with orders placed and demo work done by both reviewers, zero review orders, demo parcels or demo customers appear to any real shop, real driver, hub screen, back-office order or dispatch list, report or insights figure, and stock and window room are unchanged.
- **SC-005**: 100% of attempts with a review driver's code are refused outside review access, after its end date, after replacement, or for any other account.
- **SC-006**: The operator prepares either app for a submission (switch on, readiness all ready, texts pasted) in under 10 minutes.
- **SC-007**: The first four store reviews (two apps, two stores) raise no rejection for sign-in, missing demo content, payment, or an undocumented feature.

## Assumptions

- **24 hours** before a review order is cancelled, a **12-hour** idle limit before demo work is replaced, a **30-day** maximum end date, a **3-day** warning, **10 minutes** to fresh work and **7 days** for demo photos are this spec's defaults; the operator can change them by asking, they are not settings.
- **The set review points amount** is enough for any ordinary basket (e.g. A$1,000 of points); the exact figure is chosen at plan time.
- **One switch** covers both apps and both stores; the review customers need no switch, because the customer app already has passwords and their orders are kept away from real work by the mark.
- **Demo recipients** on driver work are demo names at the demo postcode. No new account or address is made for them: behind the scenes the demo orders belong to the same store's review customer, who is never shown them or told about them (FR-025).
- **The demo postcode** is chosen by the operator; the review customers' saved address is there, and they see Effy's real windows (later days are always on sale, so a window is always available).
- **Review customers browse the real catalogue**; only the demo shop's products are hidden, and the demo shop exists only for demo driver work.
- **Email to the four approved addresses** lands in the `hello@` inbox (the operator's), so registration and any emailed code reach the operator.
- **Real help contacts** (dispatch and hub desk numbers, the handbook) are a separate open item in `before-submitting.md`, not part of this feature.

## Dependencies

- ⚠ **A constitution amendment to Principle IV** (Auth Isolation): internal audiences sign in with a strictly single-use emailed code, with one bounded exception for the Effy phone PIN (v4.1.0). A reusable code for two review drivers is a second exception and MUST be written as narrowly: only the two marked review driver accounts, only while review access is on and before its end date, recorded on every use, limited like any code, never readable. Drafted and adopted at `/plan`, before any code is written.
- A production environment (database, domain, payment keys) - already an open item in `before-submitting.md`.
- Built features this depends on: points as a way of paying (074), account deletion and restore (122), back-office roles (119), the driver work sequence and labels (093, 096), stock holds (114), the activity log drawer (104).

## Out of Scope

- ~~Registering a reviewer's phone as an Effy phone, or showing a reviewer the PIN screen~~ - brought in by Amendment A.
- A demo mode, a reviewer-only screen in either app, or an account that cannot be deleted.
- Card payments by reviewers.
- Shop console or back-office review by the stores (they are not store apps).
- Real help contacts and the driver handbook's open rules.
- Distribution choices (unlisted App Store, closed Play track) - already decided.

## Amendment A - Review phones (2026-12-10)

**Why.** The driver app's sign-in screen offers "Set up as an Effy phone" to everyone. A reviewer who taps it is asked
for a code from the office and has none: a dead end, and a hidden flow (Apple 2.3.1; a 2.1 rejection). The operator
chose predefined codes reviewers can enter (2026-12-10). Constitution **v4.5.0** (approved the same day).

- **FR-A1** One **review setup code** (the registration code's format), made in Settings › Review access › Review phones
  (or by `make review-ready`), shown once, kept only as a digest. Replacing it stops the old one at once.
- **FR-A2** While review access is on, the setup code registers any phone as "Review phone N" (the lowest number free),
  as often as needed, at most **ten** registered at once. Off, or past ten: refused exactly like a wrong code.
- **FR-A3** A review phone's "Who's driving?" offers the **review drivers**, always, and no one else; every other phone
  never offers a review driver (this also closes a 129 leak: a review driver with demo work today was offered on real
  phones). A driver may start a shift only on the right kind of phone (409 `driver_unavailable`).
- **FR-A4** On a review phone the review driver signs in once with their review code, chooses a PIN, then signs in by PIN;
  lock, switch driver and end shift work as on any Effy phone. No PIN email is sent to a review driver.
- **FR-A5** When review access is turned off or ends, every review phone is **removed** (it forgets its registration at
  its next request) and anyone on one is signed out. The log says so.
- **FR-A6** Back-office › Fleet › Phones marks a review phone "Store reviewer's phone". The store texts give the
  setup-code steps with a placeholder the operator fills in at the store; `check-review-texts.mjs` refuses a real code.
- **FR-A7** `make review-check` sets up a test phone with the code through the real route, checks its "Who's driving?",
  and removes it again.

As built: migration `20261210090000_review_phones.sql`; `@effy/edge-shared/review` `setPhoneCode` / `phoneCodeState`;
`@effy/edge-shared/phones` `registerPhone` (review branch), `removeReviewPhones`, roster and `startSession` scoping;
fleet-review `POST /fleet/v1/review-access/phone-code` (staff gateway +1) and an upkeep step `phones`; back-office
Review phones section. Proved by `phones.container.test.ts` "review phones" (4 tests, local Postgres).

## Amendment B - Two review sets that never meet (2026-12-12)

**Why.** Everything around the four review accounts was shared: one demo shop, one pool of vans, one phone setup code
whose phones listed **both** stores' drivers, one switch. An App Store reviewer could meet the Google Play account, and the
accounts were named like `driver-apple` - not ordinary people. The operator asked for two complete, separate sets with
ordinary names (2026-12-12). Researched first: neither store limits how many demo accounts there are, what they are called,
or whether each store's reviewers get their own data (App Store 2.1 and 2.3.1; Play's App access). Constitution **v4.6.0**.

- **FR-B1** There are two **review sets**, one for App Store review and one for Google Play review. Each has one customer,
  two drivers, its own hidden demo shop, its own vans, its own phone setup code and review phones, and its own switch with
  its own end date (at most 30 days ahead, off by itself after it).
- **FR-B2** **The sets never meet.** Nothing of one set - an account, its shop, a van, a phone, demo work, an order - is
  offered to, shown to, issued to or used by the other set, or by any real account; and nothing real reaches a review
  account. Turning one set on or off, or replacing its codes, changes nothing of the other.
- **FR-B3** The six accounts use ordinary people's names and addresses on `effyshopping.com` (approved in v4.6.0). Every
  name a reviewer can read - a person, a shop, a street, a suburb, a phone - is an ordinary one: never "review", "demo",
  "test" or a store's name. The demo postcode is one no real address uses, so every street at it is fictional.
- **FR-B4** A set's two drivers sign in with **one code** for the set (a store's form holds one credential); the second
  driver is named in that store's notes for a second reviewer. Replacing the code signs both out.
- **FR-B5** A set's phone setup code makes a phone one of that set's phones; its "Who's driving?" lists exactly that set's
  two drivers. At most ten phones per set. A set's phones are removed when it is turned off or ends.
- **FR-B6** A set's own vans are issued only to its own drivers; a real van is never issued to a review driver, and a
  set's van never to anyone else.
- **FR-B7** Back-office › Settings › Review access shows each set on its own (switch, end date, driver code, phone setup
  code and phones, shop, vans, its three accounts and their readiness), then what both share (the demo postcode, the
  upkeep), the code sign-ins and the review orders, each naming the person and the store.
- **FR-B8** The first version's four accounts are retired: unmarked, drivers stood down, customers unable to sign in. No
  account may use those addresses again.
- **FR-B9** Each store text names only its own set; the check refuses a text naming the other set's shop or people.

As built: see `amendment-b-plan.md` (plan, built 2026-12-12) and FEATURE-HISTORY.
