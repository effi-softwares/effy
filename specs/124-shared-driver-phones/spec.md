# Feature Specification: Shared Driver Phones (profile and PIN sign-in on Effy phones)

**Feature Branch**: `124-shared-driver-phones`

**Created**: 2026-11-30

**Design**: [Shared Driver Phones — screens](https://claude.ai/artifact/LbzH1MrFLeu8tXXEFSGbBh) (canvas, 23 screens)

**Status**: Planned 2026-11-30 (constitution v4.1.0 proposed)

**Input**: User description: "Shared driver phones: profile + PIN sign-in on Effy-registered phones. Effy's drivers are
employees and the phones they use are often shared: whoever is on shift picks up a phone. Signing in with an email one-time
code at every pickup is too slow. Back-office registers a phone as an Effy phone; on a registered phone a driver chooses their
profile and enters their own PIN. Lock vs end shift, hand-over safety, personal phones keep the email code."

## Background

Every driver today signs in with an email one-time code, and stays signed in on that phone. That suits a driver who carries
their own phone. It does not suit how Effy works: phones belong to Effy and sit at the hub, and whoever is working picks one
up. Each pickup means opening email on a phone that is not theirs, waiting for a code and typing it - and the phone stays
signed in as whoever used it last, so the next driver's work is easily done under someone else's name.

Shared tills in shops (each person has their own short code and a "switch user" button) and phones shared by frontline
workers (one sign-out clears the last person, the next person signs in quickly) solve the same problem. This feature brings
that to the driver app, without weakening sign-in:

- **A PIN only works on a phone Effy has registered.** Someone who learns a driver's PIN cannot use it on any other phone.
- **The email code stays** - to set up or reset a PIN, for "I'm not listed", and on a driver's own phone.

There are no rosters on the platform (056: a driver goes on duty from the app), so the phone cannot know who is "on shift".
The list of drivers a phone offers is made from who has work today and who used that phone recently.

⚠ **Platform rule affected**: today drivers, shop staff and back-office staff sign in only with an email one-time code, and
the rules say there are no passwords on those audiences. A driver PIN is a remembered secret. The rules must be amended - for
drivers on registered phones only - before this feature is planned (see Dependencies).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A driver signs in on a shared phone with their PIN (Priority: P1)

Priya arrives at the hub and takes a phone from the shelf. The app opens on **"Who's driving?"**, showing a few faces:
"Priya S.", "Tom R.", "Ana K.". She taps her name, enters her six-digit PIN and is on her Today screen in a few seconds. Her
work, her inbox and her notifications are hers.

**Why this priority**: this is the whole point - getting a driver working on a shared phone in seconds, under their own name.

**Independent Test**: on a registered phone, with a driver who already has a PIN, sign in from "Who's driving?" in under 10
seconds and see only that driver's work.

**Acceptance Scenarios**:

1. **Given** a registered phone with no one signed in, **When** the app opens, **Then** it shows "Who's driving?" with the
   drivers who have work today or used this phone in the last 30 days, each as first name and last initial with an avatar,
   and an "I'm not listed" choice.
2. **Given** that list, **When** a driver taps their name and enters the right PIN, **Then** they are signed in and see their
   own Today screen.
3. **Given** a wrong PIN, **When** it is entered, **Then** the pad shakes, says "That PIN isn't right" and how many tries are
   left; nothing else is shown about the driver.
4. **Given** five wrong PINs in a row for one driver, **Then** that driver's PIN sign-in is locked on every phone, the pad says
   "PIN locked. Sign in with an email code, or ask the office to unlock it.", and the email-code route still works.
5. **Given** many wrong PINs on one phone across different drivers in a short time, **Then** PIN sign-in on that phone pauses
   for 15 minutes and says so; the email-code route still works.
6. **Given** a driver who has been suspended or offboarded in back-office, **Then** they never appear in the list and cannot sign in by PIN
   or email code.
7. **Given** a driver not in the list, **When** they tap "I'm not listed", **Then** they sign in with today's email code.
8. **Given** a phone that is not registered, **When** the app opens, **Then** it shows today's email-code sign-in and no list.

---

### User Story 2 - Back-office registers, sees and removes Effy phones (Priority: P1)

A manager opens **Fleet › Phones** in back-office, chooses **Add a phone** and names it "Van 3 phone". Back-office shows a code
(a QR code and the same code in letters). On the new phone, the driver app's sign-in screen has **"Set up as an Effy phone"**;
it reads the code with the camera (or the code is typed in), and the phone shows its name. From then on the list shows the phone, who registered it and when, who is signed
in on it now and when it last reached Effy. When a phone is lost, the manager removes it and every session on it ends at once.

**Why this priority**: without registration there is no PIN sign-in - Story 1 depends on it.

**Independent Test**: register a phone from back-office, see it listed with its name and "No one signed in", sign a driver
in on it and see their name appear, then remove it and see the driver signed out and the phone back on email-code sign-in.

**Acceptance Scenarios**:

1. **Given** a manager or administrator, **When** they choose "Add a phone" and give it a name (required, unique among
   registered phones), **Then** a one-time registration code is shown, as a QR code and in letters, that works once and
   expires after 10 minutes, with "Waiting for the phone…" until it is used.
2. **Given** an unregistered phone with no one signed in, **When** "Set up as an Effy phone" reads a valid code, **Then** the
   phone becomes registered under that name, back-office shows it in the list at once, and the phone shows "This is now an
   Effy phone" and then "Who's driving?".
3. **Given** an expired, used or mistyped code, **Then** the phone says the code didn't work and to ask for a new one; nothing
   is registered.
4. **Given** the phones list, **Then** each row shows the name, who registered it and when, the driver signed in now (or "No
   one"), whether that driver's app is locked, and when the phone last reached Effy; the list can be searched by name and
   sorted by last reached.
5. **Given** a phone, **When** staff rename it, **Then** the new name shows in back-office at once.
6. **Given** a phone, **When** staff remove it, **Then** the confirmation shows when the phone last reached Effy and warns that
   anything it has not sent yet will not be accepted; once confirmed, every session on it ends within a minute, and the next
   time it opens it says "This phone is no longer set up as an Effy phone" and shows email-code sign-in.
7. **Given** a removed phone, **Then** no PIN works on it and work it saved offline is refused, even if it was saved before
   the removal.
8. **Given** a customer-support staff member, **Then** they can see the phones list but not add, rename or remove a phone.
9. **Given** any registration, rename, removal, PIN clear or PIN unlock, **Then** it is in the activity log with who did it
   and when.

---

### User Story 3 - A driver sets up, changes and resets their PIN (Priority: P1)

The first time Tom uses an Effy phone, he taps "I'm not listed" and signs in with an email code. The app then asks him to
choose a six-digit PIN and enter it twice. Next time he is in the list and uses the PIN. Later he changes it in Account. When
he forgets it, he signs in with an email code again and chooses a new one.

**Why this priority**: no driver can use Story 1 until they have a PIN.

**Independent Test**: a driver with no PIN signs in by email code on a registered phone, is required to set a PIN, signs out,
and signs in again with the PIN.

**Acceptance Scenarios**:

1. **Given** a driver with no PIN who signs in by email code on a registered phone, **Then** they must choose a PIN (entered
   twice) before reaching their work.
2. **Given** a PIN choice that is all one digit, a straight run up or down (123456, 654321), or the last six digits of the
   driver's contact phone, **Then** it is refused with "Choose a PIN that's harder to guess".
3. **Given** a driver with a PIN who signs in by email code on a registered phone, **Then** they enter their PIN once (so the
   phone can unlock offline later), with "Forgot it? Choose a new one" (the way to reset a forgotten PIN).
4. **Given** a signed-in driver, **When** they change their PIN in Account, **Then** they enter the current PIN first, then
   the new one twice; the new PIN works on every registered phone at once and the old one stops working.
5. **Given** staff clear a driver's PIN in back-office, **Then** the driver's next sign-in on a registered phone is by email
   code and they must choose a new PIN; the driver is told by email that their PIN was cleared.
6. **Given** staff unlock a driver locked by wrong PINs, **Then** the driver can use their existing PIN again.
7. **Given** a driver's PIN is set, changed, cleared, locked or unlocked, **Then** the driver's page in back-office shows that
   (never the PIN itself), and the driver gets an email when it is set or changed.

---

### User Story 4 - Lock while working, end shift when done (Priority: P2)

Between stops Priya puts the phone down. When she picks it up after a while, the app is locked: it shows "Locked - Priya S."
and the PIN pad. One PIN and she is back where she was, even with no signal. At the end of the day she taps **End shift**; she
is signed out and the phone is ready for the next driver.

**Why this priority**: it stops the next person doing work under Priya's name, but sign-in (P1) works without it.

**Independent Test**: sign in, leave the app unused for longer than the lock time, unlock with the same PIN with the phone in
airplane mode, then End shift and see "Who's driving?".

**Acceptance Scenarios**:

1. **Given** a signed-in driver on a registered phone, **When** the app has been in the background or the screen has been off
   for 10 minutes, **Then** it opens locked, showing only the driver's first name and last initial and the PIN pad - no work,
   no inbox, no notification text.
2. **Given** the app is open and on screen, **Then** it never locks by itself (a driver using the run screen is not
   interrupted).
3. **Given** a signed-in driver, **When** they choose "Lock" (in Account and in the app's top bar), **Then** the app locks at
   once.
4. **Given** a locked app, **When** the same driver enters their PIN, **Then** they return to the screen they left, with
   nothing lost - also with no connection.
5. **Given** a locked app, **When** "Switch driver" is chosen, **Then** the hand-over rules (Story 5) apply and the phone shows
   "Who's driving?".
6. **Given** a signed-in driver, **When** they choose "End shift", **Then** a sheet asks to confirm, and on confirm their shift
   ends and they are signed out, after the hand-over rules. With packages still in their keeping they are shown which first,
   and may end it anyway. If the shift cannot be ended they stay signed in. (2026-11-30, operator: a shift is started and then
   ended; there is no off duty in between, on any phone.)
7. **Given** any driver still signed in on a registered phone at 03:00 on Effy's clock, **Then** their session there ends and
   the phone shows "Who's driving?" the next time it is opened (after sending what it saved offline).
8. **Given** a driver mid-way through a run who ends their shift, **Then** the sheet warns how many stops are
   left and that dispatch will be told, and they can still end the shift.

---

### User Story 5 - Nothing passes from one driver to the next (Priority: P2)

Tom picks up the phone Priya used. Her deliveries taken in a dead zone are credited to her, not to Tom. Tom sees nothing of
hers, and her notifications stop arriving on that phone.

**Why this priority**: it keeps the record of who did what correct and keeps one driver's information from another; it
matters as soon as two drivers share one phone.

**Independent Test**: as driver A, take steps offline; reconnect and switch to driver B; confirm A's steps are recorded as A's,
B sees none of A's inbox, history or run, and a notification sent to A does not arrive on the phone.

**Acceptance Scenarios**:

1. **Given** steps a driver took offline, **When** they end their shift or someone chooses "Switch driver", **Then** the app
   sends those steps first, credited to that driver, before anyone else can sign in.
2. **Given** saved steps that cannot be sent (no connection), **Then** the app says "N steps are waiting to be sent. Connect to
   the internet to hand over the phone." and does not switch or sign out; the driver stays signed in.
3. **Given** saved steps the server refuses (for example the work was moved to someone else), **Then** they are shown to the
   driver with the reason before the hand-over completes, as they are today.
4. **Given** a driver signs out on a phone, **Then** push notifications for that driver stop arriving on it, and the next
   driver to sign in receives their own.
5. **Given** a new driver signs in, **Then** none of the previous driver's run, history, inbox, account details or saved
   screens can be seen, including after restarting the app.
6. **Given** the app is locked, **Then** notifications on the phone's lock screen show no order, address or customer details
   (every driver notification is already written for a public lock screen).

---

### Edge Cases

- **A driver signs in on a second registered phone** while signed in on a first: allowed (a dead phone is swapped for another);
  both phones show them signed in in back-office. Removing either phone, or suspending the driver, signs them out of every
  phone at once (one session cannot be ended remotely on its own; plan research R5).
- **The phone is registered while a driver is already signed in by email code**: registration is offered only on the
  sign-in screen, so a signed-in phone must be signed out first.
- **A driver uninstalls and reinstalls the app on a registered phone**: the phone is no longer recognised and must be
  registered again; the old entry shows it has not reached Effy since and can be removed.
- **The phone is factory reset or the app's data cleared**: as above.
- **The list would show more than 12 drivers**: it shows the 12 most recent on this phone plus everyone with work today
  sorted by name, and a search box appears.
- **A driver locked by wrong PINs is in the list**: they show with "PIN locked"; tapping them leads to the email-code route.
- **The app needs an update (121)**: the update screen appears before "Who's driving?"; on a shared phone, saved offline steps
  are still sent before the update screen, as today.
- **The lock time passes while the driver is offline**: unlocking with the PIN works offline; signing in a different driver
  needs a connection.
- **A driver is suspended or offboarded while signed in**: their session ends on every phone as today; on a locked phone the PIN no longer
  unlocks once the phone reaches Effy.
- **Two drivers share a first name and initial**: both are shown with their full name.
- **A first name that is only an initial ("T Van Driver")**: shown with the full name, so a name is never only letters (operator, 2026-12-01).
- **A registration code is shown on a screen someone photographs**: it works once, for 10 minutes, and the registration is
  in the activity log under the staff member who made it.

## Requirements *(mandatory)*

### Functional Requirements

**Registered phones (back-office)**

- **FR-001**: Back-office MUST have a Phones page under Fleet (beside Drivers and Vehicles) listing every registered phone with its name, who registered
  it and when, the driver signed in now (or none), whether the app is locked, and when it last reached Effy.
- **FR-002**: Administrators and managers MUST be able to add a phone by creating a one-time registration code that works
  once and expires after 10 minutes; customer-support staff MUST be able to see the page only.
- **FR-003**: The driver app MUST offer "Set up as an Effy phone" on its sign-in screen, reading the registration code with
  the camera or by typing it.
- **FR-004**: A phone MUST be named before its code is made; the name is required and unique among registered phones, and
  administrators and managers MUST be able to rename it.
- **FR-005**: Administrators and managers MUST be able to remove a phone; removing it MUST end every session on it within a
  minute, stop every PIN working on it, and refuse anything it sends afterwards, including work saved before the removal.
- **FR-006**: The removal confirmation MUST show when the phone last reached Effy and warn that anything not yet sent will be
  refused.
- **FR-007**: Every registration, rename, removal, PIN clear and PIN unlock MUST be in the activity log with who did it and
  when.
- **FR-008**: A phone that is not registered MUST keep today's email-code sign-in and MUST NOT offer PIN sign-in or a list of
  drivers.

**PINs**

- **FR-009**: A PIN MUST be six digits, belong to one driver and work on every registered phone.
- **FR-010**: A PIN MUST be refused when it is one repeated digit, a straight run up or down, or matches the last six digits of
  the driver's contact phone.
- **FR-011**: A driver with no PIN who signs in by email code on a registered phone MUST choose a PIN before reaching their
  work.
- **FR-012**: A driver MUST be able to change their PIN in the app after entering the current one. After an email-code sign-in
  on a registered phone, a driver with a PIN MUST enter it once or choose a new one (no current PIN asked).
- **FR-013**: Administrators and managers MUST be able to clear a driver's PIN and unlock a locked one from the driver's page.
- **FR-014**: The driver MUST be emailed when their PIN is set, changed or cleared.
- **FR-015**: No surface MUST ever show, send or record a PIN in readable form; back-office shows only whether a driver has a
  PIN, when it was last changed, and whether it is locked.

**Signing in on a registered phone**

- **FR-016**: A registered phone with no one signed in MUST open on "Who's driving?", listing only active drivers who have
  work today or signed in on that phone in the last 30 days, as first name, last initial and avatar, plus "I'm not listed".
- **FR-017**: The list MUST never show drivers beyond those in FR-016, and MUST never be shown on a phone that is not
  registered.
- **FR-018**: Choosing a driver and entering their right PIN MUST sign them in.
- **FR-019**: After five wrong PINs in a row for one driver, that driver's PIN sign-in MUST be locked on every phone until an
  administrator or manager unlocks it; their email-code sign-in MUST keep working, and a successful email-code sign-in plus a
  new PIN MUST also end the lock.
- **FR-020**: A phone MUST pause PIN sign-in for 15 minutes after 10 wrong PINs across any drivers within 15 minutes.
- **FR-021**: A wrong PIN MUST say only that it was wrong and how many tries are left.
- **FR-022**: Suspended and offboarded drivers MUST never appear in the list and MUST NOT be able to sign in by any route.
- **FR-023**: Signing in a driver by PIN MUST need a connection to Effy.

**Lock and end shift**

- **FR-024**: On a registered phone, the app MUST lock when it has been in the background or the screen has been off for 10
  minutes, and MUST NOT lock while it is open on screen.
- **FR-025**: A driver MUST be able to lock the app at once from the top bar and from Account.
- **FR-026**: A locked app MUST show only the driver's first name and last initial, the PIN pad and "Switch driver"; unlocking
  with the same driver's PIN MUST return to the screen they left and MUST work without a connection.
- **FR-027**: Wrong PINs while unlocking MUST count towards the same five-try limit; on reaching it the session MUST end
  (after the hand-over rules) and the driver is locked as in FR-019.
- **FR-028**: A driver starts a shift and later ends it; there is no other way off it in the app. "End shift" MUST confirm, warn
  when they still have work on a run, end the shift, and only then sign the driver out, after the hand-over rules. Packages
  still in their keeping MUST be named first, and ending anyway MUST be their choice. A shift that could not be ended MUST keep
  them signed in. On a personal phone the same step ends the shift and leaves the driver signed in; signing out is offered only
  with no shift. Switch driver, five wrong PINs and the overnight sign-out leave the shift as it is (it is the driver's, not the
  phone's).
- **FR-029**: Every session on a registered phone MUST end at 03:00 on Effy's clock, after the hand-over rules. (A phone that
  is off: its record closes within the hour after 03:00; the phone does the rest when it is next opened.)

**Hand-over**

- **FR-030**: Before a driver is signed out or another driver can sign in on a phone, every step the app saved offline for the
  first driver MUST be sent and credited to them.
- **FR-031**: When saved steps cannot be sent, the app MUST say how many are waiting and MUST NOT switch driver or sign out
  (except when the phone has been removed, FR-005).
- **FR-032**: Once a driver is signed out, notifications for them MUST stop reaching that phone, and the driver who signs in
  next MUST receive their own.
- **FR-033**: Nothing of a signed-out driver (run, history, inbox, account details, saved screens) MUST be visible to the next
  driver, including after the app restarts.
- **FR-034**: While the app is locked, notifications on the phone's lock screen MUST NOT show order, address or customer
  details.

**Personal phones**

- **FR-035**: On a phone that is not registered, sign-in, staying signed in and sign-out MUST work as they do today.

### Key Entities

- **Registered phone**: a phone Effy has set up for shared use - its name, who registered it and when, whether it is still
  registered (removed phones are kept for the record, with who removed them and when), when it last reached Effy, and who is
  signed in on it now.
- **Registration code**: a one-time code made by a staff member to register one phone - who made it, when, when it expires,
  whether it was used and by which phone.
- **Driver PIN**: one per driver - whether it is set, when it was last changed, the count of wrong tries in a row, whether it
  is locked and since when. Never the PIN in readable form.
- **Phone session**: a driver signed in on a registered phone - which driver, which phone, how they signed in (PIN or email
  code), when it started and ended, and why it ended (end shift, switch driver, overnight, phone removed, driver suspended
  or offboarded, too many wrong PINs).
- **Phone sign-in history**: which drivers signed in on which phone and when - what the "Who's driving?" list is made from.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A driver with a PIN goes from picking up a registered phone to seeing their own work in under 10 seconds.
- **SC-002**: Unlocking a locked app takes one PIN entry and under 3 seconds, with or without a connection.
- **SC-003**: In a week of shared use, 0 steps are recorded under a driver other than the one who took them.
- **SC-004**: A PIN is accepted on 0 phones that are not registered or have been removed.
- **SC-005**: After a phone is removed in back-office, every session on it has ended within 1 minute.
- **SC-006**: After a hand-over, 0 notifications for the previous driver arrive on the phone.
- **SC-007**: Email-code sign-ins by drivers on registered phones fall by at least 80% within a month of rollout (they remain
  for first use, reset and "I'm not listed").
- **SC-008**: A manager registers a new phone, from "Add a phone" to the phone showing "Who's driving?", in under 1 minute.

## Assumptions

- **No rosters exist**, so "Who's driving?" is made from work assigned today and recent use of the phone (30 days, at most 12
  recent drivers before a search box appears).
- **Who manages phones**: administrators and managers; customer-support staff see the page only. PIN clear and unlock follow
  the same roles.
- **Fixed values, not settings**: six-digit PIN, five tries per driver, ten wrong PINs per phone in 15 minutes, a 15-minute
  pause, a 10-minute lock time, overnight end at 03:00 on Effy's clock, 10-minute registration codes. Any of them can become
  a back-office setting later if operations need it.
- **The lock is about the next person, not theft**: a locked phone keeps the driver's data on the phone until sign-out, so an
  offline unlock is possible; removing a lost phone is what protects it.
- **A driver may be signed in on more than one registered phone** at once, as today on personal phones.
- **Fingerprint and face unlock are not used on shared phones**: a phone's fingerprints belong to whoever set it up, not to
  the driver holding it.
- **Driver accounts are unchanged**: drivers are still provisioned by back-office (056); a PIN is an extra way in on Effy's
  phones, never a replacement for the email code.
- **The offline queue (049, 093)** is the record of steps a driver took offline; the hand-over rules extend it, they do not
  replace it. On a shared phone the update gate (121) stays below it, as today.

## Dependencies

- **Constitution amendment (before /plan)**: Principle IV says the driver, shop and admin audiences sign in strictly with an
  email one-time code and that there are no passwords on internal audiences. It must allow a per-driver PIN, valid only on a
  phone Effy has registered, with server-side attempt limits, alongside the email code (which stays the way to set up and
  reset it). Shop and back-office sign-in are unchanged.
- **Driver management (056)**: drivers' status (active, suspended, offboarded), name, contact phone and the driver's page
  in back-office. Drivers have one name field; "first name and last initial" is its first and last words. There is no
  driver photo; since 125 the avatar is the one the driver chose, or the parcel box until they have.
- **Notifications (109-123)**: push delivery follows the signed-in driver.

## Out of Scope

- Customer and shop sign-in; back-office sign-in.
- Fingerprint or face unlock on shared phones.
- Phone management beyond register, rename and remove: no remote wipe, no kiosk lock-down, no device-management software,
  no app inventory.
- Signing in by scanning a staff badge (possible later; the list and PIN come first).
- Rosters and shift scheduling.
- Moving a driver's unfinished run to the next driver on the phone (dispatch does that, as today).
