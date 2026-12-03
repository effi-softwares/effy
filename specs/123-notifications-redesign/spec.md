# Feature Specification: Notifications Redesign and Complete Driver Notifications

**Feature Branch**: `123-notifications-redesign`
**Created**: 2026-11-29
**Status**: Built 2026-11-29 (not deployed)
**Input**: User description: "Improve the notification pages in the customer app, the driver app and the customer website: no
box to reach settings, a better settings page, professional, modern, minimal. The driver app has only one or two notification
things; complete the driver app's notifications. Design approved 2026-11-29 (settings option A; two switches per row refused)."

**Design**: [docs/reference-screens/Effy Notifications Redesign/Notifications.html](../../docs/reference-screens/Effy%20Notifications%20Redesign/Notifications.html)

## Background

Specs 109–116 gave every person a lasting notification record, an inbox with a bell, choices and consent, and messages from
back-office. What it looks like has not been designed as a whole, and the driver side is thin:

- **The customer's way into settings is a box at the bottom of the list.** It takes as much room as two notifications.
- **The settings page is six boxes** with a switch for each way of being reached, one under another.
- **One order fills the inbox.** Confirmed, packed, out for delivery and delivered are four rows that do not say which order.
- **Drivers are told almost nothing useful.** "A new run has been assigned to you." does not say which run, when, or how
  much. Nine things dispatch does for a driver send nothing at all. There is no settings page and no way to check that the
  phone really receives work.
- **A defect**: stopping offers in the app says "You won't get  from Effy any more"; the word is missing.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A clear inbox on every surface (Priority: P1)

A shopper opens Notifications in the app or on the website. One row says "Out for delivery, order EFY-7K2M9P" and "2 earlier
updates". The header has a settings icon and, while something is unread, a mark-all-read icon. Plain tabs show All, Unread
and the kinds they have. A driver sees the same list, where each run is one row that says which run it is.

**Why this priority**: everyone sees the inbox; it is what the operator asked for first.

**Independent Test**: place one order and let it be delivered; one row stands for it, opens the order, and unfolds to the
earlier updates. Two runs changed several times are two rows for the driver.

**Acceptance Scenarios**:

1. **Given** four notifications about one order, **When** the inbox opens, **Then** one row shows the newest with the order
   number and "3 earlier updates", filed under the newest one's day.
2. **Given** that row, **When** "3 earlier updates" is tapped, **Then** the earlier ones unfold with their times and the
   order does not open; tapped again, they fold.
3. **Given** any update in the row is unread, **Then** the row is unread; **When** it is opened, **Then** all its updates
   are read, on every device.
4. **Given** a row with several updates, **When** it is archived, **Then** all of them leave the list; **When** Undo is
   chosen, **Then** exactly those come back.
5. **Given** more updates of the same order on a later page, **When** that page loads, **Then** they join the row already
   shown instead of making a second row.
6. **Given** something is unread, **Then** the mark-all-read icon shows; **Given** nothing is, **Then** it does not.
7. **Given** anything archived, **When** Archived (the last tab) is chosen, **Then** what was archived is listed, one row
   per order as elsewhere; **When** a row there is swiped, **Then** it goes back to the inbox, with Undo. The tabs always
   show, so Archived can always be reached (2026-12-03; it replaced "a short inbox shows no tabs").
8. **Given** notifications from the last seven days, **Then** they are under Today, Yesterday and Last 7 days, and older ones
   under Earlier.
9. **Given** an important notification that is still pinned, **Then** it stays on top, set apart, until read or its time.

---

### User Story 2 - One row, one answer in settings (Priority: P1)

A shopper taps the settings icon. Five rows say in words how Effy reaches them: "Order updates - Phone and email", "Offers -
Off". They tap Offers and pick one of four answers. No switches.

**Why this priority**: the second thing the operator asked for, and the page that carries consent.

**Independent Test**: change each kind to each answer in the app and on the website; each is kept, shows on the other, and
decides what is sent.

**Acceptance Scenarios**:

1. **Given** any kind they may change, **When** it is tapped, **Then** Phone and email, Phone, Email and Off are offered with
   the current one marked, and the choice is kept at once and shown in the row.
2. **Given** the save fails, **Then** the row shows the old answer again and says it could not be saved.
3. **Given** Offers or News is Off, **When** Phone is chosen, **Then** that is their yes, recorded with the words they were
   shown; **When** Off is chosen later, **Then** that is their no and nothing of that kind is sent.
4. **Given** Offers or News, **When** an answer with email is chosen and they have not agreed to email for it, **Then** Effy's
   email words are shown and must be accepted first; "Not now" keeps Phone when "Phone and email" was chosen, and changes
   nothing when "Email" was chosen.
5. **Given** Order updates or Points, **When** Off is chosen, **Then** no phone notification or email is sent and the items
   still appear in Notifications; the sheet says so.
6. **Given** notifications are off on the phone, **Then** one notice at the top says so with one button that opens the
   phone's settings, and the rows still work.
7. **Given** Important and Support, **Then** one row says they are always on and cannot be changed.
8. **Given** the website, **Then** the same rows and answers show, in a dialog on a wide screen and a bottom panel on a phone.

---

### User Story 3 - Drivers are told what matters, in words they can act on (Priority: P1)

A driver's phone says "New run assigned - Delivery run, today 4–6 pm, 7 drops". Later: "Work was added to your run - 9 drops now".
Dispatch clears their vehicle: "Your vehicle is cleared to drive".

**Why this priority**: a driver who does not know works late or drives to the hub to ask.

**Independent Test**: perform each event in the table below in dev; the driver gets exactly one notification with the stated
words, and tapping it opens the stated place.

| Event | Says | Opens |
|---|---|---|
| Run assigned (reworded) | New run assigned · kind, day and time, how many stops | the run |
| Run changed (reworded) | Work was added to your run / taken off your run / Your stops were reordered · which run, how many stops now | the run |
| Run removed (reworded) | A run was taken off you · which run | Today |
| Run opens soon (reworded) | Your delivery run opens at 3:20 pm · which run, how many stops | the run |
| Runs today (unchanged) | You have 2 runs today | Today |
| Run is open (new) | Your delivery run is open · when and how many | the run |
| Run is running late (new) | Load your van / Check in at the hub · which run | the run |
| A reported problem is closed (new) | Dispatch closed your report | Today |
| A reported package is settled (new) | The package you reported is sorted / is lost | Today |
| A step may be skipped (new) | Dispatch says you can go ahead | the run |
| Vehicle check cleared (new) | Your vehicle is cleared to drive | Today |
| Vehicle given or taken back (new) | You have a vehicle: ABC-123 / Vehicle ABC-123 was returned | Account |
| Duty ended by dispatch (new) | Dispatch took you off duty | Today |
| Packages still to return (new) | You still have 2 packages to return to the hub | Today |

**Acceptance Scenarios**:

1. **Given** each event, **Then** one notification is made in the same change as the event; a repeated or failed action makes
   none.
2. **Given** the driver did the thing themselves (went off duty, returned packages), **Then** they are not told about it.
3. **Given** a lock screen, **Then** the words never hold a customer's name, address, an amount, an order number or a shop's
   name.
4. **Given** a driver is moved off a run, **Then** they are told only that it was taken off them, not also that it changed.
5. **Given** a run opened before it was assigned, **Then** "Run is open" is not sent: the assignment says what they need.

---

### User Story 4 - The driver's notification settings (Priority: P2)

A driver opens Notification settings from the inbox icon or from Account. It holds only what they can see or change. The top says "You'll hear about new work - On". They tap "Send a
test notification" and their phone buzzes.

**Why this priority**: it removes doubt, but the work reaches them without it.

**Independent Test**: with notifications on, the test arrives within a few seconds. With them off, the page says so and one
button fixes it.

**Acceptance Scenarios**:

1. **Given** notifications are on, **Then** the page says the driver will hear about work; **Given** off, **Then** it says
   they will not, set apart, with Turn on.
2. **Given** Send a test notification, **When** tapped, **Then** a test arrives on their phones, the button says it was sent,
   and it can be sent again after one minute.
3. **Given** no phone of theirs is registered, **Then** the page says so and what to do, and nothing is sent.
4. **Given** a test, **Then** it leaves the inbox by itself within fifteen minutes.
5. **Given** the page, **Then** one line says Work, From Effy and important messages always reach them and can't be turned
   off - no list, since there is nothing to choose.
6. **Given** Account, **Then** one Notifications row opens this page, and the long list that was there is gone.

### Edge Cases

- An order notification whose order has been erased: the row shows without an order number.
- Two parts of one order arriving the same second: one row.
- A notification that this build cannot open: the row opens its details, as before.
- Unread tab: a row holds only its unread updates there.
- A pinned important item is never folded into a run's row.
- The customer has consent but both ways are off (possible only from before this feature): shown as Off; choosing any answer
  records the choice it says.
- The consent words changed while the page was open: the choice is refused with the existing "wording has changed" notice.
- A driver suspended or with no account: nothing is sent.
- A run whose window has no time: the words leave the time out, never a blank or "undefined".
- The device is offline: the list last shown stays; choices fail with the notice and go back.

## Requirements *(mandatory)*

### Functional Requirements

**Inboxes (customer app, driver app, customer website)**
- **FR-001**: The header MUST hold a settings icon, always, and a mark-all-read icon only while something is unread. The
  boxed settings row MUST be gone, and the website's account menu MUST not list settings separately.
- **FR-002**: Filters MUST be plain tabs: All, Unread (marked while something is unread), then the kinds the person has,
  then Archived (customer app), always shown - scenario 1.7. The driver's MUST be All, Unread, Work, From Effy (announcements and important).
- **FR-003**: Notifications about one order, or one run, MUST be one row (all pages, all filters), led by the newest.
- **FR-004**: A row MUST show an icon or the message's picture, the title, the time on the same line, up to two lines of
  words, the order number or run where there is one, and an unread mark that is not colour alone.
- **FR-005**: Opening a row MUST read all its updates; archiving MUST archive all; undo MUST restore exactly those archived.
- **FR-006**: Days MUST be Today, Yesterday, Last 7 days and Earlier on Effy's clock; times are the clock time, then the
  weekday, then the date.
- **FR-007**: Offers, news and messages MUST open their details (picture, kind and end, title, words, one main action, and a
  quiet way to stop offers or news). Order, points and run rows open their own screens.
- **FR-008**: The message after stopping MUST say "offers" or "news".
- **FR-009**: Empty, filtered-empty, loading and failed states MUST keep their current words; loading keeps the page's shape.
- **FR-010**: Who a run or order belongs to MUST never be shown to anyone else; a customer row MUST never name a shop, a
  package count or a driver.

**Customer settings (app and website)**
- **FR-011**: One row per kind with its answer in words; the four answers of scenario 2.1; no switches.
- **FR-012**: For Offers and News the answer MUST be the consent, recorded with the version of the words shown; email MUST
  still need Effy's email words.
- **FR-013**: An answer MUST be saved all or nothing.
- **FR-014**: The email address Effy uses MUST be shown.
- **FR-015**: The words on the Offers and News sheet are new consent words: a new version, and a draft until the operator
  approves them. Yeses already given MUST still count.

**Driver notifications**
- **FR-016**: Every event in story 3's table MUST notify as it says, once, in the same change.
- **FR-017**: Words MUST follow scenario 3.3 and fit on a lock screen (title at most 60 characters, words at most 120).
- **FR-018**: "Running late" and "packages still to return" MUST use the platform's existing rules for those facts, never a
  second definition, and be sent once per run.
- **FR-019**: "From Effy" notifications stay quiet by default; all others make a sound, as today.

**Driver settings**
- **FR-020**: The page of story 4, reached from the inbox and Account.
- **FR-021**: The test MUST be limited to one a minute per driver and MUST reach only that driver.
- **FR-022**: A way to the phone's own sound and vibration settings MUST be offered.

### Key Entities

- **What a notification is about**: the order or the run, with the words that name it ("Order EFY-7K2M9P"; a run's own notifications name it). Worked out when the inbox is read, never stored on the notification.
- **Answer**: one of Phone and email, Phone, Email, Off for a kind.

## Success Criteria *(mandatory)*

- **SC-001**: An order delivered end to end takes one row in the customer's inbox, not four or more.
- **SC-002**: A customer changes any kind's answer in three taps or fewer from the inbox.
- **SC-003**: The customer settings page fits one phone screen with no scrolling.
- **SC-004**: All 14 driver events notify with words that say what changed; none of them is silent.
- **SC-005**: A driver can prove their phone receives work in under 15 seconds.
- **SC-006**: No customer or driver loses a notification or a consent already given.
- **SC-007**: Every new screen works in light and dark in both apps, and passes the accessibility checks in use (48 dp
  targets, names on icons, readable contrast).

## Assumptions

- "Areas changed" is left out: not urgent, and dispatch can say it (operator, 2026-11-29).
- The shop console's inbox keeps its look; it shares the day headings and time words only.
- The unread tab carries a mark, not a number: one row can hold several unread updates, so a number would look wrong.
- No push wording for customers changes; the order number is added in the inbox only.
- The iPhone halves of push stay off until the paid Apple account exists (050, 116).
- "Packages" is the driver's word for what they carry, as elsewhere in the driver app.
