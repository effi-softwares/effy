# Feature Specification: Account Deletion, Ready for the Stores

**Feature Branch**: `122-account-deletion-store-ready`
**Created**: 2026-11-29
**Status**: Built 2026-11-29; not applied, migrated, deployed or walked. Words remain the operator's to change
**Input**: User description: "Review the account delete flow in the customer app and website, research what the App Store and
Play Store require, and make it ready. Model A: keep immediate closure, a 30-day window with an explicit restore, then
permanent erasure. It needs good, professional, modern screens."

**Designs**: [design/account-deletion.html](design/account-deletion.html) (19 boards: app, website, emails). Board numbers
below refer to it.

## Background

**Today.** A customer can delete their account in the app and on the website (034), and the account is erased 30 days later
(113). The backend does what the stores ask. What people see around it does not:

- Signing in during the 30 days shows "This account can't be used. Please contact support." in the app, and "We can't open
  your account right now" on the website. A restore screen exists in the app but nothing leads to it. The website has none.
  Back-office tells staff that signing in offers a restore, which is not true.
- Nothing confirms a deletion: no screen, no email when the account closes, none when it is erased.
- The public page says sign-in, addresses, points and cards are "Deleted straight away". They go 30 days later. The privacy
  policy does not mention the 30 days. Four texts describe what is kept in four different ways.
- The code email says "Verify your email address". The app has no way to ask for another code.
- Delivery photos are kept for ever and not mentioned. Product analytics about an erased person are not deleted.
- A barred customer may delete their account by rule, but no screen lets them.

**What the stores require** (read 2026-11-29):

| Rule | Apple | Google |
|---|---|---|
| Deletion can be started in the app and is easy to find | Yes | Yes |
| A public web page to request it, without the app, named in the store form | - | Yes |
| Real deletion; deactivating is not enough | Yes | Yes |
| Not unnecessarily difficult; a code by email is allowed | Yes | - |
| Say how long it takes | Yes, when not immediate | Yes |
| Confirm when it is complete | Yes | - |
| Say what is kept and why | Yes | Yes |
| Associated data goes too, including at service providers | Yes | Yes |

Neither sets a maximum wait. Neither says anything about a restore window; Google's own design advice recommends one.

**The idea.** One three-point timeline - *closed today · restore until · erased on* - appears on every screen, page and email
of the journey, so the same facts are said the same way everywhere.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Coming back during the 30 days (Priority: P1)

Janith deleted their account on 29 November and signs in on 6 December. In the app or on the website they see "Welcome back,
Janith. Your account will be erased on 29 December", 23 days left, and **Restore my account** (boards 5, 15). They press it and see
"Your account is back" (board 6). Everything is as they left it. If they press **Sign out and keep deleting**, nothing changes.

**Why this priority**: today this looks like a ban, which is what a store reviewer would see after testing deletion.

**Independent Test**: delete an account, sign in again in the app and on the website; restore on one; the other works at once.

**Acceptance Scenarios**:

1. **Given** a closing account, **When** its owner signs in with any method in the app or on the website, **Then** they see the
   erase date, the days left and Restore, and never the barred or unavailable screen.
2. **Given** that screen, **When** they press Restore, **Then** the account is open, they stay signed in, and the app or website
   works normally without signing in again.
3. **Given** that screen, **When** they close the app or browser and come back, **Then** the same screen shows; signing in alone
   never restores.
4. **Given** a closing account, **When** they sign out and keep deleting, **Then** they can shop as a guest and the date is unchanged.
5. **Given** the erase date has passed but erasure has not run, **When** they sign in, **Then** they are told the account was
   deleted and can't be brought back (board 8), with no Restore.
6. **Given** restoring fails (no connection), **Then** the screen says so and Restore can be pressed again.
7. **Given** the app was open and signed in when the account was closed on the website, **When** the app next needs the account,
   **Then** it shows the same screen.

---

### User Story 2 - Deleting is clear and has an ending (Priority: P1)

Janith opens Account → Privacy & data → Delete account. The first screen shows the timeline with real dates, the points they
lose, what is erased, and a link to what is kept (boards 1, 2, 12). **Continue** emails a code. The next screen takes the six digits and
offers **Resend code** (boards 3, 13). After **Delete my account** they see "Your account is closed" with the timeline (boards 4, 14), and
an email says the same.

**Why this priority**: both stores judge this path, and today it ends without a word.

**Independent Test**: delete an account in each place and compare every screen with its board.

**Acceptance Scenarios**:

1. **Given** the first screen, **Then** the dates shown are the ones the account will really have, in words ("29 December").
2. **Given** the code screen, **When** 30 seconds have passed since the last code, **Then** Resend code can be pressed, and the new
   code works.
3. **Given** a wrong or expired code, **Then** the screen says so, keeps the person there, and another code can be asked for.
4. **Given** a payment for an unpaid order is going through, **When** Delete is pressed, **Then** the screen names the order, nothing is
   closed, and the person can try again on the same screen a few minutes later without starting over (asking for a new code if needed).
5. **Given** the account has just closed, **Then** a full screen says so with the timeline, and **Back to shopping** opens Home as a guest.
6. **Given** deletion on the website, **Then** the cart and saved items of that account are no longer in that browser.
7. **Given** the closure itself succeeded but ending the other sessions did not, **Then** the person is told the account is closed,
   never that it failed.
8. **Given** any screen before the last, **When** Keep my account is pressed, **Then** nothing has changed.

---

### User Story 3 - Told by email at each step (Priority: P1)

Three emails follow the account: closed (with a link to restore), restored, and erased. The code email says it is for deleting the
account (boards 16-19).

**Why this priority**: Apple asks for confirmation when deletion is complete, and an email protects someone whose account was
deleted by somebody else.

**Independent Test**: close, restore, close again and let the date pass; four emails arrive, then none.

**Acceptance Scenarios**:

1. **Given** Continue was pressed, **Then** the code email's subject and text say it deletes the account.
2. **Given** the account closes, **Then** an email says when it will be erased and how to restore it.
3. **Given** it is restored, **Then** an email says so and what to do if it wasn't them.
4. **Given** it is erased, **Then** one last email says so and what was kept. It is sent only after erasure succeeded.
5. **Given** the erasure email cannot be sent, **Then** the account stays erased, and no address is kept to try later.
6. **Given** the last email was delivered or bounced, **Then** Effy holds no record of that address afterwards.

---

### User Story 4 - The public page and the policies tell the truth (Priority: P1)

Someone without the app opens the public page from Google Play. It says what happens and when, how to delete, what is erased, what
is kept, why and for how long, and offers **Sign in to delete** or an email address if they can't sign in (board 11).

**Why this priority**: Google requires the page, and today it is untrue.

**Independent Test**: read the page, the app's and website's delete screens, the help answer and the privacy policy side by side.

**Acceptance Scenarios**:

1. **Given** any of those texts, **Then** they agree on what is erased, what is kept, why, for how long, and the 30 days.
2. **Given** the page, **Then** it opens signed out, names Effy, and starts deletion in one press.
3. **Given** Sign in to delete, **When** the person signs in, **Then** they land on the delete screen, not Home.
4. **Given** a phone with the app installed, **When** the page's address is opened, **Then** it stays in the browser.

---

### User Story 5 - Blocked orders and barred accounts (Priority: P2)

With a paid order on its way, the delete screen names the order and the latest date deletion becomes possible, and links to it (board 7).
A barred customer sees **Delete my account** next to Contact us (board 9).

**Why this priority**: a dead end here reads as "unnecessarily difficult".

**Independent Test**: try to delete with an order on its way; sign in as a barred customer and delete.

**Acceptance Scenarios**:

1. **Given** a blocking order, **Then** its number and the latest date are shown and View order opens it.
2. **Given** several blocking orders, **Then** each is listed, with one date: the latest.
3. **Given** an order became blocking after the first screen, **When** the code is asked for or entered, **Then** the blocked screen shows.
4. **Given** a barred customer, in the app or on the website, **When** they choose Delete my account, **Then** they reach the same
   review, code and done screens, and nothing else of the account.
5. **Given** a barred customer whose account is closing, **When** they sign in, **Then** they see the erase date without Restore.

---

### User Story 6 - Nothing is left behind (Priority: P2)

At erasure, Effy also deletes the person's product-analytics record, and removes delivery photos and signatures once they are six
months old. If a backup is ever restored, people already erased are erased again before anyone can use the system.

**Why this priority**: "erased for good" must be true of every copy Effy controls.

**Independent Test**: erase an account that has analytics and an old delivery photo; check both are gone. Restore an older copy of
a test database and check the erased account is erased again.

**Acceptance Scenarios**:

1. **Given** an erased account, **Then** a request to delete its analytics person and events was accepted by the analytics provider;
   a failure is retried on later runs and shows on the Clean-ups page.
2. **Given** an erased account's delivery photo taken over 180 days ago, **Then** it and every stored version of it are gone.
3. **Given** one taken less than 180 days ago, **Then** it goes on the first run after 180 days.
4. **Given** a backup from before an erasure is restored, **Then** following the written steps erases that account again.

---

### User Story 7 - Ready to submit (Priority: P2)

The operator has everything needed for the store forms: reviewer notes with a demo account that has a password, the exact address for
Google, and answers that match the privacy policy.

**Acceptance Scenarios**:

1. **Given** the reviewer notes, **Then** a reviewer can sign in with an email and password, and can test deletion with an account of
   their own.
2. **Given** the two store data forms, **Then** their answers on deletion and retention match the policy word for word.

### Edge Cases

- **Deleted again after restoring.** A new 30 days starts; only the new date counts.
- **Restored on one device while another shows the countdown.** The other opens normally when next used.
- **Restore link in the email opened by someone not signed in.** They sign in first. The link alone restores nothing.
- **Registering with the email during the 30 days.** They are told an account exists and sign in, which shows Restore.
- **Registering between the erase date and erasure.** Told to try again tomorrow (board 8).
- **Deleting on the last day before a daylight-saving change.** The date shown is the date on Effy's clock.
- **Analytics never consented to.** There is nothing to delete; erasure carries on.
- **Very large text or a small phone.** The actions stay reachable and nothing is cut off.
- **An order still on its way at erasure.** As 113: its address goes once it finishes; the last email does not wait for it.

## Requirements *(mandatory)*

### Functional Requirements

**Coming back**

- **FR-001**: A signed-in owner of a closing account MUST be told it is closing and its erase date. Barred accounts and outages MUST
  keep their own screens.
- **FR-002**: The app and website MUST offer Restore until the erase date, as an explicit act, and MUST open the account at once when it
  succeeds. Restore never loses data.
- **FR-003**: After the erase date the owner MUST be told it can't be restored and when the email can be used again.
- **FR-004**: A closing account MUST reach nothing but the restore screen, sign out, and guest shopping.

**Deleting**

- **FR-005**: The flow MUST be review, code, done. *(2026-11-29, operator: in the app the code is a sheet over the review screen
  ([design/code-sheet.html](design/code-sheet.html)); closing it changes nothing, and it can't be closed while deleting.)* The word is *delete*; nothing offers to deactivate or pause.
- **FR-006**: Review MUST show the timeline with real dates, points and their value, what is erased, and what is kept and why.
- **FR-007**: The code step MUST offer another code after 30 seconds, say when a code is wrong or expired, and keep the person there.
- **FR-008**: A payment going through MUST refuse deletion by order number without making the person start over, and SHOULD be
  checked before the code is used.
- **FR-009**: A closed account MUST always be reported as closed, whatever else fails after it.
- **FR-010**: Done MUST be a full screen with the timeline. The website MUST then hold no cart, saved items or analytics identity of
  that account in the browser; the app already forgets them.
- **FR-011**: A blocked deletion MUST name each order and the latest date it ends (7 days after ordering).
- **FR-012**: A barred customer MUST be able to delete from the app and the website, and reach nothing else.

**Emails**

- **FR-013**: The deletion code MUST have its own email, different from confirming an email address.
- **FR-014**: Effy MUST email at closing, restoring and erasure. These are service messages and ignore marketing choices.
- **FR-015**: The erasure email MUST be sent only after erasure succeeded, at most once, and MUST leave no record of the address,
  including delivery reports that arrive later. *(Replaces 113's assumption that no email is sent.)*

**Truth**

- **FR-016**: What is erased, what is kept, why, for how long, and the 30 days MUST be written once and used by the app, the
  website, the public page, the help answer and the last email. The privacy policy MUST say the same, checked automatically.
- **FR-017**: The public page MUST work signed out, name Effy, start deletion in one press, list the steps, what is erased and kept
  with periods, and give the support email for people who can't sign in.
- **FR-018**: Back-office's words about a closing customer MUST be true: "They can sign in before then and choose to restore it."

**Erasure**

- **FR-019**: Erasure MUST delete the person's analytics record and events at the provider. It MUST NOT hold up the rest of
  erasure, and MUST be retried until accepted.
- **FR-020**: For an erased customer, delivery photos and signatures MUST be removed 180 days after the delivery, every stored copy
  included. The same MUST be true of courier label files: 113 removed the current copy and left older ones. *(Amends 113 FR-013.)* A customer who has not deleted their account is unaffected.
- **FR-021**: Effy MUST keep, apart from the database, a list of erased accounts by internal reference only, and written steps to
  erase them again after restoring a backup, before the system is opened.

**Stores**

- **FR-022**: Reviewer notes MUST describe a demo account with a password, where deletion is, the 30 days and Restore, and ask
  reviewers to delete an account of their own.
- **FR-023**: The store data answers and the submission checklist MUST match FR-016. The driver app's answers MUST state that accounts
  can't be created in it.

**Look**

- **FR-024**: Screens MUST follow the boards, in light and dark in the app, using Effy's existing parts. No red in the app; the website's
  final button uses the website's destructive style. Loading shows the page's own shape.
- **FR-025**: Every step MUST work with a screen reader, large text and the keyboard; the timeline reads in order as a list, and the
  days left are read as one sentence.

### Words

The boards hold the words. The ones that repeat:

| Where | Words |
|---|---|
| Timeline | Your account closes · You're signed out everywhere. Notifications stop. / You can change your mind · Sign in to restore everything. / Erased for good · This can't be undone. |
| Kept: orders | Orders, receipts and refunds - Tax rules require it. Your name and street address are removed, except on tax invoices you asked for. |
| Kept: photos | Delivery photos - Up to 6 months, in case a payment is disputed. |
| Kept: misuse | Misuse records - Only if an account was barred: a scrambled copy of its email and phone. |
| Countdown | Your account will be erased on {date} · {n} days left to restore it |
| One day left | 1 day left to restore it |
| Last day | Today is the last day to restore it |

### Key Entities

- **Closure** (034, 113): when it was asked for, its erase date, whether it was restored or erased. Unchanged.
- **Retention statement**: the one list of what is erased and kept, why and for how long.
- **Erased-account list**: internal references of erased accounts and when, kept apart from the database.
- **Analytics deletion**: whether the provider has accepted the deletion for an erased account.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Someone who deletes and signs in again reaches Restore in one screen, in the app and on the website, every time.
- **SC-002**: A person can delete their account in under 2 minutes, with at most three screens, not counting waiting for the code.
- **SC-003**: Every deletion ends with a screen that says so, and an email within 5 minutes.
- **SC-004**: Every erased account's owner gets one completion email on the day of erasure, and Effy then holds no copy of the address.
- **SC-005**: Every sentence about deletion in the app, the website, the public page, the help answer and the policy is true of the
  system and agrees with the others, checked line by line.
- **SC-006**: Every row of the store table above is met, checked against both stores' current pages on the day of submission.
- **SC-007**: No delivery photo of an erased customer is older than 181 days.
- **SC-008**: A restored backup contains no erased person after the written steps are followed, shown once on a test copy.

## Assumptions

- **30 days and 7 days stay** (034). Only the order window's date is now shown.
- **Closing stays immediate; points, saved items and cards go at erasure**, so a restore loses nothing.
- **Six months for delivery photos** covers the usual card-dispute period. ⚠ For legal confirmation, with the rest of the retention
  wording. How long order records are kept is still undecided (113) and shown as "tax rules require it".
- **No exit survey.** It would add a step to a path the stores judge on ease.
- **Staff still can't restore or erase early** (113).
- **Google sign-in stays off.** Turning it on in the iPhone app needs an equivalent private sign-in, and its removal at erasure.
- **The driver app, shop console and back-office** are out: their accounts are made and removed by Effy.
- **The email provider's own do-not-send list** may keep an address whose last email bounced. It is the provider's record, used
  only to refuse sending.
- **Crash reports** hold only an opaque id and expire at the provider; they are not deleted one by one.

## Dependencies

- The privacy policy's company details and legal review (operator).
- The public page live at `https://effyshopping.com/delete-account` before the Play form is filled in (operator).
- A key that lets Effy delete people at the analytics provider (operator).

## Out of Scope

- Downloading one's data.
- Deleting old order records after a legal period.
- Scheduling a deletion for after an order is delivered.
- Filling in the store forms themselves.
