# Feature Specification: Sign In with Google and Apple

**Feature Branch**: `132-google-apple-sign-in`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Sign in with Google for customers, on the website, the Android app and the iPhone app. Decided
(operator, 2026-12-16): all three surfaces now, and Sign in with Apple too (Apple requires it in an iPhone app that offers
Google); Apple cannot be tested or switched on until the paid Apple account exists."

## Background

**Today.** Customers sign in with email and a password, or an emailed six-digit code. The constitution names a third route -
Google - and most of it was built in 011 and then parked: the sign-in service can accept Google, a step links a Google sign-in
to the existing account with the same verified email, and the website has the callback page. It is all switched off. The
website's "Continue with Google" button says it is unavailable; the app shows "Continue with Google" and "Continue with
Apple", and both say "coming soon".

**The rule that brings Apple in.** Apple's App Review Guideline 4.8: an iPhone app that lets people sign in with Google (or
any other third-party account) must also offer Sign in with Apple. Apple also requires that deleting an account in the app
also revokes Sign in with Apple's permission for it.

**The idea.** Two more ways in - Google and Apple - on every customer surface, always landing on the same one account per
person. A person who signs in with Google using the email they already shop with arrives in their own account, never a new
empty one.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new customer joins with Google (Priority: P1)

Priya opens Effy for the first time on her Android phone and taps **Continue with Google**. Google's own account chooser opens,
she picks her account, and she is back in Effy, signed in. Effy already knows her name and email from Google, so joining asks
only what it still needs (as the email route does) and takes her to where she started - her cart, if she was checking out.

**Why this priority**: the fastest way to join; it removes typing an email and waiting for a code at the most valuable moment.

**Independent Test**: on each surface, a Google account never used with Effy joins and lands signed in with name and email
filled.

**Acceptance Scenarios**:

1. **Given** a person with no Effy account, **When** they choose Continue with Google on the website, the Android app or the
   iPhone app and approve, **Then** an Effy account is created with their Google name and verified email, and they are signed
   in.
2. **Given** a new account from Google, **When** it is created, **Then** they go through the same joining steps as an email
   join, skipping only what Google already gave, and see the same terms notice.
3. **Given** a new Google account, **When** they join, **Then** they are never signed up for offers or news; that still needs
   their own yes.
4. **Given** they started from checkout, **When** sign-in finishes, **Then** they return to checkout with their cart.
5. **Given** they cancel Google's chooser, **When** they return, **Then** they are where they were, not signed in, with no
   error message.

---

### User Story 2 - An existing customer uses Google and arrives in their own account (Priority: P1)

Tom has shopped with Effy for months using his email and a password. On a new phone he taps Continue with Google, using the
same email. He arrives in his own account: his orders, addresses, saved items and points are all there. From then on he can
use either way in.

**Why this priority**: a second, empty account for an existing customer loses their history and points and cannot be merged
afterwards. This is the one rule that must never fail.

**Independent Test**: an existing email-and-password account signs in with Google on the same email; it is the same account
(same orders, points), and the password still works.

**Acceptance Scenarios**:

1. **Given** an existing account, **When** its owner signs in with Google using the same email that Google says is
   verified, **Then** they land in that account, and it now accepts Google as well as its existing routes.
2. **Given** Google does not say the email is verified, **When** someone signs in with it, **Then** they are refused with a
   sentence asking them to sign in with their email instead; no account is linked or created.
3. **Given** an account that has used Google, **When** its owner later uses their password or an emailed code, **Then** it is
   still the same account.
4. **Given** an account that is closing (deleted, within its 30 days) or barred, **When** its owner signs in with Google,
   **Then** they see exactly what the email routes show them today (122): the restore screen, or the barred screen.

---

### User Story 3 - Sign in with Apple (Priority: P1)

On her iPhone, Mia taps **Continue with Apple**. Apple's own sheet asks for Face ID and whether to share her email or hide it.
She chooses to share it, and arrives in her existing account. Her friend chooses Hide My Email: he gets a new account under
Apple's private relay address, and Effy's emails reach him through it.

**Why this priority**: without it, the iPhone app cannot offer Google at all (Guideline 4.8).

**Independent Test**: once the Apple account exists - on an iPhone, sign in with Apple sharing an existing customer's email
(lands in their account) and with Hide My Email (a new account; a receipt reaches the relay address). On the website and
Android, the same through Apple's web sign-in.

**Acceptance Scenarios**:

1. **Given** an iPhone, **When** a person taps Continue with Apple, **Then** Apple's own sign-in sheet opens (not a web page),
   and on approval they are signed in.
2. **Given** they share an email Apple has verified that matches an existing account, **When** they sign in, **Then** they
   land in that account, exactly as with Google.
3. **Given** they hide their email, **When** they sign in for the first time, **Then** a new account is created under the
   relay address, and every Effy email to them reaches them through it.
4. **Given** Apple gives the person's name only on the first sign-in, **When** they join, **Then** that name is kept; if Apple
   gives none, joining asks for it.
5. **Given** the website or the Android app, **When** a person chooses Continue with Apple, **Then** Apple's web sign-in opens
   and returns them signed in, with the same rules.

---

### User Story 4 - Deleting an account ends Google and Apple's link too (Priority: P2)

A customer who joined with Apple deletes their Effy account (122). When the account is erased, Effy also tells Apple to revoke
the permission the customer gave, and removes the Google or Apple link, so signing in with Apple again later starts afresh.

**Why this priority**: Apple requires it for apps that offer Sign in with Apple; an erased account must leave nothing behind.

**Independent Test**: delete an account that has used Apple and one that has used Google; after erasure, Apple's settings no
longer list Effy, and a new sign-in creates a new account.

**Acceptance Scenarios**:

1. **Given** an account that has used Sign in with Apple, **When** it is erased (30 days after deletion, or at once on the
   rare paths that erase at once), **Then** Effy revokes Apple's permission for it.
2. **Given** an account linked to Google or Apple, **When** it is erased, **Then** the links are removed with the account,
   and a later sign-in with that Google or Apple account creates a new account.
3. **Given** an account that is restored within its 30 days, **When** its owner signs in with Google or Apple, **Then** it
   works as before.
4. **Given** the account-deletion statement (what is erased, kept and why), **When** this feature is built, **Then** it names
   the Google and Apple links, and the privacy policy names Apple as an optional sign-in provider.

---

### User Story 5 - The buttons appear only where they work (Priority: P2)

Each route can be switched on or off per environment and per surface. Until the paid Apple account exists, Apple stays off
everywhere and Google stays off in the iPhone app (Guideline 4.8), while Google is on for the website and Android. When Apple is
switched on, Google comes on in the iPhone app at the same moment. A button that is off is not shown - never "coming soon".

**Why this priority**: shipping a button that does nothing is what a store reviewer rejects; the Apple account is not ready.

**Independent Test**: with Apple off, the iPhone app shows neither Google nor Apple; the website and Android show Google
only. Switch Apple on: all three surfaces show both.

**Acceptance Scenarios**:

1. **Given** a route switched off, **When** a sign-in screen is shown, **Then** that button is not there, and nothing says
   "coming soon".
2. **Given** Apple off, **When** the iPhone app is built, **Then** Google is not offered on it either.
3. **Given** the production build, **When** Google or Apple is on, **Then** it uses production's own Google and Apple sign-in
   settings, never dev's.

### Edge Cases

- A person's Google email differs from their Effy email: a new account is made (Effy cannot know they are the same person);
  they can still use their Effy email to reach the old one.
- A customer changes their Effy email after linking Google: the Google link stays with the account; the old email is not
  reused to link anyone else.
- Someone signs in with Google using the email of an account that has never confirmed its email: refused like an unverified
  email; the owner must confirm first.
- A Hide My Email customer contacts support from their real address: staff cannot match it; Effy's messages say how to find
  the relay address in Apple's settings.
- Apple's relay stops forwarding (the person turned it off): Effy's emails bounce, as with any unreachable address (existing
  bounce handling).
- A review account (129) is email and password only; Google and Apple are never needed for review.
- The website session (084) stays three server-set cookies: a Google or Apple sign-in hands over its tokens once, as the
  email routes do; nothing token-shaped stays in the browser.
- A person on the website cancels at Google's page or the page fails: they return to sign-in with a plain sentence, never
  signed in half way.
- A provider is down: the button shows a sentence to use email instead; email sign-in is unaffected.

## Requirements *(mandatory)*

### Functional Requirements

**Signing in**

- **FR-001**: Customers MUST be able to sign in or join with Google and with Apple on the website, the Android app and the
  iPhone app, besides email and password and the emailed code.
- **FR-002**: On the iPhone, Apple's sign-in MUST use Apple's own native sheet; elsewhere, Apple's web sign-in.
- **FR-003**: Every route MUST land on one account per person: a Google or Apple sign-in whose email the provider asserts as
  verified, matching an existing account's confirmed email, MUST sign into that account; one without a verified email MUST be
  refused, never linked and never made into a new account.
- **FR-004**: An account MUST keep every way in it has used; using one never removes another.
- **FR-005**: A first-time Google or Apple sign-in MUST create the account with the provider's name and email and continue
  through the same joining steps as email, skipping only what the provider gave; marketing consent is never implied.
- **FR-006**: A Google or Apple sign-in MUST return the person to where they started (cart, checkout, product), as email does.
- **FR-007**: Closing and barred accounts MUST be treated identically whichever route was used (122's restore and barred
  screens).
- **FR-008**: Cancelling at the provider MUST return the person, not signed in, without an error; a provider failure MUST say
  to use email instead.

**Switches**

- **FR-009**: Google and Apple MUST each be switchable on and off per environment and per surface; a route that is off MUST
  NOT show a button.
- **FR-010**: The iPhone app MUST NOT offer Google unless it also offers Apple.
- **FR-011**: Until the paid Apple account exists, Apple MUST be off on all surfaces and Google off in the iPhone app;
  Google MUST be on for the website and Android in dev once its sign-in settings exist.
- **FR-012**: The "coming soon" wording MUST be removed from both the app and the website.

**Leaving**

- **FR-013**: When an account is erased, Effy MUST revoke Sign in with Apple's permission for it and remove its Google and
  Apple links.
- **FR-014**: The account-deletion statement (what is erased, kept and why) and the privacy policy MUST name the Google and
  Apple links and Apple as an optional sign-in provider; a wording change MUST move the policy's version or date.

**Privacy and store forms**

- **FR-015**: Effy MUST receive from Google and Apple only name, email and whether the email is verified; nothing else is
  requested or kept.
- **FR-016**: The store privacy answers (App Privacy, Data safety) MUST be updated for the new sign-in providers before the
  next submission.

### Key Entities

- **Customer account**: unchanged - one per person; gains the record of which outside sign-ins are linked to it.
- **Linked sign-in**: a Google or Apple identity attached to one account - provider, the provider's id for the person, when
  linked. Removed with the account.
- **Route switch**: whether Google, Apple are offered, per environment and surface.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new customer joins with Google or Apple in under 30 seconds from the welcome screen.
- **SC-002**: 0 duplicate accounts: every existing customer who signs in with Google or Apple on their verified Effy email
  lands in their own account.
- **SC-003**: 0 accounts created or linked from an email the provider did not verify.
- **SC-004**: After an account is erased, 100% of its Apple permissions are revoked and its links are gone.
- **SC-005**: No sign-in screen on any surface shows a button for a route that does not work.
- **SC-006**: The iPhone app passes Guideline 4.8 review: whenever Google is offered, Apple is offered too.

## Assumptions

- Operator decision 2026-12-16: Google and Apple on all three surfaces; Apple's iPhone parts are built now and switched on
  once the paid Apple account exists (Team ID, Sign in with Apple capability, a key for web sign-in and revocation).
- The Google sign-in settings (OAuth client) for dev and production are created by the operator in Google's console; the
  Apple ones in Apple's developer account.
- The earlier parked work (011: linking on a verified email, the website callback) is reused, not rebuilt.
- The emailed-code and password routes are unchanged.
- Sign in with Apple's Hide My Email addresses are treated like any other email address.
- Shops, drivers and back-office keep their own sign-in; this feature is customers only.
