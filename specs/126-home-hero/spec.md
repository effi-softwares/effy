# Feature Specification: Home Hero

**Feature Branch**: `126-home-hero`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Home hero: a section of its own for the top of the customer Home (app and website), separate from promotions. Today the top of Home shows whatever promotions staff put in the home hero group, in any skin; that area is too prominent and too sensitive for free-form promotion designs. Instead, back-office staff manage "Home hero" slides directly: each slide has a short line on top (up to 24 characters), a headline (up to 40 characters, at most three lines), a supporting line (up to 80 characters), a button label (up to 18 characters) and where the slide leads (an aisle, a product, a promotion, search words, or On sale - the destinations banners already use), a background colour (any colour; the words turn white or dark by themselves, and a colour on which neither reads well enough is refused), and a picture with a clear background (PNG or SVG, at least 800 pixels) shown large beside the words and never under them - without a picture a glyph is drawn. Staff can create any number of slides (not limited to three); they order them by dragging, and each slide shows always or between two dates (scheduled). Back-office shows a live phone preview in light and dark while editing, and a list of all slides with their state (showing, scheduled, ended, hidden). The customer app draws every live slide as the "editorial poster" at the top of Home - the slide's colour under the status bar, the address or effy. and the bell over it, big type, the picture on the right, the search on its bottom edge - turning by itself and by swipe, and the website's home hero shows the same slides so the two never disagree. Promotions stop appearing at the top of Home but keep every other place they appear today (Offers and From Effy between rails on Home, the cart, the website's other placements). When no slide is live, Home's top shows a plain blue header with the address or effy., the bell and the search. Every change is recorded in the activity log like other back-office content."

## Background

The top of Home is the most-seen place in the store. Until now it showed the promotions staff placed in the "home hero" display group, each in whatever skin staff chose. That freedom suits the rest of Home, but at the very top it produced cut-off headlines, words over pictures and colours that fight the header. The operator approved a fixed "editorial poster" design for this place (2026-12-02): a full-width colour ground, big type, a large cut-out picture beside the words, the address (or effy.) and the bell over it, and the search on its bottom edge. This feature gives that place its own content - **Home hero slides** - which staff fill in and the platform always draws in that one design.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Staff publish a slide and shoppers see it at the top of Home (Priority: P1)

A member of the marketing staff opens Home hero in back-office, writes a short line, a headline, a supporting line and a button label, chooses where the slide leads, picks a colour and uploads a cut-out picture. They watch the phone preview update as they type, then save. Within moments every shopper opening Home - in the app or on the website - sees the slide at the top, drawn in the poster design.

**Why this priority**: Without slides there is nothing at the top of Home; this is the whole reason for the feature.

**Independent Test**: Create one slide in back-office, open Home in the app and on the website, and confirm the slide appears at the top with its words, colour and picture, and that tapping it leads where it should.

**Acceptance Scenarios**:

1. **Given** no slides exist, **When** staff create a slide with every field filled and save it, **Then** the app's Home and the website's home show it at the top in the poster design, and its button leads to the chosen destination.
2. **Given** staff are typing a headline, **When** it passes 40 characters, **Then** back-office refuses the extra characters and the counter shows the limit has been reached.
3. **Given** staff choose a colour, **When** neither white nor dark words would read well enough on it, **Then** back-office says so beside the colour and the slide cannot be saved with it.
4. **Given** staff choose a light colour, **When** the slide is shown, **Then** its words, button and the header over it are dark; on a dark colour they are white.
5. **Given** a slide has no picture, **When** it is shown, **Then** a glyph drawn from its words stands where the picture would be.
6. **Given** a slide has been saved, **When** staff look at the activity log for Home hero, **Then** the change is recorded with who made it and when.

---

### User Story 2 - Several slides, in staff's order, turning on their own (Priority: P1)

Staff have many slides - more than three - and drag them into the order they want. Shoppers see the first, and the poster turns to the next every few seconds or when they swipe; after the last it returns to the first.

**Why this priority**: The store always runs several messages at once; a single slide would not replace what the promotions carousel did.

**Independent Test**: Create five slides, reorder them by dragging, and confirm the app and website show them in that order, turning by themselves and by swipe.

**Acceptance Scenarios**:

1. **Given** five live slides, **When** staff drag the fourth to the top and save the order, **Then** shoppers see it first, followed by the others in the new order.
2. **Given** several live slides, **When** a shopper does nothing, **Then** the poster moves to the next slide every few seconds, never while the shopper is touching it, and not at all when the shopper's device asks for reduced motion.
3. **Given** one live slide, **When** it is shown, **Then** there is nothing to turn to and no position indicator is shown.

---

### User Story 3 - Schedule and hide slides (Priority: P2)

Staff prepare a slide for next week's offer and set it to show between two dates. It appears by itself when the period starts and goes when it ends. Staff can also hide a slide at any time without deleting it, and show it again later.

**Why this priority**: Most messages are timed; without scheduling staff would have to be at their desk at midnight.

**Independent Test**: Create a slide scheduled to start in the near future and end shortly after, and confirm it is listed as scheduled, appears to shoppers at the start, and is listed as ended and gone from Home after the end.

**Acceptance Scenarios**:

1. **Given** a slide scheduled from Monday to Sunday, **When** it is Saturday, **Then** back-office lists it as showing and shoppers see it.
2. **Given** the same slide, **When** Sunday has passed, **Then** back-office lists it as ended and shoppers no longer see it, without anyone acting.
3. **Given** a live slide, **When** staff hide it, **Then** it disappears from Home at once and is listed as hidden; showing it again restores it in its place in the order.
4. **Given** the slide list, **When** staff open it, **Then** every slide shows its state - showing, scheduled, ended or hidden - its period, and its colour and picture as a small thumbnail.

---

### User Story 4 - Promotions leave the top of Home but keep their other places (Priority: P2)

Once Home hero is in use, promotions no longer appear at the top of Home in the app or on the website. They keep appearing everywhere else they do today: as "Offers" and "From Effy" between the rails on Home, in the cart, and in the website's other placements.

**Why this priority**: The two must not compete for the top of Home, and nothing staff set up for other places may disappear.

**Independent Test**: With promotions in the old home hero group and in other groups, confirm none appear at the top of Home, while the ones in other groups still appear in their places.

**Acceptance Scenarios**:

1. **Given** promotions were in the home hero group, **When** this feature is live, **Then** they no longer appear at the top of Home, and back-office tells staff that the top of Home is now set in Home hero.
2. **Given** promotions in the groups shown between the rails, **When** a shopper scrolls Home, **Then** they still appear there as before.

---

### User Story 5 - Home with no live slide (Priority: P3)

When no slide is live - none exist, all are hidden, scheduled for later or ended - the top of Home shows a plain Effy-blue header with the address (or effy.), the bell and the search, and nothing is broken or empty.

**Why this priority**: A store must never show an empty or broken top, even on a quiet day.

**Independent Test**: Hide every slide and confirm the app and website both show the plain header with search, and that Home works as usual.

**Acceptance Scenarios**:

1. **Given** no live slide, **When** a shopper opens Home, **Then** they see the plain blue header with the address (or effy. for a guest or a shopper with no saved address), the bell and the search.
2. **Given** a slide becomes live while a shopper is away from Home, **When** they next come back to Home, **Then** the poster appears without the shopper restarting anything.

---

### Edge Cases

- **A destination that no longer exists** (an aisle removed, a product off sale, a promotion ended): the slide is not shown to shoppers, and back-office marks it "Leads nowhere" with the reason, until staff change the destination.
- **A picture that is too small, the wrong kind, or not safe to show** (a vector file that could run anything): refused at upload with a plain reason; the slide keeps its previous picture, or its glyph.
- **Text at the limit in a long word** ("Refrigerators"): the poster never cuts a word in the middle of a line; the headline fits its three lines or back-office's preview shows it would not before saving.
- **Two staff editing the same slide**: the second to save is told the slide changed since they opened it and sees the newer version; nothing is overwritten silently.
- **Dark appearance**: a slide keeps its own colour in both appearances, since it is content; only the page around it changes.
- **A very long list of slides**: there is no fixed maximum; staff are shown how many are live, and the poster turns through all of them.
- **A slide whose period starts and ends in the past when saved**: saved as ended, with a note, and never shown.
- **Large text settings on the shopper's phone**: the poster's words grow within limits and the poster grows taller rather than cutting words.

## Requirements *(mandatory)*

### Functional Requirements

**Slides and their content**

- **FR-001**: Back-office MUST let authorised staff create, edit, hide, show, reorder and delete Home hero slides, in a place of its own under the storefront's content, separate from promotions.
- **FR-002**: Each slide MUST carry: a short line on top (optional, at most 24 characters), a headline (required, at most 40 characters), a supporting line (optional, at most 80 characters), a button label (required when the slide leads somewhere, at most 18 characters), a destination (optional), a background colour (required), a picture (optional), and a showing period (always, or from a start to an end date and time).
- **FR-003**: Character limits MUST be enforced as staff type, with a visible counter for each field; the limits are the same everywhere a slide is checked.
- **FR-004**: A slide's destination MUST be one of: an aisle, a product, a promotion, a search (with the words to search for, at most 60 characters), or On sale - the kinds of destination information banners already use, with search words added.
- **FR-005**: Any colour MUST be allowed as the background. The platform MUST choose white or dark words for it by itself, and MUST refuse a colour on which neither meets the platform's accessibility contrast standard for its text, saying why beside the colour.
- **FR-006**: A picture MUST have a clear (transparent) background, be at least 800 pixels on its longer side, and be either a raster picture or a vector drawing; a vector drawing that could run anything or reach outside itself MUST be refused. Pictures are shown large beside the words and never under them.
- **FR-007**: A slide without a picture MUST show a glyph chosen from its words in the picture's place.
- **FR-008**: There MUST be no fixed maximum number of slides. Staff MUST be able to set the order of all slides by dragging, and that order is the order shoppers see.

**State and scheduling**

- **FR-009**: Each slide MUST have exactly one state at any moment, worked out from its settings and the time - **showing** (visible now), **scheduled** (its period has not started), **ended** (its period is over), **hidden** (turned off by staff), or **leads nowhere** (its destination no longer exists) - and only showing slides reach shoppers.
- **FR-010**: A scheduled slide MUST appear and an ended one disappear by themselves at the boundaries of their period, on Effy's clock, without anyone acting.
- **FR-011**: The slide list MUST show every slide with its state, period, a thumbnail in its colour with its picture, and how many slides are showing now.

**Editing experience**

- **FR-012**: While editing, back-office MUST show a live phone preview of the slide as shoppers will see it, in both light and dark appearances, updating as staff type.
- **FR-013**: Saving a slide that someone else changed since it was opened MUST be refused with the newer version shown; nothing is overwritten silently.
- **FR-014**: Every change to a slide - created, edited, reordered, hidden, shown, deleted - MUST be recorded in back-office's activity log, with who made it and when.
- **FR-015**: Only staff allowed to manage promotions MUST be allowed to manage Home hero slides; other staff can view them.

**What shoppers see**

- **FR-016**: The customer app MUST draw every showing slide, in staff's order, at the top of Home in the approved poster design: the slide's colour reaching under the status bar; the address ("Delivering to …") for a signed-in shopper with a saved address, otherwise effy., and the bell over it; the short line, the headline (up to three lines), the supporting line and the button; the picture (or glyph) large on the right; and the search straddling the poster's bottom edge.
- **FR-017**: The website's home MUST show the same showing slides, in the same order, with the same words, colours, pictures and destinations, so the app and the website never disagree.
- **FR-018**: With more than one showing slide, the poster MUST move to the next every few seconds and on a swipe, return to the first after the last, never move while the shopper is touching it, and not move by itself when the shopper's device asks for reduced motion. A position indicator shows which slide is showing.
- **FR-019**: With no showing slide, the top of Home MUST show a plain Effy-blue header with the address (or effy.), the bell and the search.
- **FR-020**: When slides change, a shopper MUST see the change the next time Home is shown - opening the app, coming back to it, returning to the Home tab, or pulling to refresh - without restarting the app, the way promotions and other store content reach shoppers today. Home MUST NOT re-read on a timer.
- **FR-021**: Tapping a slide or its button MUST lead to its destination.

**Promotions**

- **FR-022**: Promotions MUST no longer appear at the top of Home, in the app or on the website. Every other place promotions appear today MUST be unchanged.
- **FR-023**: Back-office MUST tell staff, where they used to place promotions at the top of Home, that this place is now set in Home hero, with a link to it.

### Key Entities *(include if feature involves data)*

- **Home hero slide**: one message for the top of Home - its short line, headline, supporting line, button label, destination, background colour, picture (if any), showing period, whether staff have hidden it, and its place in the order. Its state (showing, scheduled, ended, hidden, leads nowhere) is worked out, never stored.
- **Slide picture**: the cut-out picture of a slide, with its kind and size; shown publicly to shoppers like other catalogue pictures.
- **Destination**: where a slide leads - an aisle, a product, a promotion, search words or On sale - shared in meaning with information banners' destinations.
- **Activity entry**: a record of a change to a slide, who made it and when, in back-office's activity log.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Staff can create and publish a complete slide, picture included, in under 3 minutes, without help.
- **SC-002**: In every showing slide, on every supported phone size and text size, no word at the top of Home is cut off mid-word or hidden under a picture.
- **SC-003**: 100% of colours accepted for a slide give words that meet the platform's accessibility contrast standard; 100% of colours that cannot are refused before saving.
- **SC-004**: A newly published, hidden or reordered slide is reflected on the app and the website the next time Home is shown, and never more than 1 minute after the change.
- **SC-005**: A scheduled slide appears and an ended slide disappears within 1 minute of its period's boundary, with no staff action.
- **SC-006**: For any moment in time, the app and the website show the same slides in the same order (checked across 20 sample moments with changing schedules: 20 of 20 identical).
- **SC-007**: After this feature, no promotion appears at the top of Home, and every promotion placed elsewhere still appears in its place.

## Assumptions

- **Who manages slides**: the same back-office roles that manage promotions today; there is no new role.
- **Website side cards**: on wide screens the website's home today shows up to two promotion cards beside its hero; those stay promotions (their own display group), since they are not the top-of-Home poster the app shows. Only the hero carousel itself becomes Home hero slides.
- **Live values** (such as the free-delivery amount written into a banner's words) are not part of slides in this feature; slide words are written as they are shown.
- **Turning speed**: about 5 seconds per slide, as the app does today.
- **Picture formats**: raster pictures with transparency and vector drawings are accepted; a picture is stored and served like other public catalogue pictures, including smaller copies for small screens.
- **No fixed maximum** number of slides, as the operator asked; back-office shows how many are live so staff can judge.
- **Existing promotions in the home hero group** are not deleted or changed; they simply stop showing at the top of Home. Staff can move them to other groups if they want them elsewhere.
- **Analytics**: a slide shown and a slide tapped are counted like other store content, without personal data beyond what is already collected.
- **Parity**: the app and the website are both in scope; the poster design for the website follows the app's approved design adapted to wider screens.

## Guided tour (back-office › Home hero)

Every back-office page has a guided tour (107). These are its words, word for word; the tour is offered to staff who can view
Home hero, and the steps that edit are shown only to staff who can manage it.

1. **The top of Home** - "These slides fill the top of Home in the app and on the website. Shoppers see the ones that are showing, in this order."
2. **Order** (manage only) - "Drag a slide by its handle, or use Move up and Move down, to change the order shoppers see."
3. **State** - "Each slide says whether it is showing, scheduled, ended, hidden, or leads nowhere because its destination has gone."
4. **New slide** (manage only) - "Add a slide: a few words, a colour and a picture. The design is always the same, so every slide looks right."
5. **Preview** (manage only) - "The phone shows the slide as shoppers will see it, in light and dark, while you type."
6. **Activity** - "Every change is recorded here: who made it, and when."

As built (107's inventory, codes HH and HE): steps 1-4 and 6 are the Home hero page's tour; step 5 is the tour of a slide's page, where the phone is.

