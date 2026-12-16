# Feature Specification: A Driver's Data When They Leave

**Feature Branch**: `131-driver-leaving-data`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "What happens to a driver's data when they leave. Offboarding only switches sign-in off: phone,
emergency contact and licence stay for ever, and nothing can erase them. Decided (operator, 2026-12-16): split - keep the
work record (name, hours, deliveries) for 7 years after they leave (Australia's Fair Work record-keeping); erase the
personal extras (phone, emergency contact, licence details, avatar) 90 days after they leave. Also the driver app's Account
row 'Your account and data' so a store reviewer and a driver can see the account was made by Effy and how to ask for it to
be removed."

## Background

**Today.** Drivers are Effy employees. When one leaves, back-office "offboards" them (056): their sign-in is switched off
and they stop getting work. Everything else stays for ever - their mobile number, their emergency contact's name and number,
their licence number, class and expiry, staff notes, their chosen avatar, their PIN, their phone registrations and their
notifications. Nothing can erase any of it, not even on request.

The Driver Privacy Notice promises to keep "your driver record ... for [DRIVER_RECORD_RETENTION] after you leave" - a gap
that stops the documents being published to production until it is filled.

**The decision** (operator, 2026-12-16):

| What | Kept until |
|---|---|
| **Personal extras**: mobile number, emergency contact, licence number, class and expiry, staff notes, avatar, PIN, sign-in account, notifications and their settings, phone sign-ins, usage analytics | **90 days after leaving** |
| **Work record**: name, work email, start and leaving dates, hours on duty, runs, deliveries, scans and hand-overs, vehicle checks, the change history | **7 years after leaving** - employee records Australian law requires an employer to keep |

After 7 years the work record stops naming the person: the work itself stays attached to the orders it belongs to (kept for
tax), shown as "Former driver".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Personal extras are erased 90 days after leaving (Priority: P1)

Sam leaves Effy on 5 January and is offboarded that day. Back-office shows on Sam's profile "Personal details will be erased
on 5 April". On 5 April, without anyone doing anything, Sam's mobile number, emergency contact, licence details, notes,
avatar, PIN, sign-in account, notifications and app analytics are gone. Sam's name, work email, dates, hours and every
delivery Sam made are still there, and the profile says "Personal details erased on 5 April. Work record kept until
5 January 2034."

**Why this priority**: this is the promise the privacy notice makes and the store forms describe; today nothing keeps it.

**Independent Test**: offboard a driver with every personal detail filled, move the clock past 90 days; the details are
gone everywhere, the work record is intact, and the profile says so.

**Acceptance Scenarios**:

1. **Given** an offboarded driver, **When** 90 days have passed since they left (on Effy's clock), **Then** every personal
   extra listed above is erased, in the database, the sign-in service and the analytics service.
2. **Given** an erased driver, **When** staff open their profile, the drivers list, an order they delivered or a report,
   **Then** their name, hours and work appear as before, and erased fields say "Erased" rather than blank.
3. **Given** an erased driver, **When** the hours report or an order's hand-over history is produced, **Then** it is
   unchanged from before the erasure.
4. **Given** the erasure fails part way (a service is down), **When** it runs again, **Then** it finishes the rest and
   never reports done until everything is gone.
5. **Given** an offboarded driver, **When** staff look at their profile, **Then** it shows the date personal details will
   be erased, and the date the work record will be anonymised.

---

### User Story 2 - The work record stops naming them after 7 years (Priority: P2)

Seven years after Sam left, Sam's name and work email are replaced by "Former driver" and a number. The runs, deliveries,
scans and hours stay attached to their orders and reports, so totals never change, but nothing names Sam any more.

**Why this priority**: the end of the promise; years away for every driver, but it must exist before the notice can say it.

**Independent Test**: set a driver's leaving date more than 7 years back; after the next run their name and email are
gone, their work still counts.

**Acceptance Scenarios**:

1. **Given** a driver who left 7 years ago, **When** the daily clean-up runs, **Then** name and work email are replaced by
   "Former driver <number>", and the leaving and starting dates are kept only as years.
2. **Given** an anonymised driver, **When** a report covering their old work is produced, **Then** the totals are the same
   and the driver is shown as "Former driver <number>".
3. **Given** an anonymised driver, **When** staff search for the old name or email, **Then** nothing is found.

---

### User Story 3 - Staff can erase early, or hold the data (Priority: P2)

A driver who left asks Effy to delete their phone number now. An administrator opens the profile and chooses **Erase personal
details now**; after confirming, the extras are erased that minute. Another driver who left was in a road accident under
investigation: the administrator chooses **Keep for now**, writes the reason, and the 90-day erasure waits until they release
the hold.

**Why this priority**: a person may ask for erasure sooner, and an employer sometimes must keep records for a claim.

**Independent Test**: erase one offboarded driver early; hold another past day 90, then release the hold; each is recorded
in the driver's activity log.

**Acceptance Scenarios**:

1. **Given** an offboarded driver, **When** an administrator chooses Erase personal details now and confirms, **Then** the
   extras are erased at once and the activity log records who and when.
2. **Given** an active or suspended driver, **When** staff look for Erase personal details now, **Then** it is not offered:
   a working driver must be offboarded first.
3. **Given** an offboarded driver, **When** an administrator places a hold with a reason, **Then** the 90-day erasure does
   not happen while the hold stands, and the profile shows the hold, its reason and who placed it.
4. **Given** a held driver past day 90, **When** the hold is released, **Then** the extras are erased at the next daily run.
5. **Given** a hold, **When** it has stood for 12 months, **Then** the operational mailbox is reminded that it is still
   held, once a year, until it is released.
6. **Given** a manager or a customer service agent, **When** they look at a driver, **Then** they cannot erase early or
   place or release a hold; only administrators can.

---

### User Story 4 - The driver can see what Effy holds and how to ask (Priority: P3)

In the driver app, Account › Privacy and terms has a row **Your account and data**. It says the account was made by Effy for
their work, cannot be made or deleted in the app, what Effy keeps after they leave and for how long, and how to ask for their
details to be removed sooner (by writing to Effy), and links to the Driver Privacy Notice.

**Why this priority**: answers the store reviewer's "where is account deletion?" before it is asked, and tells drivers the
truth about their data.

**Independent Test**: open the row in the app on both platforms, offline too; the periods match the privacy notice.

**Acceptance Scenarios**:

1. **Given** a signed-in driver, **When** they open Account › Privacy and terms › Your account and data, **Then** they see
   who made the account, that it cannot be deleted in the app, the 90-day and 7-year periods and what each covers, and how
   to ask for early removal, with a link to the Driver Privacy Notice.
2. **Given** the periods change, **When** the privacy notice is changed, **Then** the in-app words change with it from one
   statement, never two wordings that can disagree.

---

### User Story 5 - The privacy notice states the periods (Priority: P1)

The Driver Privacy Notice's gap is filled: "Your personal details (mobile number, emergency contact, licence, notes, avatar,
PIN, notifications) for 90 days after you leave. Your work record (name, work email, dates, hours and the work you did) for
7 years after you leave, as employment law requires; after that, your work stays with the orders it belongs to without your
name."

**Why this priority**: without it, the documents cannot be published to production and the driver app cannot be submitted.

**Independent Test**: the release check of the documents no longer reports the driver retention gap, and the notice's
wording matches the in-app row and what the clean-up does.

**Acceptance Scenarios**:

1. **Given** the documents' release check, **When** it runs, **Then** the driver retention gap is no longer reported.
2. **Given** the notice, the in-app row and the erasure, **When** compared, **Then** they name the same periods and the same
   things.

### Edge Cases

- A driver offboarded while holding parcels: the parcels are reassigned as today (056); erasure waits the full 90 days anyway.
- A driver re-hired after leaving: a new record is made (as today); the old one keeps its own dates and is erased on its own
  schedule.
- A driver who left before this feature exists (dev data): their 90 days and 7 years count from their recorded leaving
  date; anyone already past 90 days is erased at the first run.
- A review driver (129): never offboarded in the normal way; review accounts are outside this feature.
- A suspended driver: suspension is not leaving; nothing is erased until they are offboarded.
- Erasure of the sign-in account while the person is signed in on a phone: they are already signed out at offboarding;
  the account simply ceases to exist.
- Delivery photos and signatures the driver took: they belong to the orders and customers, not the driver; they follow the
  order's rules (122), not this one.
- An accident or legal claim discovered after day 90: the personal extras are already gone; the hold exists to be placed
  before then.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The platform MUST record the date a driver left when they are offboarded, on Effy's clock.
- **FR-002**: 90 days after that date, unless held, the platform MUST erase the driver's personal extras: mobile number,
  emergency contact name and number, licence number, class and expiry, staff notes, avatar, PIN, sign-in account,
  notifications and notification settings, push registrations, phone sign-ins and usage analytics about them.
- **FR-003**: The work record - name, work email, start and leaving dates, duty hours, runs, deliveries, scans, hand-overs,
  vehicle checks, failures and the change history - MUST be kept for 7 years after leaving.
- **FR-004**: 7 years after leaving, the platform MUST replace the name and work email with "Former driver <number>" and keep
  the dates only as years; the work stays linked to its orders and reports.
- **FR-005**: Erasure and anonymisation MUST run by themselves every day, be safe to run again, and resume after a failure
  until complete.
- **FR-006**: An administrator MUST be able to erase an offboarded driver's personal extras early, after confirming.
- **FR-007**: An administrator MUST be able to place a hold with a reason on an offboarded driver's erasure, and release it;
  a hold stops both the 90-day erasure and the 7-year anonymisation, and is reminded to the operational mailbox once a year.
- **FR-008**: Every erasure, anonymisation, hold and release MUST appear in the driver's activity log (who, when, what),
  and the log entries MUST not repeat any erased value.
- **FR-009**: The driver's profile MUST show, for an offboarded driver, the date personal details will be (or were) erased
  and the date the work record will be anonymised, and any hold.
- **FR-010**: Erased fields MUST read "Erased" wherever staff see them, never blank or "not set".
- **FR-011**: Reports, exports and order histories MUST give the same totals before and after an erasure or anonymisation.
- **FR-012**: The driver app MUST have "Your account and data" in Account › Privacy and terms, drawn natively and offline,
  saying the account was made by Effy, cannot be deleted in the app, what is kept for how long, and how to ask for early
  removal (by writing to the approved Effy mailbox).
- **FR-013**: The periods and what they cover MUST be stated once and used by the privacy notice, the in-app row and the
  clean-up, so the three cannot disagree; the notice's driver retention gap MUST be filled with them.
- **FR-014**: Erasure MUST NOT touch delivery photos and signatures (they follow the order's rules) or any customer's data.
- **FR-015**: Only administrators MAY erase early or place and release holds; managers and customer service agents MAY see
  the dates and holds.

### Key Entities

- **Driver**: gains a leaving date, the date personal extras were erased, the date the record was anonymised, and a hold.
- **Erasure hold**: an administrator's decision to keep a departed driver's data - reason, who, when placed, when released.
- **Retention statement**: the single statement of the two periods and what each covers, read by the notice, the app and
  the clean-up.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of departed drivers without a hold have no personal extras anywhere on the platform or its analytics by
  day 91 after leaving.
- **SC-002**: No departed driver's name or work email remains anywhere on the platform after 7 years and a day, unless held.
- **SC-003**: Hours reports and order histories give identical totals before and after any erasure or anonymisation.
- **SC-004**: An early erasure request is carried out by an administrator in under two minutes.
- **SC-005**: The documents' release check passes for the driver retention gap, and a reviewer finds "Your account and data"
  in the driver app within three taps of Account.

## Assumptions

- Periods decided by the operator on 2026-12-16: personal extras 90 days, work record 7 years (Fair Work record-keeping for
  employee records). A lawyer may still adjust the wording.
- Drivers' licence details count as personal extras (operator decision); a licence needed for an accident claim is kept by
  placing a hold before day 90.
- Work email is part of the work record (it identifies the employee in the record Australian law requires).
- Requests for early removal arrive by email to the approved customer-facing mailbox; there is no in-app request.
- Delivery photos, signatures and customers' data are governed by their own rules (113, 122), not this feature.
- Review drivers (129) are created and removed by their own tools and are outside this feature.
