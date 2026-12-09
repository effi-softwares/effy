# Feature Specification: In-App Documents

**Feature Branch**: `128-in-app-documents`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "In-app documents that can change without an app release. Both mobile apps (customer and driver) show Effy's documents - the customer privacy policy, terms and other customer documents, and the driver privacy notice, driver app terms of use and driver handbook - inside the app, drawn natively (not in a browser), readable offline, and always the latest published wording. Documents are written as Markdown files in the repository (no back-office management). After a change is committed, one publish step makes the new wording available to the apps within minutes, with no app release; the website keeps updating on its own when the repo is pushed. The app shows the copy it holds at once and replaces it with a newer published one when it has one; it keeps the newest copy it has seen so documents open with no signal; the copy built into the app is used only before any copy was ever fetched. Publishing refuses an uncommitted or broken document, and for production refuses unfilled placeholders. Customers see only customer documents, drivers only driver documents; the driver handbook is a guide, the others are legal documents. The driver app's sign-in screen and Account open these in-app documents instead of the website. Each document shows its version and the date it took effect; links between documents stay inside the app. Out of scope: asking anyone to re-accept changed terms; managing documents in back-office. The website addresses (/legal/... and /driver-handbook) remain for the store listings."

## Background

Effy's documents are written once, as text files kept with the rest of the platform, and shown in three places: the website, the customer app and the driver app.

- **The website** always shows the latest wording: it is rebuilt whenever the files change.
- **The customer app** shows its documents inside the app, but only the copy that was built into it. A change reaches a customer only when they install a newer app, and until then they read the old wording.
- **The driver app** (as of 2026-12-08) opens the website in the phone's browser. The documents leave the app, and they do not open without a signal, which is exactly when a driver on the road needs the handbook.

Both app stores require a privacy policy that can be read inside the app, and an address for it in the listing. The documents are drafts awaiting legal review and have open policy gaps, so their wording will change several times before and after the first store release. Each change must not need a new app release.

This feature lets both apps show every document inside the app, offline, in the latest wording, published from the same files the website uses.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A driver reads the handbook and their documents inside the app, even with no signal (Priority: P1)

A driver opens Account and taps "Driver handbook". It opens inside the app, in the app's own look, with its version and the date it took effect. Later, in a basement car park with no signal, they open it again and it still opens. From the sign-in screen, before signing in, a new driver opens the driver privacy notice and the terms of use the same way. A link in the handbook to the terms of use opens the terms inside the app.

**Why this priority**: Drivers need the handbook on the road, and the stores need the privacy notice readable inside the driver app. Today neither works offline or inside the app.

**Independent Test**: On a phone that has opened the app once with a signal, turn on flight mode, open each of the three driver documents from Account and the two from the sign-in screen, and follow a link from one document to another.

**Acceptance Scenarios**:

1. **Given** a driver on Account, **When** they tap Driver handbook, Driver privacy notice or Driver app terms of use, **Then** the document opens inside the app with its title, version and effective date, and the phone's browser does not open.
2. **Given** a person on the driver sign-in screen who has not signed in, **When** they tap "Privacy notice" or "Terms of use", **Then** the document opens inside the app.
3. **Given** a phone with no signal, **When** a driver opens any driver document, **Then** it opens with the newest wording the phone has received.
4. **Given** a driver reading the handbook, **When** they tap a link to another Effy document, **Then** that document opens inside the app, and going back returns to the handbook.
5. **Given** a driver reading a document, **When** they tap a link to an outside address (for example the privacy regulator's site), **Then** it opens in the phone's browser.

---

### User Story 2 - Effy changes the wording and both apps show it without an app release (Priority: P1)

Effy's operator changes a sentence in the customer privacy policy and fills in a gap in the driver handbook, saves the files and publishes. Within minutes a customer opening the privacy policy in the app, and a driver opening the handbook, read the new wording with its new version and date. Nobody installs anything.

**Why this priority**: This is the reason for the feature. Without it every wording change needs a release of both apps and every user to update.

**Independent Test**: With both apps installed and opened once, change one document, publish, then open that document in each app and check the new wording, version and date appear.

**Acceptance Scenarios**:

1. **Given** a published change to a document, **When** a person with a signal opens or returns to the app at least 10 minutes after publishing and then opens that document, **Then** they read the new wording, version and effective date once the app has checked (within seconds of opening or returning).
2. **Given** a person already reading a document when a newer one is published, **When** the newer one arrives, **Then** the page they are reading does not jump or change under them; the next time they open it, it shows the newer wording.
3. **Given** a person who has already received the newer wording, **When** they later open it with no signal, **Then** they read the newer wording, not the copy built into the app.
4. **Given** a published change, **When** anyone opens the website's address for that document, **Then** it shows the same wording, version and date as the apps.

---

### User Story 3 - Publishing refuses wording that is not ready (Priority: P1)

The operator tries to publish a document that has not been saved to the shared history, or that has broken formatting, or (for production) one that still contains a gap such as `[DRIVER_RECORD_RETENTION]`. The publish refuses, says which document and why, and changes nothing that the apps show.

**Why this priority**: A wrong or unfinished policy reaching every customer and driver at once is worse than a slow change. The publish is the only guard between a file and every phone.

**Independent Test**: Attempt to publish each of: an uncommitted change, a document with formatting the apps cannot draw, and (to production) a document with an unfilled gap. Confirm each is refused with a message naming the document, and that the apps keep showing the previous wording.

**Acceptance Scenarios**:

1. **Given** a document changed but not yet committed and pushed, **When** the operator publishes, **Then** the publish refuses and names the document.
2. **Given** a document using formatting outside what the apps can draw, **When** the operator publishes, **Then** the publish refuses, names the document and quotes the line.
3. **Given** a document with an unfilled gap, **When** the operator publishes to production, **Then** the publish refuses and lists every gap; to a test environment it is allowed.
4. **Given** a refused publish, **When** anyone opens a document in either app, **Then** they read the previously published wording.
5. **Given** a set to publish that lacks a document the apps already show, **When** the operator publishes, **Then** the publish refuses and names the missing document.

---

### User Story 4 - A customer reads the current policies in the app (Priority: P2)

A customer opens Account › Legal & policies and sees every customer document, each with the date it was last updated. They open the privacy policy, the terms from checkout, or the refunds policy from a product page, and always read the latest published wording, inside the app, online or offline.

**Why this priority**: The customer app already shows documents inside the app; what changes is that they are current. It matters for the store release but is less urgent than the driver app, which has no in-app documents today.

**Independent Test**: Publish a change to a customer document, then open it from each place the customer app links to it (Legal & policies, sign-up, checkout, product page, Account › Privacy) and confirm each shows the new wording.

**Acceptance Scenarios**:

1. **Given** a published change to a customer document, **When** a customer opens Legal & policies, **Then** the list shows that document's new "Updated" date.
2. **Given** a customer at checkout or sign-up, **When** they tap the terms or privacy link, **Then** the latest published wording opens inside the app.
3. **Given** a newly added customer document has been published, **When** a customer opens Legal & policies, **Then** it is listed and opens, even though the app was built before it existed.

---

### Edge Cases

- **A phone that has never had a signal since installing.** The app shows the copy built into it. Once it has a signal, the next document opened is checked for a newer copy.
- **A new app version is built with newer wording than the last publish** (the file was changed and the app built before anyone published). For each document, the app shows whichever copy is newer, the built-in one or the published one. A copy is newer when it has a higher version, or the same version with a later effective date. In production every wording change moves one of the two (the publish refuses otherwise, FR-005), so the app never goes back to an older wording. In the test environment, drafts may be reworded in place and are published on every push.
- **The published copy cannot be read** (damaged, cut short or unexpected). The app ignores it, keeps the copy it already holds, and records the problem for Effy to see. The person sees no error.
- **The published copy cannot be reached** (no signal, slow network, Effy's site down). The app shows the copy it holds straight away, without waiting or showing an error.
- **A document is opened that the app does not know and the published set does not contain** (for example an outdated link). The app says the document is not available, as the customer app does today.
- **A customer document in the driver app, or the reverse.** Never shown. Each app receives and lists only its own audience's documents, and a link to the other audience's document is treated as an outside address.
- **The person signs out, or a shared Effy phone changes driver.** Documents are not personal. The held copies stay on the phone for the next person.
- **The website and the apps briefly disagree.** Between the push and the publish, the website may already show new wording that the apps do not yet have. The publish happens straight after the push, so the gap is minutes.
- **A test-environment app and a production app on the same phone.** Each reads only its own environment's published documents.

## Requirements *(mandatory)*

### Functional Requirements

**Where documents come from**

- **FR-001**: Every document MUST have exactly one source: its text file in the repository. The website, the customer app and the driver app MUST all show wording taken from that file; nobody edits a document anywhere else, and back-office has no document management.
- **FR-002**: Every document MUST belong to one audience (customer or driver) and one kind (legal document, information page or guide), as recorded today.

**Publishing**

- **FR-003**: The operator MUST be able to make the current wording of every document available to the apps of one environment with one publish step, with no app release.
- **FR-004**: In the test environment, publishing MUST happen by itself once a change to a document is pushed. In production, the operator MUST run it deliberately.
- **FR-005**: Publishing MUST refuse, and change nothing the apps show, when:
  - any document has changes that are not committed and pushed, or differs from the wording the environment's website is built from;
  - any document uses formatting the apps cannot draw;
  - any document is missing a required detail (title, version, effective date, audience or kind);
  - the set lacks a document already published; or
  - (production only) any document still contains an unfilled gap; or
  - (production only) a document's wording changed without a new version or effective date.
- **FR-006**: A refused publish MUST name each document at fault and say why.
- **FR-007**: A publish MUST be all or nothing. The apps MUST never receive a mix of the old and new set.

**Showing documents in the apps**

- **FR-008**: Both apps MUST show every document inside the app, drawn in the app's own look, never in a browser or an embedded web page.
- **FR-009**: Each document MUST show its title, its version and the date it took effect.
- **FR-010**: Opening a document MUST show the copy the phone holds straight away, without waiting for the network.
- **FR-011**: When the app has a signal, it MUST check for a newer published copy when it starts, when it comes back to the foreground, and when a document or the list of documents is opened. It MUST NOT complete more than one check in any 5 minutes; a check that failed does not count.
- **FR-012**: A newer copy MUST NOT change a page while it is being read. It MUST be shown the next time that document is opened.
- **FR-013**: The phone MUST keep the newest copy of each document it has received, across restarts and sign-outs, so it opens with no signal.
- **FR-014**: For each document, the app MUST show the newer of the copy built into it and the newest copy it has received, and MUST never show an older wording after showing a newer one.
- **FR-015**: Checking for documents MUST send nothing that identifies the person or their account, and MUST work before sign-in.
- **FR-016**: A copy that cannot be read MUST be ignored without an error shown to the person, and MUST be recorded so Effy can see it happened, including on a phone where the person has turned usage analytics off (the record carries no information about the person).
- **FR-017**: A link from one document to another document of the same audience MUST open inside the app, and back MUST return to the first. A link to anything else MUST open in the phone's browser.

**The customer app**

- **FR-018**: The customer app MUST list every published customer document in Legal & policies, including documents added after the app was built. Every place that opens a document today (sign-up, checkout, product pages, Account) MUST open the newest wording.
- **FR-019**: The customer app MUST never receive, list or open a driver document.

**The driver app**

- **FR-020**: The driver app MUST show the driver privacy notice, the driver app terms of use and the driver handbook from Account, and the privacy notice and terms of use from the sign-in screen before sign-in.
- **FR-021**: The driver app MUST never receive, list or open a customer document.
- **FR-022**: The driver app MUST no longer send a driver to the website for any of its documents.

**The website**

- **FR-023**: The website MUST keep the address of every legal document, its version history and the driver handbook's address, as the addresses given to the app stores.

### Key Entities

- **Document**: one piece of Effy's writing, such as a policy, the terms or the handbook. It has a short name that never changes, a title, an audience (customer or driver), a kind (legal, information or guide), an order in lists, and versions.
- **Document version**: the wording of a document from a given date, with its version label and effective date. One version is current. Earlier versions stay readable on the website.
- **Published set**: everything one audience's app needs in one environment: the current version of every document for that audience. A publish replaces it as a whole.
- **Held copy**: the newest published set a phone has received, kept on the phone. It is what opens offline.
- **Built-in copy**: the set built into an app when it was released, used until the phone receives a newer one.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A wording change reaches both apps with no app release. Changing one document and publishing needs one command after the push in production, and none in the test environment.
- **SC-002**: A person who opens or returns to the app with a signal at least 10 minutes after a publish reads the new wording on every open of the changed document once the app has checked, which happens within seconds of opening or returning.
- **SC-003**: Every document a phone has received once opens in flight mode, in under 1 second.
- **SC-004**: Opening a document never shows an error or a loading screen because the network is missing or slow. The person always sees a document.
- **SC-005**: For any one document, the website and both apps show the same wording, version and date within 10 minutes of a publish.
- **SC-006**: In testing, none of these reaches a phone, each being refused by the publish: an uncommitted change, broken formatting, an unfilled gap in production, or a missing document.
- **SC-007**: No driver document appears in the customer app and no customer document in the driver app, and the driver app opens none of its documents in a browser.

## Amendment A - Help, common questions and open-source licences (2026-12-08)

After 128 was built, three pieces of writing in the apps were still fixed at release: the customer help answers (written
twice, once for the website and once for the app, and already different), the driver app's "Common questions", and no
open-source licences at all. They move onto the same path.

- **FR-024**: The customer help answers MUST be one document for customers, kept out of the policy lists, from which the
  website's Help page and the customer app's Help screen both draw their questions, grouped by topic. A wording change
  reaches both like any other document.
- **FR-025**: A help answer that points at one of the customer's own pages (their orders, addresses, points, payment
  methods, security, privacy, deleting the account) MUST open that page inside the customer app, and on the website.
- **FR-026**: The help answer on deleting an account MUST be, word for word, the one statement of it (122).
- **FR-027**: The driver app's common questions MUST be a section of the driver handbook, and its Help screen MUST draw
  them from the handbook it holds: one place for the wording, readable offline.
- **FR-028**: Each app MUST list the open-source software it includes, with each component's licence and the licence
  texts, as a document for its audience. The list MUST be generated from what the app is built with, MUST refuse a
  licence it has not been told about, and the checks MUST fail when the app's dependencies change and the list was not
  generated again.

- **SC-008**: The website's Help page and the customer app's Help screen show the same questions and answers.
- **SC-009**: A dependency change that is not followed by a fresh licence list fails the document checks.

## Assumptions

- **The wording is unchanged.** This feature changes how documents reach the apps; it does not rewrite any document. The open policy gaps (`[DRIVER_RECORD_RETENTION]`, `[UNATTENDED_DELIVERY_RULE]`, `[AGE_RESTRICTED_DELIVERY_RULE]`, `[ACCIDENT_REPORT_STEPS]`) and legal review stay open.
- **The apps show only the current version.** Earlier versions stay on the website.
- **No re-acceptance.** A changed document is shown, not agreed to again. If a change ever needs customers or drivers to accept it again, that is a separate feature.
- **Documents are not personal**, so they are the same for everyone in an audience and can be held on a shared Effy phone.
- **Documents are rarely added and never removed.** Publishing refuses a set that drops a document (FR-005). Retiring a document would be decided separately.
- **The formatting the apps can draw is the formatting the documents already use:** headings, paragraphs, lists, tables, bold, italic and links. A document needing more is a change to this feature.
- **"Within minutes" allows for the delivery network's caching.** SC-002's 10 minutes covers it.
- **The driver app's store listings link to the website addresses**, which this feature keeps (FR-023). Reviewer access to the driver app is a separate piece of work (docs/store-submission/review-access.md).
- **Depends on** the shared legal content added on 2026-12-08: the driver documents and each document's audience.
