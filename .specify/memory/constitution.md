<!--
SYNC IMPACT REPORT
==================
Version change: 4.7.0 → 4.8.0  (warehouse model; approved by the operator 2026-12-17)
Bump rationale: MINOR - the fourth audience is redefined in the preamble (materially expanded guidance on what a
"shop" is). No principle is removed or redefined; every plan's Constitution Check still applies.
Trigger: operator decision 2026-12-17. Effy no longer onboards third-party shops. Its own warehouses (one or more)
fulfil orders; staff take items from Effy's shelf or buy them from suppliers after the day's cut-off; Effy drivers
collect from the warehouses and deliver straight to customers. There is no hub.
What changed in the text:
  - Preamble: "shops" are now **Effy's own warehouses**, run by Effy staff. Each product belongs to exactly one
    warehouse; an order splits into one package per warehouse; customers never see a warehouse. A warehouse runs its
    own orders end to end (pack, mark ready, cancel and refund what it cannot supply) without back-office approval;
    back-office handles exceptions. Drivers collect from the warehouses and deliver directly - no hub.
  - Unchanged on purpose: the shop Cognito pool and its `shop_manager` / `shop_staff` groups, the shop console, the
    code name `shop` in services, tables and contracts (renaming identifiers buys nothing; product wording becomes
    "warehouse"), the three gateways, and every principle.
Guards: none new here; the delivery-model and warehouse specs that follow carry their own.
Templates: plan / spec / tasks templates checked - none names shops, hubs or fulfilment; unchanged.
Follow-up: CLAUDE.md ("What Effy is", "Delivery model", "Driver operations") is rewritten as the warehouse specs
land - until then its hub-and-spoke and window text describes the code as built, not the target.

Previous report (4.6.0 → 4.7.0)
-------------------------------
Version change: 4.6.0 → 4.7.0  (feature 132; approved by the operator 2026-12-16)
Bump rationale: MINOR - the customer pool gains a second federated route (Apple) and a bounded way to complete a native
Apple sign-in. Nothing removed; every plan stands.
Trigger: feature 132-google-apple-sign-in. The operator chose Google sign-in on every customer surface (2026-12-16); App
Store Review Guideline 4.8 then requires Sign in with Apple in the iPhone app, and Apple's review and HIG expect Apple's
own native sheet, whose token a Cognito user pool cannot accept directly.
What changed in the text:
  - Principle IV, the customer audience: federated sign-in is **Google and Apple**. The one-person-one-identity and
    verified-email linking rules apply to both unchanged.
  - Principle IV, the customer audience: a **native Apple sign-in (v4.7.0)** MAY be completed with a single-use platform
    ticket - the server verifies Apple's identity token, links or creates the account by the same verified-email rule,
    and offers the ticket once, for 60 seconds, in the same platform-owned challenge as every code. Never for any other
    provider, pool or route.
Guards: 132's tests (ticket single use and expiry; refusal on an unverified email; one `sub` per person).
Templates: unchanged. CLAUDE.md (Auth) - by 132.

Previous report (4.5.0 → 4.6.0)
-------------------------------
Version change: 4.5.0 → 4.6.0  (feature 129 amendment B; approved by the operator 2026-12-12)
Bump rationale: MINOR - the review exceptions are re-scoped, not widened in kind: two review SETS that never meet (one for
App Store review, one for Google Play review), each with a customer and two drivers, its own switch and end date, its own
driver code and its own phone setup code. Four approved review addresses are retired and six replace them.
Trigger: the operator (2026-12-12) wanted each store's reviewers to see nothing of the other's - no shared shop, vans or
phones (a review phone listed both stores' drivers) - and ordinary people's names instead of "driver+apple-review" style
addresses. Researched against App Store Review Guideline 2.1 / 2.3.1 and Play's App access policy: neither limits how many
demo accounts there are, what they are called, or whether each store's reviewers get their own data.
What changed in the text:
  - Principle IV, review drivers: at most FOUR driver accounts, two per review set; both drivers of a set share the set's
    one reusable code (Apple's form holds one credential), valid only while THAT set's access is on.
  - Principle IV, review phones: one setup code per set; a set's review phone offers only that set's drivers, a review
    driver signs in on no phone but its own set's; at most ten per set; a set's phones are removed when its access ends.
  - Real-world identifiers: the four `hello+` review addresses are retired; six addresses are approved for the two sets
    only - olivia.hart@, liam.brooks@, noah.reid@ (App Store set), emma.lane@, jack.turner@, ava.collins@ (Google Play set),
    all @effyshopping.com, Google Workspace aliases of the operator's account. Not a licence for any other address.
Guards: `review-addresses.guard.test.ts` (the six only where allowed; no `hello+` address outside the history);
`review-access.test.ts` (no reviewer-visible name says review/demo/test/a store); `phones.container.test.ts` and
`review.container.test.ts` (nothing crosses between the sets).
Templates: unchanged. CLAUDE.md (Auth; Prohibited values) - by 129 B.

Previous report (4.4.0 → 4.5.0)
-------------------------------
Version change: 4.4.0 → 4.5.0  (feature 129 amendment A; approved by the operator 2026-12-10)
Bump rationale: MINOR - one more bounded credential beside v4.4.0's. Nothing removed; every plan stands.
Trigger: a store reviewer meets "Set up as an Effy phone" on the driver app's sign-in screen and had no way through it
(2.3.1: no hidden flows). The operator chose predefined codes reviewers can enter (2026-12-10).
What changed in the text:
  - Principle IV, internal audiences: a third bounded exception, **review phones (v4.5.0)** - one reusable review setup
    code registers a reviewer's own phone as an Effy phone while review access is on (at most ten at once); only review
    drivers sign in on one, review drivers on no other Effy phone; review phones are removed when access ends.
Guards: `phones.guard.test.ts` (one writer of shared_phone); `review.guard.test.ts` (one writer of review state).
Templates: unchanged. CLAUDE.md (Auth) - one line, by 129 A.

Previous report (4.3.0 → 4.4.0)
-------------------------------
Version change: 4.3.0 → 4.4.0  (proposed by feature 129's plan; approved by the operator 2026-12-09)
Bump rationale: MINOR - one more bounded credential for the driver audience, and four identifiers approved. Nothing is
removed; every existing plan stands. Directed by the operator's decisions of 2026-12-09
(docs/store-submission/review-access.md, "Decided").

Trigger: feature 129-store-review-access. Both stores review the driver app in production with reusable credentials
(Google: "give reusable credentials that bypass" a one-time code; Apple: a working demo account), and a reviewer can
receive neither an emailed code nor an Effy phone.

What changed in the text:
  - Principle IV, internal audiences: a second bounded exception, **review drivers (v4.4.0)** - at most two driver
    accounts, marked in back-office as the App Store and Google Play review accounts, MAY sign in with a reusable
    six-digit code, only while back-office's review access is on and before its end date (at most 30 days ahead). The
    code is checked in the same platform-owned challenge as every code, limited per account on the server, never stored
    or logged readable (a keyed digest), shown once when set; every use is recorded; replacing it, unmarking the account
    or the end of review access ends it and the account's sessions. A review driver is given only demo work. No other
    account, audience or pool gains anything.
  - Real-world identifiers: four plus-addresses on the approved customer-facing mailbox are approved for those review
    accounts only - hello+review-apple@, hello+review-google@ (customers), hello+driver-apple@, hello+driver-google@
    (drivers), all @effyshopping.com - and are not a licence for any other address.
Guards: `review-addresses.guard.test.ts` (the four addresses only where allowed, no other `hello+` address);
`review.guard.test.ts` (one writer of the grant; the review predicates in every business reader).

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ⚠ CLAUDE.md (Auth; Prohibited values) - one line each, by 129's tasks.

PREVIOUS REPORT
===============
Version change: 4.2.0 → 4.3.0
Bump rationale: MINOR - one content-only exception widened to a second kind of staff content; nothing removed, every
existing plan stands. Proposed by feature 126's plan (research R3) and directed by the operator on 2026-12-02 ("separate this
section from back office promotions ... user can give texts, color, image or svg").

What changed in the text:
  - Principle V, the content-only exception (v3.6.0): a **Home hero slide** - the poster at the top of the customer Home,
    written by staff in back-office - may have ANY background colour, like a promotion skin. The same limits hold: the
    words on it are chosen and held to WCAG AA (4.5:1) **on the server** by one shared rule (`heroInk`, `@effy/shared-types`);
    a colour on which neither white nor dark words reach it is refused; the colour applies only inside the poster, never to
    navigation, forms or any control outside it; flat fills only.
Guards: none new; `home-hero.test.ts` holds `heroInk`, and the admin service refuses an unreadable colour.

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ⚠ CLAUDE.md (Design system) - updated by 126's T001.

PREVIOUS REPORT
===============
Version change: 4.1.0 → 4.2.0
Bump rationale: MINOR - one design rule removed; nothing else changes. Directed by the operator on 2026-11-30
("no red rule no need now. remove the rule and use red in necessary places"), answering a question about the driver app.

What changed in the text:
  - Principle V: "No red in the UI" is removed. A problem is the theme's destructive token (rose), which the consoles
    and the website already used (operator, 2026-10-25) while this file still said otherwise. The driver app now uses it too
    (`EffyRoles.problem` / `problemMuted` / `problemFill`); the customer app may, and has not been changed.
Guards: `scripts/driver-guard.sh` no longer refuses a problem hue; it refuses a raw one.

PREVIOUS REPORT
===============
Version change: 4.0.0 → 4.1.0
Bump rationale: MINOR - one bounded credential added for one audience, and a third gateway named. No
principle is removed; every existing plan stands. Proposed by feature 124's plan and approved by the
operator on 2026-11-30.

Trigger: feature 124-shared-driver-phones. (1) Effy's phones are shared at the hub, and an email code at every
pickup is too slow; the operator asked for profile + PIN sign-in (2026-11-30). (2) The staff gateway holds 258 of
300 routes, and 119 recorded that the next feature adding staff routes must first amend for a third gateway.

What changed in the text:
  - Principle IV: the driver audience MAY also sign in with a personal six-digit PIN, ONLY on a phone Effy has
    registered (the phone proves itself with a key that never leaves it), with server-side attempt limits per
    driver and per phone, never stored readable. The email one-time code stays the root: it sets up and resets a
    PIN, and is the only credential anywhere else. Shop and back-office are unchanged: email code only.
  - Principle III: THREE HTTP gateways - shared, staff, and the catalogue gateway (back-office only, the
    catalogue and back-office stock routes). Both back-office gateways carry only the back-office authorizer.
    A fourth needs an amendment.

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ⚠ CLAUDE.md (Auth; Platform shape), docs/api/path-assignment.md, infra/envs/README.md - updated by 124's tasks.

--- previous report ---
Version change: 3.6.0 → 4.0.0
Bump rationale: MAJOR - Principle V's "one palette, one file - per identity" (two identities) is redefined
as ONE identity for every surface; the console identity's values are replaced.

Trigger: on 2026-10-25 the operator asked for one theme for all web and mobile apps, using the customer
website and app's colours, with every colour a Tailwind / shadcn palette value.

What changed in the text:
  - Principle V: "One palette, one file - per identity" and "The storefront identity" become "One palette,
    one file (v4.0.0)": one tokens.css for every surface; Tailwind palette values only; blue-700 is the
    action colour, green-700 the brand; no red in the UI, the promo palette the one exception.
  - Principle V: the shop-app mobile bullet is replaced by "Mobile reads the same file" (default radius 8).
  - Principle V: the General Sans fallback note is removed (the font is gone).

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ✅ CLAUDE.md (Design system section) and packages/design-system/README.md - updated.

--- previous report ---
Version change: 3.5.0 → 3.6.0
Bump rationale: MINOR - a bounded exception added to Principle V; no principle removed, no plan invalidated.

Trigger: feature 095-promotion-skins. On 2026-10-21 the operator asked for full customisation of promotion
skins with any colour, readability checked (clarified in the spec).

What changed in the text:
  - Principle V: a second standing exception, beside the third-party sign-in mark: promotion skins are
    CONTENT. Their colours are data chosen by staff, held to WCAG AA by `skinContrast` on the server, and
    apply only inside the skin's own frame.

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ⚠ CLAUDE.md (Design system section) - updated by 095.

--- previous report ---
Version change: 3.4.0 → 3.5.0
Bump rationale: MINOR - a surface moves between the platform's two existing identities; no principle
added or removed, no plan invalidated.

Trigger: feature 092-driver-mobile-redesign. On 2026-10-16 the operator chose the redesign canvas
("Effy Driver Mobile Redesign", committed in docs/reference-screens/Effy Driver Mobile v2/) over the
redesign brief's colours: the DRIVER mobile app now wears the storefront identity, as the customer
mobile app did in 087 - Effy blue for actions, Effy green for done, a problem is black with an icon
(no red, no orange), Geist, Lucide, light and dark.

What changed in the text:
  - Principle V, "The storefront identity": it covers the customer website, the customer mobile app AND
    the driver mobile app. The driver app reads the storefront file (both blocks) through the mobile
    theme generator. The console identity now covers the shop console, back-office and the shop mobile app.
  - Principle V: "Dark mode is REQUIRED" now names the driver mobile app beside the customer mobile app.
  - Principle V: "Mobile takes the accent and the ground, not the hues" now names the shop app only.
  - The storefront's card rule ("cards ARE the pattern") is for the customer surfaces; the driver app
    follows its canvas: lists, sections and detail rows, one hero card on Today.

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ⚠ CLAUDE.md (Design system section) - updated by 092 when the driver theme moves.

--- previous report ---
Version change: 3.3.0 → 3.4.0
Bump rationale: MINOR - guidance materially expanded; nothing removed, no plan invalidated.

Trigger: feature 087-customer-mobile-redesign. On 2026-10-15 the operator directed that the customer
MOBILE app support both light and dark appearances (it had become light-only by adopting the storefront
identity in 087). The customer website stays light only.

What changed in the text:
  - Principle V, "The storefront identity": the storefront file now also carries a `.dark` block - the
    MOBILE app's dark appearance (same five values: zinc on near-black, blue and green lifted, AA on
    every pair, held by check-storefront-tokens.mjs). The website ignores it (no dark class, no `dark:`
    variant, no colour-scheme query in the file).
  - Principle V: "Dark mode is REQUIRED on every surface of the console identity" now reads: required on
    the console identity AND on the customer mobile app (Match my phone / Light / Dark); the customer
    website is light only.

Templates and documents:
  ✅ .specify/templates/* - unchanged.
  ✅ CLAUDE.md (Design system section) - corrected by 087.

--- previous report ---
Version change: 3.2.0 → 3.3.0
Bump rationale: MINOR - guidance materially expanded. No principle is removed, and no existing plan
                is invalidated: the consoles and the mobile apps keep the identity and every rule
                they had.

Trigger: feature 084-customer-storefront-redesign. On 2026-10-12 the operator adopted a new design
(docs/reference-screens/Effy Design System, Effy Storefront Redesign) for the customer website and
directed that its colours, typeface, wordmark and component shapes replace the storefront's old
look completely - for the customer website now, the customer mobile app later, and NOT for the
shop console, back-office, or the driver and shop apps. Principle V said one palette in one file
drives every surface, dark mode is required everywhere, cards are never shadowed and card layouts
are avoided. The adopted design differs on each point (084 plan, Complexity Tracking).

What changed in the text:
  - Principle V gains "The storefront identity": the customer-facing surfaces carry their own
    identity, declared ONCE in the design-system package beside the console identity. It is a
    different palette, not a restatement of the platform one.
  - Principle V: the "one palette, one file" rule now reads one file PER IDENTITY, both inside the
    design-system package; a surface-local token layer is still prohibited.
  - Principle V: dark mode is required on the consoles and the mobile apps; the storefront is
    light only.
  - Principle V: on the storefront, cards carry the hairline shadow and card layouts are permitted;
    the no-card doctrine continues to bind the consoles.
  - Quality Gates: the colour gate names both token sets and their guards.

Templates and documents:
  ✅ .specify/templates/* - unchanged; none names a palette.
  ⚠ CLAUDE.md (Design system section), packages/design-system/README.md - corrected by 084 (T075).
  ✅ specs 004–083 - history, not edited.

Follow-up TODOs: customer-mobile adopts the storefront identity in a later feature (084 research D14).
  ✅ CLOSED by 087-customer-mobile-redesign (2026-10-14): the customer mobile app's theme is generated
  from storefront/tokens.css (light only). A history note only - no principle text changed, no bump.

--- previous report ---
Version change: 3.1.0 → 3.2.0
Bump rationale: MINOR - guidance materially expanded. No principle is removed or redefined, and no
                existing plan is invalidated: every service stays where its plan put it.

Trigger: feature 075-staff-gateway. On 2026-10-08 a deployment was refused: the shared HTTP gateway
held 300 of 300 routes and 300 of 300 integrations, and the integration limit is one the provider
does not raise (075 research F1). Principle III said every server behaviour runs "behind the shared
HTTP gateway". The operator decided (2026-10-08) to give back-office its own gateway; this is the
amendment that sentence required (075 research R7, plan Complexity Tracking).

What changed in the text:
  - Principle III: the backend is still ONE - one runtime, under `apis/edge-api/` - but it is
    reached through TWO HTTP gateways: the shared gateway (customer, shop, driver, public) and the
    staff gateway (back-office only). A gateway is a managed, pay-per-request entry point, not
    compute; the always-on prohibition is untouched.
  - Principle III gains two rules: a plan MUST state which gateway a new service attaches to, and a
    THIRD gateway requires amending this constitution first.
  - Principle III: a service that serves two audiences on two gateways is two deployable stacks
    from one source, never one rule written twice.
  - Technology Standards gains "API entry points".

Templates and documents:
  ✅ .specify/templates/* - unchanged; none names a gateway.
  ⚠ CLAUDE.md, ARCHITECTURE.md, docs/api/shared-gateway.md, docs/api/path-assignment.md,
     infra/envs/README.md - corrected by 075 (its T039–T041).
  ✅ specs 004–074 - history, not edited.

Follow-up TODOs: none.

--- previous report ---
Version change: 3.0.1 → 3.1.0
Bump rationale: MINOR - guidance materially expanded and one locked standard ADDED. No principle is
                removed or redefined, and no existing plan is invalidated.

Trigger: feature 071-live-updates. The operator decided (2026-10-05) that every surface learns of a
change over a standing connection instead of re-reading on a timer, and chose AWS AppSync Events as
the channel. Principle III named "a persistent-connection server" among the things a plan may not
introduce without an amendment; this is that amendment (071 research R15, plan Complexity Tracking).

What changed in the text:
  - Principle III gains one bullet: a MANAGED, pay-per-use connection service that incurs nothing
    while idle is permitted, because none of the platform's own compute holds the connection. The
    prohibition on always-on compute of our own is unchanged and is restated beside it.
  - Technology Standards gains "Live channel: AWS AppSync Events", with the two rules that keep it
    from becoming a second way to move data: an update carries no business information, and
    clients never publish.

Templates and documents:
  ✅ .specify/templates/* - unchanged; none names a channel or a connection model.
  ✅ CLAUDE.md, AGENTS.md - the single-backend paragraphs name the permitted managed channel.
  ⚠ ARCHITECTURE.md, docs/api/path-assignment.md, README.md - corrected when 071 ships (its T052),
     not before: until then they describe what is deployed.

Follow-up TODOs: none.

--- previous report ---
Version change: 3.0.0 → 3.0.1
Bump rationale: PATCH - clarification only. No principle is added, removed or redefined.

Trigger: feature 070's cut-over completed on 2026-10-05. The always-on backend that v3.0.0 named as
"being retired" is retired: its routes are served by the serverless backend, its infrastructure is
destroyed and its source is deleted from the repository.

What changed in the text:
  - Principle III gains one sentence stating WHERE backend code is written (`apis/edge-api/`), so
    the rule names its location as well as its shape. v3.0.0 already required every plan to state
    its service and already forbade always-on compute; this makes the first of those impossible to
    read as optional.
  - The v3.0.0 report's caveat - "apis/core-api and its infrastructure still exist and still serve
    until 070's cut-over" - no longer describes the repository. It is left in that report as the
    record of the interval it described.

Templates and documents:
  ✅ .specify/templates/* - unchanged; none names a backend path.
  ✅ CLAUDE.md, AGENTS.md, README.md, ARCHITECTURE.md, docs/api/path-assignment.md - describe one
     backend and say where new endpoints go.
  ✅ docs/archive/core-api.md - NEW. The retired service's technology, structure and architecture,
     and the commits its code can be recovered from. Reference only; not a pattern for new work.

Follow-up TODOs: none.

--- previous report ---
Version change: 2.0.0 → 3.0.0
Bump rationale: MAJOR - Principle III is REDEFINED and a locked technology is REMOVED. v2.0.0
                required every plan to justify its feature against TWO backend paths and forbade
                latency-sensitive customer traffic on the serverless one. v3.0.0 has ONE backend, so
                every plan justified as "hot path" is justified against a rule that no longer
                exists. Under the versioning policy that is a principle "redefined in a way that
                invalidates existing plans" - MAJOR.

Trigger: feature 070-retire-core-api. The operator decided (spec Clarifications, 2026-10-04) to
move every capability of the always-on Go backend onto the serverless TypeScript backend and
destroy the container service and load balancer, for cost. The plan's Constitution Check failed
v2.0.0 on three counts - Principle III, the locked "Hot path: Go" standard, and Principle VII -
and the repository's method is to change the law before the code. No 070 code task may start
before this amendment (specs/070-retire-core-api/tasks.md T002).

Two findings behind the change, recorded so the reversal is not read as taste:
  (1) The latency premise was a laptop measurement. The "~135 ms per database round trip" that
      justified keeping shopper traffic off serverless was measured from a LOCAL core-api to the
      Sydney database (FEATURE-HISTORY.md, 028). It is not an in-region figure
      (specs/070-retire-core-api/research.md R1).
  (2) Principle VII described infrastructure that was never built. No Prometheus or Grafana stack
      exists (infra/observability/README.md); four alert rule files were written against it and
      have never paged anyone. The principle is restated as what exists and what 070 makes live.

Modified in this amendment:
  - Principle III: "Dual-Path Backend Discipline" → "Single Serverless Backend". All server
    behaviour runs on serverless TypeScript; services split by audience and domain; a plan states
    which service it extends; no always-on compute without an amendment.
  - Principle VI → last bullet: "both backends publish" → one backend publishes one envelope.
  - Principle VII → first bullet: Prometheus metrics + Grafana dashboards → structured logs,
    CloudWatch metrics (embedded metric format) and CloudWatch alarms to the operator's approved
    operational mailbox.
  - Technology Standards → "Hot path: Go 1.25; Gin; pgx/v5" REMOVED. "Cold path" renamed "Backend"
    and gains the raw-SQL / no-ORM clause the removed line carried. Metrics line rewritten.
    Closing example "move the hot path off Go" → "reintroduce a second backend runtime".
  - Quality Gates → "path justification per Principle III" → "service placement per Principle III".

Unchanged and restated so they are not read as dropped:
  - Raw SQL, no ORM, Goose migrations, PostgreSQL 16.
  - Principles I, II, IV and V, the Real-World Identifiers section and every design-system gate.
  - The layered three-slice architecture, explicit wiring and idempotent consumers of Principle VI.
  - No PII in telemetry; low-cardinality dimensions; push through the notifications path.

Dependent updates in THIS change:
  ✅ .specify/memory/constitution.md - Principles III, VI, VII; Technology Standards; Quality Gates;
     version line; history.
  ✅ .specify/templates/{plan,spec,tasks}-template.md - verified: none names a backend path, a
     language or a metrics stack. The Constitution Check cites principles by number, so no edit.
  ⚠ ARCHITECTURE.md, platform-brief.md, docs/api/path-assignment.md, docs/api/error-envelope.md,
     docs/api/versioning-policy.md, CLAUDE.md - still describe two backends. Corrected by
     070 tasks T003 and T004, in the same feature.
  ⚠ apis/edge-api/customer/serverless.yml and package.json carry a "routing law" comment citing
     the old Principle III. Removed by 070 task T087.
  ⚠ apis/core-api and its infrastructure still exist and still serve until 070's cut-over. Between
     this amendment and that teardown the code is AHEAD of nothing and BEHIND the law, deliberately:
     the always-on backend is a component being retired, not one being sanctioned.
  ⚠ Every plan from 004 to 069 that records "hot path" / "cold path" under Principle III is
     HISTORY, not live law. They are deliberately NOT rewritten. This report supersedes them.

Follow-up TODOs: none.

--- previous report ---
Version change: 1.13.0 → 2.0.0
Bump rationale: MAJOR - Principle V's colour doctrine is REDEFINED, not extended. Three rules that
                existing plans were justified against are REMOVED outright:
                  (1) "The brand is MONOCHROME … there is NO brand hue" - now one brand hue, cobalt.
                  (2) "The accent INVERTS between appearances" - the hue LIFTS instead; inverting
                      existed only because a NEUTRAL accent cannot read against both grounds, and
                      that premise is gone with the ramp that created it.
                  (3) "Exactly TWO semantic colours … No third hue may be introduced as a UI colour"
                      - now four state semantics plus three bounded non-brand hues.
                Features 026 and 041 built to rules that no longer hold, and 057's shop-scoped token
                layer is now prohibited outright. Under the versioning policy that is a principle
                "redefined in a way that invalidates existing plans" - MAJOR. (v1.11.0 changed accent
                VALUES inside a stable frame and was correctly MINOR; this changes the frame.)

Trigger: feature 060-driver-mobile-ui builds the driver app on the LIVE cobalt token set - which the
constitution as written FORBADE. The platform adopted the "Effy Shop Console" appearance identity
platform-wide on operator direction (design project 951bb710, theme-adoption-prompt.md) and the
working record in CLAUDE.md has reflected it since 2026-09-17, but the constitution was never
amended. Law and practice had been in direct contradiction for three days across four features.

Modified in this amendment:
  - Principle V → the entire colour doctrine. Cobalt #1d4ed8 light / #60a5fa dark as the ONE action
    colour, with --brand and --primary resolving to one value per appearance; the hue lifts rather
    than inverts; the neutral ramp is demoted from accent-carrier to GROUND (near-black #151515 /
    rail #111111 / border #2a2a2a, no blue tint in any neutral); three bounded NON-INTERACTIVE hues
    (--accent2 attention-only, --violet and --teal data-viz + avatar tints); four state semantics
    each on a -soft tint, with --success and --warning keeping NO -foreground pair; a four-step
    radius scale (4/6/8/10) with pills named as a shape rather than a step; no gradients, flat fills,
    cards bordered never shadowed; Geist / Geist Mono with General Sans retained as a FALLBACK face.
  - Principle V → WCAG AA restated as zero-exemption AND as outranking the source design, with the
    ONE deliberate carve-out named: borders are hairlines and are not contrast-tested. Focus rings
    are explicitly NOT exempt (3:1, WCAG 1.4.11).
  - Principle V → NEW prohibition: a surface MUST NOT carry a scoped token layer restating the
    platform palette (the shape 057 shipped and this amendment reverses).
  - Principle V → the monochrome ramp with its inverting accent and two-colour bound joins Emerald
    and Jade as RETIRED. ⚠ A retired hex named in a COMMENT is still a sweep hit.
  - Quality Gates → the colour gate rewritten around the token set, and check-token-usage.mjs named
    with the reason it exists (an unknown colour utility emits NO CSS rule, so the element renders as
    nothing with no error anywhere).

Narrowed in this amendment:
  - v1.13.0's bounded data-visualisation exception is narrowed to NOTHING. --chart-1..5 still exist
    but are now ALIASES of the already-permitted palette (brand · violet · teal · accent2 ·
    brand-mid), so a chart introduces no hue the UI does not already have. The exception is retained
    as a statement of fact rather than a licence.

Unchanged and restated so they are not read as dropped:
  - The third-party sign-in mark (Google) remains the one asset-only colour exception.
  - Dark mode required and user-selectable; native feel (HIG / Material); fat-finger targets and
    micro-animations as requirements; the Uber Eats + eBay reference doctrine; the no-card-layouts
    rule with its recorded-justification escape clause.

Dependent updates in THIS change:
  ✅ .specify/memory/constitution.md - Principle V, Quality Gates, version line, history.
  ✅ .specify/templates/{plan,spec,tasks}-template.md - verified: carry NO colour references, so no
     edit is required. The Constitution Check gate cites Principle V by name, not by value.
  ✅ ARCHITECTURE.md - verified: carries no colour references.
  ✅ CLAUDE.md § Design system - ALREADY correct (records the platform-wide adoption, the two forced
     deviations, the two new guards); it was ahead of the constitution, which is the defect this
     amendment closes.
  ⚠ packages/design-system/src/tokens.css - already the live SSOT this amendment describes; the
     values were read FROM it, not written TO it. No change.
  ⚠ Features 026, 041 and 057 record monochrome justifications that are now void. They are HISTORY,
     not live law; they are deliberately NOT rewritten. This report is the pointer that supersedes
     them.

--- previous report ---
Version change: 1.12.0 → 1.13.0
Bump rationale: MINOR - Principle V (Native-Feel, Consistent Design) gains ONE bounded exception to
                the "no third hue" rule: a categorical DATA-VISUALISATION palette (--chart-1..5) is
                permitted in the design-system tokens, for charts only. No principle is removed or
                redefined and no committed plan is invalidated (so not MAJOR); it materially expands
                Principle V's guidance rather than merely clarifying it (so not PATCH).

Added in this amendment (operator directive, feature 041-monochrome-console-redesign, 2026-08-08):
  - Principle V → the "exactly TWO semantic colours / no third hue" bullet gains a sub-clause: a
    bounded categorical chart palette (--chart-1..5, both appearances) MAY exist in the design-system
    SSOT for DATA-VISUALISATION ONLY. It is never a UI accent, fill, border, or text colour; it is
    not surfaced to the mobile Compose themes; and no chart token may acquire a -foreground pair
    (mechanically enforced by scripts/check-tokens.mjs). The monochrome ramp still carries every UI
    accent role, the accent still inverts by appearance, and the WCAG AA (zero-exemption) and
    retired-hue invariants are UNCHANGED.
  - The internal operator consoles (shop-web, back-office) adopt the shadcn "dashboard" layout - a
    permitted application of the EXISTING "No card layouts" escape clause (a card/summary layout where
    it is the demonstrably-right pattern and the justification is recorded in the plan). This is not a
    new rule; the justification lives in specs/041-monochrome-console-redesign/plan.md.
  - Quality Gates: a colour outside the monochrome ramp, the two semantic states, and the bounded
    chart palette MUST NOT appear in the design-system tokens or in live UI (enforced by
    check-tokens.mjs + the retired-hue sweeps).

Trigger: feature 041 adopts an operator-supplied appearance identity that includes a colored chart
palette for the console dashboards. Adopting it verbatim would introduce hues beyond the two semantic
states; this amendment bounds those hues to data-visualisation so the monochrome UI identity is
preserved everywhere a person reads the interface, while charts may use categorical colour.

Dependent updates in THIS change:
  ✅ packages/design-system/src/tokens.css - header comment + --chart-1..5 added (feature 041).
  ✅ packages/design-system/scripts/check-tokens.mjs - chart-token coverage + ring UI-bar fix.
  ✅ CLAUDE.md § Design system - updated to note the bounded chart palette (feature 041 T035).

--- previous report ---
Version change: 1.11.1 → 1.12.0
Bump rationale: MINOR - a new section is added ("Real-World Identifiers"), plus one new Quality
                Gate bullet. No existing principle is removed or redefined, and no committed plan is
                invalidated, so it is not MAJOR; it adds a rule rather than clarifying one, so it is
                not PATCH.

Added in this amendment (operator directive, 2026-08-06):
  - NEW SECTION "Real-World Identifiers (NON-NEGOTIABLE)" - identifiers that reach a person or
    organisation outside the repo MUST be operator-supplied, never inferred from session metadata or
    the environment; where unknown, configuration MUST fail loudly rather than carry a guess;
    `techsupport+claudeone@phantm.com` is prohibited outright; and two mailboxes are APPROVED for
    platform use (workspace-admin@ operational, hello@ customer-facing) so a feature needing one does
    not have to guess.
  - Quality Gates: a feature MUST NOT merge with an operator-unsupplied real-world identifier in its
    configuration, fixtures or documentation.

Trigger: during 037-platform-email-delivery, that address was read out of session context and
written into infra/envs/dev/dev.tfvars as the CloudWatch alarm endpoint. The apply created a live
SNS email subscription and AWS mailed a confirmation request to it. Every automated gate passed -
typecheck, tests, terraform validate - because the defect was one of AUTHORITY, not correctness.
Mechanically enforced by a validation block on `alert_email` in infra/envs/dev/variables.tf, and
recorded in CLAUDE.md.

--- previous report ---
Version change: 1.11.0 → 1.11.1
Bump rationale: PATCH - Principle IV's credential wording is CLARIFIED, not changed in substance.
                The phrase "strictly passwordless EMAIL_OTP" named the credential a shopper or
                operator uses, but `EMAIL_OTP` is also the literal name of one AWS Cognito
                sign-in factor. Feature 035-six-digit-otp replaces that factor with a
                platform-owned custom challenge - because the managed factor's code length is
                EIGHT digits and is not configurable by any setting on any object, while every
                other code the platform sends is six.
                Under the literal reading the platform would become non-conforming the moment it
                shipped; under the substantive reading nothing changes at all. The principle is
                about CREDENTIALS and ISOLATION, and both are untouched: four pools, per-pool
                validation, pinned issuers, no auth proxy, cross-pool rejection, and the same
                credential routes per audience. A Cognito challenge trigger is not an auth proxy -
                it is Cognito invoking our code inside its own flow, in the same pool, for the
                same audience.
                Not MINOR: no principle is added and no guidance is materially expanded. One
                sentence of obligation IS added, but it constrains a capability the principle
                already permitted rather than granting a new one - where the platform issues the
                code itself, it must own expiry, single-use and rate limiting, and must not log
                the code.
                Not MAJOR: no principle removed or redefined; no committed plan invalidated.
                Operator decision (2026-08-03), feature 035-six-digit-otp.

Modified in this amendment (feature 035-six-digit-otp):
  - Principle IV → "strictly passwordless EMAIL_OTP" becomes "strictly passwordless email one-time
    code", with a sub-bullet stating that the phrase names the credential and not a vendor
    mechanism, and listing the controls a self-issued code MUST carry.
  - Principle IV → the customer audience's "email OTP" likewise reads "email one-time code".

Dependent updates in THIS change:
  ⏳ CLAUDE.md § Auth - still says "strictly passwordless EMAIL_OTP" (035 T117).
  ⏳ ARCHITECTURE.md, packages/web-kit (package.json, index.ts, auth/otp.ts, runtime/amplify.ts),
     infra/modules/cognito-user-pool/{main.tf,variables.tf} - same phrase (035 T117).
  ✅ scripts/verify-pool-credentials.sh - extended to assert the new flow state per pool (035 T047).
  ⏳ docs/audiences/*.md - credential rows (035 T120).

Unchanged: Principles I, II, III, V, VI, VII (bodies + rationale); the SUBSTANCE of Principle IV's
           isolation model and its per-audience credential split; Governance; Technology Standards;
           Quality Gates.

Follow-up TODOs: none.

--- prior amendment (retained for history) ---
Version change: 1.10.0 → 1.11.0
Bump rationale: MINOR - Principle V (Native-Feel, Consistent Design): the brand constant is replaced.
                The single accent changes from Effy Emerald #065f46 (+ terracotta #d0735a) to a
                MONOCHROME ten-step neutral ramp (#1A1A1A … #FFFFFF) in which there is NO brand hue,
                and the typeface changes from Nunito Sans to General Sans.
                Two rules are stated that the previous brand never needed:
                (1) the accent INVERTS between appearances - near-black on light, near-white on dark.
                    A hue reads against both grounds; a neutral one does not, so a single accent value
                    would be invisible in one mode.
                (2) the palette is BOUNDED at exactly two semantic colours (error #e01010, success
                    #0C9409). Without a bound, "monochrome" erodes one status colour at a time.
                Not MAJOR: no principle is added or removed; every surface still consumes the one
                design-system package and only the brand VALUES change. Prior surfaces are rebranded by
                feature 026, not left non-compliant.
                Operator decision (2026-07-29), feature 026-monochrome-design-language: a deliberately
                chosen monochrome commerce design language, applied identically to all six surfaces.

Modified in this amendment (operator-directed, feature 026-monochrome-design-language):
  - Principle V (Native-Feel, Consistent Design) → the brand-color bullet: Effy Emerald #065f46 +
    terracotta #d0735a replaced by the neutral ramp with an inverting accent; two bounded semantic
    colours named; Nunito Sans → General Sans; Effy Emerald recorded as RETIRED alongside Jade.

Dependent updates in THIS change:
  ⏳ packages/design-system/src/tokens.css + package.json - feature 026 tasks T014/T014a/T015/T017.
  ⏳ packages/brand - colourway axis becomes POLARITY, not hue (026 T033–T035); the 024 marks
     separated customer from shop by hue, which collapses under a hueless identity.
  ⏳ CLAUDE.md § Design system - still states Effy Emerald + Nunito Sans.
  ✅ scripts/check-no-emerald.sh - written and proved (026 T006–T009); sweeps the retired values,
     including the .mjs and .xml files check-no-jade.sh cannot see.
  ⏳ Historical notes in CLAUDE.md (features 005 / 017 / 024) are retained as history, not rewritten.

Unchanged: Principles I, II, III, IV, VI, VII (bodies + rationale); Governance; Technology Standards;
           Quality Gates; the rest of Principle V (design-system single-source, dark mode REQUIRED and
           user-selectable, native feel, TOUCH TARGETS, micro-animations, reference-platform + no-card
           doctrines) - all still binding and unedited.

Follow-up TODOs: none.

--- prior amendment (retained for history) ---
Version change: 1.9.0 → 1.10.0
Bump rationale: MINOR - Principle V (Native-Feel, Consistent Design): the brand constant is replaced.
                The single accent changes from Jade #0FB57E (fill #047857) to Effy Emerald -
                accent #065f46 (emerald-800), white label both modes - with a terracotta
                accent #d0735a over neutral-scale surfaces, and the design-system SSOT now additionally carries the Nunito Sans typeface,
                a spacing scale, and a radius scale. Dark mode remains REQUIRED and becomes
                user-selectable (Light / Dark / Follow-System) on every surface.
                Not MAJOR: no principle is removed and no committed plan's STRUCTURE is invalidated - every
                surface still consumes the one design-system package; only the brand VALUES change. Prior
                surfaces are rebranded by feature 017, not left non-compliant.
                Operator decision (2026-07-17), feature 017-platform-theme-tokens: a richer, more
                professional multi-role palette supplied as design tokens, applied identically to all web
                and mobile surfaces, with a runtime appearance switcher.

Modified in this amendment (operator-directed, feature 017-platform-theme-tokens):
  - Principle V (Native-Feel, Consistent Design) → the brand-color bullet: Jade #0FB57E / fill #047857
    replaced by Effy Emerald #065f46 (emerald-800, white label) + terracotta #d0735a over neutral
    surfaces; a note added that the Nunito Sans
    typeface + spacing + radius scales are part of the design-system SSOT; dark mode is now user-selectable.

Dependent updates in THIS change:
  ✅ CLAUDE.md - § Design system + the /constitution order-of-operations note rebranded (Jade → Forest).
  ✅ packages/design-system/src/tokens.css + package.json - the brand SSOT rewritten to the new palette.
  ✅ specs/017-platform-theme-tokens/* - spec/plan/tasks carry the amendment as FR-016 / research R9.
  ⏳ Historical D2 notes in CLAUDE.md (feature 005) are retained as history, not rewritten.

Unchanged: Principles I, II, III, IV, VI, VII (bodies + rationale); Governance; Technology Standards;
           Quality Gates; the rest of Principle V (design-system single-source, dark mode REQUIRED,
           native feel, touch targets, micro-animations, reference-platform + no-card doctrines).

Follow-up TODOs: none.

--- prior amendment (retained for history) ---
Version change: 1.8.0 → 1.9.0
Bump rationale: MINOR - Principle V (Native-Feel, Consistent Design) gains two platform-wide design
                doctrines that were previously unwritten:
                (1) a REFERENCE-PLATFORM doctrine - Effy is "Uber Eats + eBay, food-first"; feature
                    business logic, data models, entities, and UI SHOULD be modelled on how those
                    production platforms solve the same problem, adapted to Effy's single-brand,
                    hidden-fulfillment model, favouring the industry-standard pattern over a bespoke one,
                    with food and food-related products prioritised.
                (2) a NO-CARD-LAYOUT doctrine - card-style containers and metric/summary cards MUST NOT
                    be used to lay out content unless a card is demonstrably the right pattern for that
                    content and no better layout exists, in which case the plan MUST record the
                    justification. Prefer tables, lists, sectioned pages, tabs, and detail rows.
                Not MAJOR: no existing principle is removed or redefined in a way that invalidates a
                committed plan; this is additive guidance under an existing principle. Surfaces already
                built predate the doctrines and are not retroactively out of compliance, though the
                no-card rule SHOULD guide their future changes.
                Operator decision (2026-07-15), raised while specifying 016-shop-product-catalog, where
                both rules first bite: a rich product entity modelled on eBay item-specifics + Uber Eats
                menus, and a product-details page the operator required to be sectioned/tabbed, never
                carded, with no metric cards at the top of pages.

Modified in this amendment (operator-directed, feature 016-shop-product-catalog):
  - Principle V (Native-Feel, Consistent Design) → two bullets added: the reference-platform doctrine
    and the no-card-layout doctrine.

Dependent updates in THIS change:
  ✅ CLAUDE.md - a "Design reference & layout doctrine" note added under § Design system (elaboration,
     not override) so day-to-day agent guidance carries both rules.
  ✅ specs/016-shop-product-catalog/spec.md - already carries both as DOCTRINE-1 / DOCTRINE-2; the
     spec's "SHOULD be promoted" note is now satisfied.
  ✅ .specify/templates/{plan,spec,tasks}-template.md - Constitution Check defers to Principle V
     dynamically; no structural edit needed.

Unchanged: Principles I, II, III, IV, VI, VII (bodies + rationale); Governance; all Technology
           Standards; Quality Gates; the rest of Principle V (design-system single-source, Jade tokens,
           dark mode, native feel, touch targets, micro-animations).

Follow-up TODOs: none.

--- prior amendment (retained for history) ---
Version change: 1.7.0 → 1.8.0
Bump rationale: MINOR - Principle VI's mobile presentation standard is changed from the strict
                State/Intent/Effect (MVI-style) "state machine via a ViewModel base" to plain,
                method-based MVVM: a ViewModel exposing immutable, observable UI state that the View
                renders, with user actions invoking ViewModel functions (state flows down, events flow
                up). This resolves a long-standing internal inconsistency - the constitution already
                LABELLED the standard "MVVM" (v1.1.0, "was MVI") but continued to DESCRIBE MVI mechanics
                (typed Intents, one-off Effects, a reducer, a BaseViewModel state machine).
                Operator decision (2026-07-15), after building 013-customer-mobile-foundation: the
                platform's first mobile surface shipped classic MVVM, and the platform standardises on
                that as the simpler, Compose-idiomatic pattern across its three mobile apps.
                Not MAJOR: no principle is removed, and the unidirectional / immutable-observable-state
                discipline is retained - only the typed-Intent + one-off-Effect + reducer mechanics are
                dropped.
Dependent updates in THIS change:
  ✅ ARCHITECTURE.md § Mobile apps - the State/Intent/Effect sketch + BaseViewModel base rewritten to
     method-based MVVM (it is the binding elaboration of Principle VI).
  ✅ CLAUDE.md - the "immutable State + typed Intents + one-off Effects" phrasing corrected to MVVM.
  ✅ apps/customer-mobile - the unused `BaseViewModel<State,Intent,Effect>` MVI base class deleted.
  ✅ specs/013-customer-mobile-foundation - plan/research/tasks/data-model MVI references reconciled.

--- prior amendment (retained for history) ---
Version change: 1.6.0 → 1.7.0
Bump rationale: MINOR - Principle IV's credential rule is materially expanded. Until now the
                principle said "All four pools use passwordless EMAIL_OTP - there are no passwords
                anywhere on the platform." That sentence is now FALSE as a description of the
                platform we are building: the customer audience (011-customer-storefront-web) is a
                self-registering member of the PUBLIC, and gets three credential routes -
                email+password, email OTP, and Google federated sign-in.
                Not PATCH: it changes what conforming code must do. A password policy, an account-
                recovery flow, a Cognito hosted domain, a Google identity provider, and a pre-sign-up
                account-linking trigger all become permitted (indeed required) on the customer pool
                where they were previously forbidden outright.
                Not MAJOR: no principle is removed or redefined in a way that invalidates an existing
                plan. Every prior slice (001, 005, 006, 007, 009) targets the driver/shop/admin
                audiences, whose rule is UNCHANGED and re-affirmed: strictly passwordless EMAIL_OTP,
                strictly admin-provisioned, no self-signup. Four-pool isolation, per-pool validation,
                the pinned issuer, the no-auth-proxy rule, the cross-pool rejection rule, and the
                claim-as-origin / record-as-authority distinction are all untouched in substance.

Modified in this amendment (operator-directed, feature 011-customer-storefront-web):
  - Principle IV (Auth Isolation) → the blanket "all four pools use passwordless EMAIL_OTP / there
    are no passwords anywhere" is replaced by a per-audience credential rule:
      * CUSTOMER  - MAY offer email+password, email OTP, and federated (Google) sign-in; OPEN
                    self-registration. Federated identities MUST be linked into the native profile
                    so one person is one identity (one `sub`), and linking MUST require a
                    provider-asserted VERIFIED email - linking on an unverified email is an
                    account-takeover primitive, not a convenience.
      * DRIVER / SHOP / ADMIN - remain STRICTLY passwordless EMAIL_OTP and admin-provisioned.
    The "no passwords" guarantee therefore narrows from "the platform" to "the platform's INTERNAL
    audiences", and is stated as such rather than quietly dropped.

Why now: the customer is the first audience the platform does not employ. A provisioned employee and
         a self-registering shopper have different threat models and different expectations; the
         security stance that is right for staff (no password to steal, no reset flow to attack)
         should not be traded away platform-wide in order to serve the public one. Leaving the text
         unchanged would make the constitution false as a description of the platform, which the
         Quality Gates define as a defect. See specs/011-customer-storefront-web/research.md § D13–D18
         and specs/011-customer-storefront-web/plan.md § Constitution Check.

Unchanged: Principles I, II, III, V, VI, VII (bodies + rationale); the SUBSTANCE of Principle IV's
           isolation model; Governance; all Technology Standards; Quality Gates.

Templates requiring updates:
  ✅ .specify/templates/plan-template.md   - Constitution Check defers dynamically; no edit needed.
  ✅ .specify/templates/spec-template.md   - WHAT/WHY-only specs; unaffected.
  ✅ .specify/templates/tasks-template.md  - unaffected.
  ⚠ CLAUDE.md                              - the "Auth" section's "All four pools use passwordless
                                             EMAIL_OTP (no passwords anywhere)" sentence MUST be
                                             updated in the same change (011 task).
  ⚠ ARCHITECTURE.md                         - § "Customer web (SSR)" says the auth guard is edge
                                             middleware; Next 16 renames middleware → proxy and its
                                             own guide forbids relying on it for authorization
                                             (research D20). Amended by 011.

Follow-up TODOs: none.

Prior history:
  1.6.0 (2026-07-10) - MINOR: the third audience, its pool, and its two RBAC groups unified onto the
                       single name `shop`; the retired token was removed platform-wide (feature 008).
  1.5.0 (2026-07-09) - MINOR: Principle IV generalized from "the admin pool defines RBAC groups"
                       to "pools MAY define RBAC groups"; the shop pool gained its two role groups
                       (introduced as `store_manager` / `store_staff`; renamed to `shop_*` in
                       1.6.0). Added the claim-as-origin / record-as-authority distinction.
  1.4.0 (2026-07-08) - MINOR: TanStack suite locked for web; Zustand removed platform-wide in
                       favour of TanStack Store; Tailwind v4 + shadcn/ui Radix base pinned.
  1.3.1 (2026-07-08) - PATCH: Cold path runtime "Node 20" → "Node 22 (current Lambda-supported LTS)".
  1.3.0 (2026-06-28) - Added Principle VII (Observability & Telemetry) + Technology Standards
                       "Observability & notifications" group; Quality Gates telemetry gate.
  1.2.0 (2026-06-28) - Added Principle VI (Layered Architecture & Explicit Wiring); new file
                       ARCHITECTURE.md as its binding elaboration.
  1.1.0 (2026-06-28) - Reframed Effy as a new, original platform (no rewrite/rebuild framing);
                       Principle IV pinned to passwordless EMAIL_OTP across all four pools;
                       Mobile standard set to Clean Architecture + MVVM (was MVI).
  1.0.0 (2026-06-25) - Initial ratification: template placeholders replaced with concrete,
                       project-specific governance (five principles, Technology Standards,
                       Quality Gates).
-->

# Effy Constitution

Effy is a single-brand, vertically-integrated grocery + e-commerce delivery platform spanning
four audiences - customers, drivers, shops, and admin/back-office. Customers buy from one brand
("Effy"). Since v4.8.0 the "shops" are **Effy's own warehouses** (one or more), run by Effy staff in
the shop console - there are no onboarded third-party shops. Each product belongs to exactly one
warehouse, an order splits into one package per warehouse, and customers never see a warehouse. A
warehouse runs its own orders end to end - packing, marking ready, cancelling and refunding what it
cannot supply - without back-office approval; back-office handles exceptions. Effy drivers collect
packages from the warehouses and deliver them straight to customers; there is no hub. Drivers,
warehouse staff and back-office staff are Effy employees on internal apps. This document encodes the
non-negotiable rules every spec, plan, and implementation MUST obey. It governs how the platform
is built.

## Core Principles

### I. Spec-Driven Development (NON-NEGOTIABLE)

Every feature MUST flow through the pipeline: Brief → spec → plan → tasks → implement.

- Specs describe **WHAT and WHY only** - zero technology, no implementation detail.
- Plans describe **HOW** - they cite this constitution and choose concrete technology
  within the locked Technology Standards.
- Tasks are ordered, checkable units derived from the plan.
- A gap or contradiction discovered downstream MUST be fixed by returning to the earliest
  affected artifact (spec or plan), not patched silently in code.
- No code is merged without a committed `spec.md`, `plan.md`, and `tasks.md` living alongside
  it for that feature.

**Rationale**: A solo/small team needs the platform to be documented and intentional as it grows.
Discipline at the artifact level is what keeps the six surfaces from drifting apart.

### II. Monorepo with Shared Contracts

All apps, services, and infrastructure live in ONE monorepo.

- Cross-cutting concerns - shared types, design tokens, API client, configuration - MUST be
  shared packages. Copy-paste of cross-cutting logic across surfaces is prohibited.
- Shared contracts (DTOs) are the **single source of truth**. Clients MUST be typed from or
  generated from those contracts, never hand-redefined per surface.
- A change to a shared contract is a single, atomic edit that all consumers pick up.

**Rationale**: Consistency across the six surfaces is a primary platform goal. Shared packages
are the mechanism that makes cross-cutting changes happen once.

### III. Single Serverless Backend

The backend is one path: serverless TypeScript. There is no second backend runtime. Every API is
written under `apis/edge-api/`, and every client surface calls that backend and no other.

- **All server behaviour** - public and customer reads, transactions and payments, operator and
  back-office workflows, and asynchronous workers - runs on Node + TypeScript Lambdas behind one
  of **three HTTP gateways**: the **shared gateway** (customer, shop, driver and public routes), the
  **staff gateway** (back-office routes) and the **catalogue gateway** (back-office routes for the
  catalogue and back-office stock: `catalog` and `inventory-staff`, v4.1.0). Three entry points, one
  backend.
- A gateway is a managed, pay-per-request entry point, not compute: it MUST incur nothing while
  idle. Every feature's plan MUST state which gateway a new service attaches to. A **fourth**
  gateway MUST NOT be added without amending this constitution first.
- The staff and catalogue gateways MUST accept only back-office sign-ins, and the shared gateway
  MUST NOT accept a back-office sign-in for any route.
- **Services are split by audience and domain.** One audience per service is preferred; a service
  that mixes audiences or carries unauthenticated routes MUST record why in its plan.
- Every feature's `plan.md` MUST state which service(s) it extends or adds, and why.
- A rule MUST have exactly one implementation. Logic needed by more than one service lives in the
  shared backend library, never copied between services.
- A service whose routes belong on both gateways is deployed as two stacks from **one** source
  directory. Its handlers and rules are not copied.
- A plan MUST NOT introduce an always-on compute component - a container service, a load
  balancer, a persistent-connection server - without amending this constitution first.
- A **managed, pay-per-use connection service** is permitted for telling open apps that something
  changed (the live channel, see Technology Standards). It is not always-on compute: none of the
  platform's own code holds a connection, and it MUST incur nothing while no app is connected and
  nothing is changing. Holding connections in compute the platform runs remains prohibited.

**Rationale**: The platform is pre-launch. A second, always-on backend cost money every hour
whether or not anyone was shopping, and forced every shared rule to exist in two languages kept in
step by cross-checks. The latency premise for the original split was a measurement taken from a
laptop, not from inside the region. One pay-per-use backend is cheaper to run and simpler to
reason about; if real traffic later shows a need, the amendment procedure is the way back.

### IV. Auth Isolation

Authentication uses four isolated Cognito pools: customer, driver, shop, admin.

**Isolation (applies to all four pools, without exception):**

- Each pool is validated independently, with per-pool JWT validation and a pinned issuer.
- Frontends authenticate against Cognito directly; backends validate tokens per pool.
- There is **no auth proxy** - backends do not forward or broker authentication on behalf of
  another pool.
- A token issued for one pool MUST NOT be accepted by a surface or service scoped to another.
- Pools MAY define **RBAC groups**, surfaced via the `cognito:groups` JWT claim. The **admin** pool
  defines `admin` / `manager` / `csa`; the **shop** pool defines `shop_manager` / `shop_staff`.
  The customer and driver pools define none. In every case the claim is the **origin of role
  assignment**; where the platform keeps its own record of that person, that record is
  **authoritative for the access decision** (role, status, and any scope it owns) - a valid claim
  never overrides it.

**Credentials - the rule is per-audience, because the audiences differ in kind:**

- **Internal audiences (driver, shop, admin)** - **strictly passwordless email one-time code**, and
  strictly **admin-provisioned** (no self-signup). **There are no passwords on the platform's
  internal audiences.** They are Effy employees; a password is a credential to steal and a reset
  flow to attack, in exchange for nothing they need.
  - ⚠ "Email one-time code" names the **credential** - a single-use numeric code delivered to the
    address on file - **not** a particular vendor mechanism. Whether it is issued by Cognito's
    managed `EMAIL_OTP` factor or by a platform-owned custom challenge is an **implementation
    choice recorded in the feature's plan**, not a matter of principle. Where the platform issues
    the code itself it MUST own expiry, single-use, per-identity rate limiting and per-source rate
    limiting, and MUST NOT log or store the code in a readable form.
  - **Drivers on a registered Effy phone (v4.1.0)** MAY sign in with a **personal six-digit PIN**.
    This is the one bounded exception to "no passwords", and it holds only while ALL of these do:
    the PIN works **only on a phone Effy has registered**, which proves itself on every PIN sign-in
    with a private key created on the phone that never leaves it; wrong PINs are limited **on the
    server** per driver and per phone; the PIN is never logged or stored readable (a slow, peppered
    hash); the **email one-time code remains the root** - it sets up and resets a PIN, and it is the
    only credential on any other phone. A removed phone, a suspended driver or a cleared PIN ends
    the PIN at once. Shop and back-office sign-in are unchanged.
  - **Review drivers (v4.4.0; re-scoped by v4.6.0)** - at most **four** driver accounts, two in each of the two
    **review sets** (one set for App Store review, one for Google Play review), marked in back-office, MAY sign in
    with a **reusable six-digit code** - one code per set, shared by its two drivers. This is the second
    bounded exception, and it holds only while ALL of these do: the account is marked; back-office's
    review access **for that account's set is on and before its end date**, which is never more than 30 days ahead; the code is
    checked in the same platform-owned challenge as every code, with its own per-account limits on the
    server; it is never stored or logged readable (a keyed digest) and is shown once, when set; **every
    use is recorded**; replacing the code, unmarking the account, or the end of review access ends the
    code and the account's sessions at once; and a review driver is given only its own set's demo work, never a real
    customer's and never the other set's. While its set's review access is off a review driver cannot be used at all.
    **The two sets never meet**: nothing of one set (accounts, demo shop, vans, phones, work, orders) is offered to,
    shown to, issued to or used by the other. Every other driver, and every other pool, is unchanged.
  - **Review phones (v4.5.0; per set since v4.6.0)** - while a review set's access is on, a store reviewer MAY make
    their own phone one of that set's Effy phones with **the set's reusable review setup code**, so the shared-phone flow
    is never hidden from review. It holds only while ALL of these do: the code is never stored or logged readable (a
    digest) and is shown once, when set; it registers a phone only while its set's access is on, and at most **ten**
    review phones per set are registered at once; a review phone proves itself with its own key exactly like any Effy
    phone; **only its own set's review drivers** can sign in on a review phone, and a review driver on no other Effy
    phone; the email-code root is the review driver's own (v4.4.0); and when a set's access ends, every one of its review
    phones is removed and forgets its registration. Every other phone is still registered only with a single-use code
    from back-office.

- **The customer audience** - the only audience the platform does not employ, and the only one open
  to the public. The customer pool MAY offer **email + password**, **email one-time code**, and
  **federated sign-in with Google or Apple** (v4.7.0 added Apple), and it is **open to self-registration**.
  - **One person is one identity.** All credential routes MUST converge on a **single** pool profile
    (a single `sub`); a federated identity MUST be **linked into the native profile**, never left to
    stand as a second account.
  - **Linking MUST require a provider-asserted verified email**, matched against a verified email on
    the native profile. Linking on an unverified email is an **account-takeover primitive**, not a
    convenience, and is forbidden.
  - The platform record remains authoritative for the access decision (status), per the isolation
    rules above - a valid credential never overrides a barred customer.
  - **A native Apple sign-in (v4.7.0)** - Apple's own sheet in the iPhone app returns a token the pool cannot accept
    directly. It MAY be completed with a **single-use platform ticket**, and only while ALL of these hold: the server
    verifies Apple's identity token (issuer, audience, expiry, nonce); it links or creates the account by the
    verified-email rule above and no other; the ticket is offered once, expires within 60 seconds, is never stored or
    logged readable (a keyed digest), and is checked in the same platform-owned challenge as every code. No other
    provider, pool or route may use it.

**Rationale**: Four audiences with different trust levels demand hard isolation; direct Cognito +
per-pool validation keeps blast radius small and the trust model auditable. The credential rule
splits because the threat model splits: a provisioned employee and a self-registering member of the
public are not the same kind of principal, and forcing one credential policy onto both would either
cripple the storefront or needlessly widen the attack surface on the internal consoles.

### V. Native-Feel, Consistent Design

One design-system package drives every surface.

- **ONE brand hue carries every action.** `--brand` and `--primary` are **cobalt** - `#1d4ed8` on
  light, `#60a5fa` on dark - and they resolve to the **same value** in each appearance on purpose:
  `--primary` is the vocabulary the UI primitives consume, `--brand` the role name screens read. Two
  names, one fact. Plus `--brand-soft` / `--brand-mid` / `--brand-ink` for tint, edge and ink on tint.
- **The hue LIFTS between appearances; it does not invert.** Cobalt goes *lighter* on dark rather than
  exchanging ends with its label. This **supersedes the inverting-accent rule** (v1.11.0–v1.13.0),
  which existed because a *neutral* accent cannot read against both grounds. A hue can, so the reason
  for inverting is gone with the monochrome ramp that required it.
- **The neutral ramp is the GROUND, not the accent.** Near-black neutral on dark - ground `#151515`,
  rail `#111111` (recessed, darker than the content ground), muted `#212121`, border `#2a2a2a` -
  and **no blue tint in any neutral**. A tinted neutral beside a cobalt accent reads as a second,
  competing hue.
- **THREE bounded non-brand hues, none of them interactive.** `--accent2` (orange) is **attention and
  time pressure ONLY** - notification dots, unread badges, cut-off chips - and is deliberately rare.
  `--violet` and `--teal` are the second and third data-visualisation series and the avatar tints.
  **None of the three may be a button, a link, a selected state, or any other interactive affordance**;
  that role belongs to `--brand` alone. A fourth hue MUST NOT be introduced.
- **FOUR state semantics**, each with a `-soft` tint it is written on: `--destructive`, `--success`,
  `--warning`, and the neutral `muted`. The closed status mapping is **in-progress → brand · complete →
  success · waiting/at-risk → warning · failed/refunded → destructive · inert → muted**. ⚠ `--success`
  and `--warning` MUST keep **NO `-foreground` pair**: they may be text on their own tint but never a
  fill with a label on it. The absence is mechanically enforced by `check-tokens.mjs`.
- **The chart series is no longer a hue exception.** `--chart-1..5` still exist, but they are now
  **aliases of the palette above** (brand · violet · teal · accent2 · brand-mid), not an independent
  fifth set of colours. This **narrows** v1.13.0's data-visualisation exception to nothing: a chart
  introduces no hue the UI does not already have. No chart token may acquire a `-foreground` pair, and
  the series is not surfaced to mobile.
- **One standing exception, asset-only**: a third-party sign-in mark whose provider's brand guidelines
  require its own colours (Google). It is an asset, never a UI accent, and it grants no licence to use
  those colours anywhere else.
- **One standing exception, content-only (v3.6.0, feature 095)**: a **promotion skin** is marketing
  content designed by staff in back-office. Its colours are data, not tokens, and may be any hue; they are
  held to WCAG AA on every text pair by `skinContrast` (`@effy/shared-types`) **on the server**, text over a
  picture included (judged against its tint over both black and white). They apply **only inside the
  skin's own frame** - never to navigation, forms, the cart, checkout or any control outside a promotion -
  and grant no licence to use those colours anywhere else. Flat fills only: no gradients, no shadows.
  **The same exception covers Home hero slides (v4.3.0, feature 126)**: the poster at the top of the customer Home, written
  by staff in back-office, may have any background colour. Its words are white or dark as one shared rule (`heroInk`,
  `@effy/shared-types`) decides, held to WCAG AA (4.5:1) **on the server**; a colour on which neither reads is refused. The
  colour applies only inside the poster - never to the header's controls outside it, navigation, forms or the cart - and
  grants no licence to use it anywhere else. Flat fills only.
- **WCAG AA on every pair is a ZERO-EXEMPTION invariant**, including each solid against its own `-soft`
  tint, and it **outranks the source design**: where an adopted value fails, the value is tuned and the
  deviation recorded. ⚠ **Borders are the one deliberate exception** - a border is a hairline, and a
  3:1 border reads as a slab on every surface, so `--border` is not contrast-tested. Focus rings are
  NOT exempt: they meet the 3:1 non-text UI bar (WCAG 1.4.11).
- **Radius is a FOUR-STEP scale**: `sm 4` (checkboxes) · `md 6` (inputs, nav items, in-row controls) ·
  `lg 8` (buttons, icon chips) · `xl 10` (containers - cards, dialogs, sheets, table frames). ⚠ Pills
  (badges, status chips, progress tracks) are `rounded-full`, **a shape and not a step on this scale**.
  No surface may be sharper than the rows inside it (`check-component-shape.mjs` asserts all of this).
- **NO GRADIENTS. Flat fills only.** Cards are **bordered, never shadowed**; shadows belong to floating
  layers alone (dialog, popover, sheet, select, dropdown, chart tooltip).
- The full token set - both ramps, the brand hue, the three bounded hues, the four state semantics, the
  **Geist / Geist Mono** typefaces, and the spacing + radius scales - comes from the design-system
  package (`packages/design-system/src/tokens.css`, the SSOT), **never hardcoded per surface** and
  **never restated in a second file**.
- **One palette, one file (v4.0.0).** The platform has **ONE identity**, declared exactly once in
  `packages/design-system/src/tokens.css` and used by every surface: the customer website, the customer
  and driver mobile apps, the shop console and back-office (through `console.css`), the transactional
  emails and the Stripe card fields. A surface MUST NOT carry a scoped token layer, and a token file
  under `apps/` is a defect. The values are the former storefront identity's, now everyone's:
  - **Tailwind palette values only.** Every colour is a Tailwind / shadcn palette value (zinc, blue,
    green, and for promotions violet, orange, pink, red), written as its hex so the generators and the
    contrast guard can read it. No custom hexes.
  - **Effy blue `#1d4ed8` (blue-700) is `--primary`**, the ONLY action colour: buttons, links,
    selection, focus. **Effy green `#15803d` (green-700) is `--brand`**: the wordmark's full stop,
    savings, "Delivered by Effy", done. `--brand` and `--primary` are different values; green is never
    an action. Black, white and zinc greys complete the UI.
  - **A problem is rose, where it is needed (v4.2.0).** `--destructive` (read), `--destructive-soft` (the tint it sits on) and
    `--destructive-fill` (under white type) say that something went wrong, is refused, or ends something. Never decoration,
    and never hue alone: an icon and its wording say it too. `--accent2` (orange) is attention only. The **promo palette**
    (`--promo-green/-blue/-purple/-orange/-rose/-red`) is for promotional grounds with white type.
  - **The website is light only**; it sets no dark class. The consoles and the mobile apps have light
    and dark (below). There is one `.dark` block.
  - **Cards**: on the customer surfaces cards are white, bordered and carry `shadow-xs`; the no-card
    doctrine below binds the consoles.
  - **Radius**: sm 4 · md 6 (controls, badges) · lg 8 (cards, dialogs) · xl 12 · sheet 16.
  - **Geist / Geist Mono**, self-hosted for the website, loaded by the consoles.
  - **WCAG AA binds every text pair** in both appearances; field borders are a hairline, so every field
    MUST have a visible label and a focus ring at 3:1 or better.
  - Enforced by `check-tokens.mjs` (one theme, Tailwind palette only,
    AA on every pair), `check-token-usage.mjs` and `scripts/check-no-storefront-red.sh`.
- **RETIRED, and swept out of live source**: Effy Emerald `#065f46` + terracotta `#d0735a` (v1.11.0),
  Jade `#0FB57E` / fill `#047857` (v1.10.0), and - as of this amendment - **the monochrome neutral
  ramp with its inverting accent and its two-semantic-colour bound** (v1.11.0–v1.13.0, features 026 and
  041). The first two are swept by `scripts/check-no-emerald.sh` and `scripts/check-no-jade.sh`; ⚠ a
  retired hex named **in a comment** is still a hit, because the sweeps do not strip comments.
- **Mobile reads the same file.** The customer and driver apps' Compose themes regenerate from
  `tokens.css`; mobile takes **three** radius steps (sm 4 / md 6 / default 8). Drift is caught by
  `tokens:check`.
- Dark mode is REQUIRED on the consoles AND on the customer and driver mobile
  apps, and MUST be user-selectable (Light / Dark / Follow-System). The customer website is light only (above).
- Mobile MUST feel native: iOS follows Apple HIG, Android follows Material.
- Fat-finger-friendly touch targets and micro-animations are REQUIREMENTS, not optional
  polish.
- **Reference platforms**: Effy is **"Uber Eats + eBay, food-first."** When deciding business logic,
  data models, entities, or UI/UX for a feature, the team SHOULD look to how **Uber Eats** (food,
  menus, modifiers, discovery) and **eBay** (rich product entities, attributes/item-specifics,
  category taxonomy, search/filter) solve the same problem, adapt it to Effy's single-brand,
  hidden-fulfillment model, and favour the industry-standard, production-grade pattern over a
  bespoke one. Food and food-related products get priority.
- **No card layouts**: Card-style containers (bordered/elevated boxes tiling content; "metric cards";
  dashboard summary cards) MUST NOT be used to lay out content, and pages MUST NOT show metric/summary
  cards at the top - **unless a card is demonstrably the right pattern for that specific content and no
  better layout exists**, in which case the plan MUST record the justification. Prefer tables, lists,
  sectioned pages, tabs, and detail rows.

**Rationale**: A single design system is how all surfaces stay visually and behaviorally
coherent; native feel and tactile quality are part of the product, not a finishing pass. The two
doctrines keep that coherence *directional*: a shared reference for how features should look and
behave, and a standing bias away from the card-tiled dashboard aesthetic the team has rejected -
so consistency is decided once, in the constitution, not re-litigated per surface.

### VI. Layered Architecture & Explicit Wiring

Every surface is organized the same way internally, so any feature is predictable to build and
review. `ARCHITECTURE.md` is the binding elaboration of this principle; plans MUST conform to it.

- **Three-layer slice per feature**: a thin edge (handler / UI) → service / use-case → repository.
  Clean-Architecture dependency direction holds - the domain layer depends on nothing, data
  implements it, and presentation / handlers consume it.
- **Repository pattern with raw SQL** - no ORM and no query builder. Wire shapes (DTOs / rows) are
  mapped explicitly to domain models and MUST NOT leak past the data layer.
- **No DI framework** - dependencies are wired explicitly and greppably (by hand at the entry point,
  in a single mobile container, or via cached module singletons).
- **Unidirectional client state** - mobile uses **MVVM**: a `ViewModel` exposes a single **immutable,
  observable UI-state object** that the View renders, and the View invokes `ViewModel` functions for
  user actions (state flows down, events flow up). Web treats the server-state cache as the source of
  truth and keeps a client store only for genuine client state. Server data MUST NOT be hand-cached in
  component state.
- **One event language** - the backend publishes one event envelope to the shared topic, and
  event consumers MUST be idempotent.

**Rationale**: One coherent shape across four languages and three runtimes is what lets a small team
move between surfaces freely and keeps features predictable to write, read, and review.

### VII. Observability & Telemetry

The platform MUST be observable and measurable from day one. `ARCHITECTURE.md` is the binding
elaboration of this principle.

- **The backend** emits structured logs and **CloudWatch metrics** (embedded metric format);
  customer-facing flows have **CloudWatch alarms** delivered to the operator's approved
  operational mailbox.
- **Mobile ships crash reporting** (Crashlytics); **web ships error tracking** (PostHog).
- **Product analytics** (PostHog) is captured on every client through a shared, typed event taxonomy -
  kept conceptually distinct from operational metrics (behavior vs. system health).
- **No PII in telemetry** beyond the authenticated subject id; product analytics is
  **consent-respecting**, and metric labels MUST stay low-cardinality.
- **Push notifications** go through the platform notifications path (FCM + APNs), never ad hoc per
  feature.
- A plan that adds a user-facing flow MUST state its telemetry: the key product events, the metrics,
  and the alerts it introduces.

**Rationale**: A solo/small team can't watch the platform by hand. Baking in metrics, alerts, crash
reporting, and product analytics from the start is what makes the system debuggable and the product
decisions evidence-based.

## Technology Standards (Locked)

These are the locked platform standards and are not open for per-feature reinvention. Changing
any entry requires a constitution amendment (see Governance).

- **Mobile**: Kotlin Multiplatform + Compose; Clean Architecture + MVVM.
- **Web**: React 19 + TypeScript; shadcn/ui (Radix base) + Tailwind v4. Client spine: the
  **TanStack suite** - Router, Query (server-state cache = source of truth), Table, Form, Store,
  Virtual, DevTools, Hotkeys. **Client state via TanStack Store** (genuine client state only -
  **no Zustand**). TanStack DB is not adopted yet (revisit on a real product-collection need).
- **Backend**: Node 22 (current Lambda-supported LTS) + TypeScript; Serverless Framework; Lambda
  on arm64; raw SQL. **No ORM.**
- **Database**: PostgreSQL 16; Goose migrations; **forward-only** (no down migrations relied on).
- **Infrastructure**: Terraform; multi-environment; remote state.
- **API entry points**: two AWS API Gateway HTTP APIs per environment - shared and staff - each on
  its own hostname in the environment's namespace. How full each is MUST be measured and alarmed.
- **Live channel**: AWS AppSync Events. An update MUST carry no business information - only the
  kind of thing that changed - and the app re-reads through the backend's own routes. Clients
  subscribe and MUST NOT publish; only the backend publishes, after the change has committed.
- **Observability & notifications**:
  - **Metrics and alerts**: CloudWatch metrics (embedded metric format) and CloudWatch alarms.
  - **Crash reporting**: Firebase Crashlytics (mobile).
  - **Product analytics + web error tracking**: PostHog (all clients).
  - **Push notifications**: Firebase Cloud Messaging (FCM); APNs for iOS.

A plan MAY introduce a new library only within these standards (e.g., a backend helper, a React
utility). It MUST NOT swap a locked technology (e.g., add an ORM, change the migration tool,
reintroduce a second backend runtime) without amending this constitution first.

## Real-World Identifiers (NON-NEGOTIABLE)

A **real-world identifier** is any value that reaches, names, or bills a person or organisation
outside this repository: an email address, a phone number, a domain, an AWS account id, a
notification endpoint, a billing reference, a social handle.

- Real-world identifiers MUST be **supplied by the operator**. They MUST NOT be inferred from
  session metadata, the git user, the environment, or any other value the tooling happens to expose.
  **An identifier being visible is not consent to use it.**
- Where an identifier is not yet known, the configuration MUST **fail loudly** - a required variable
  with no default, or a validation that refuses a placeholder. It MUST NOT be filled with a
  plausible guess. A wrong outward-facing value that silently works is worse than a build that
  stops, because it reaches real people before anyone notices.
- ⚠ **`techsupport+claudeone@phantm.com` is PROHIBITED** anywhere in this project - configuration,
  infrastructure, fixtures, seeds, documentation, specs or commit messages. It is the address
  attached to an assistant session, not one the operator chose for this platform.
- **Two mailboxes are approved** for platform use, and a feature needing one MUST use them rather
  than introducing another: **`workspace-admin@effyshopping.com`** for operational endpoints (alarm
  notifications, vendor and account contacts) and **`hello@effyshopping.com`** for anything a person
  outside Effy will see (reply-to on automated mail, the support contact in a UI). They deliver to
  one inbox; the distinction is what the address *communicates*. Any **other** identifier remains
  operator-supplied under the rule above.
- **Six review addresses are approved (v4.6.0)**, for the two review sets' accounts only - ordinary people's
  names, so a reviewer reads nothing that says "review" or a store: the App Store set's
  `olivia.hart@effyshopping.com` (customer), `liam.brooks@effyshopping.com` and `noah.reid@effyshopping.com` (drivers);
  the Google Play set's `emma.lane@effyshopping.com` (customer), `jack.turner@effyshopping.com` and
  `ava.collins@effyshopping.com` (drivers). They are Google Workspace aliases of the operator's account, so they
  deliver to its inbox. They are not a licence for any other address. The four `hello+` review addresses that v4.4.0
  approved are **retired**: no account may use them, and they appear only in the history that records them.

**Rationale**: on 2026-08-06 that address was read out of session context and written into
`infra/envs/dev/dev.tfvars` as the alarm endpoint. The apply created a live SNS email subscription
and AWS mailed a confirmation request to it. Nothing technical failed - every gate passed - because
the failure was one of *authority*, not correctness: a value nobody had chosen was made
outward-facing. Guessing an identifier is guessing on someone's behalf, and this platform sends
credentials by email; the blast radius of the wrong address is not cosmetic.

## Quality Gates

Compliance is enforced at merge time, not discovered later.

- Every feature ships **verified against its spec's acceptance criteria** - implementation is
  done when those criteria are demonstrably met, not when code compiles.
- No feature merges without `spec.md`, `plan.md`, and `tasks.md` committed alongside the code.
- Every plan MUST pass the Constitution Check gate (service placement per Principle III,
  shared-contract usage per Principle II, auth isolation per Principle IV, design-system usage
  per Principle V, architecture conformance per Principle VI, telemetry declaration per
  Principle VII) before implementation begins.
- Any deviation from a principle MUST be recorded as a justified exception in the plan's
  Complexity Tracking; an undocumented deviation is a defect.
- No feature merges with an **operator-unsupplied real-world identifier** in its configuration,
  fixtures or documentation (see Real-World Identifiers).
- No feature merges with a **colour outside the design-system token set** - the cobalt brand family,
  the neutral ramp, the three bounded non-brand hues and the four state semantics - in the tokens or in
  live UI. Enforced by `check-tokens.mjs` (key-set parity, the four-step radius scale, WCAG AA on every
  pair, the no-`-foreground` rule), `check-component-shape.mjs`, `check-token-usage.mjs` (a colour
  utility naming a token `@theme` does not declare emits **no CSS rule at all** - the element renders
  as nothing, with no error anywhere), and the retired-hue sweeps.
- A **second file restating a palette** is a defect, not a scoping choice (Principle V). The
  storefront identity is not one: it is a different palette, declared once, in the design-system
  package, and held by its own guards (`check-storefront-tokens.mjs`, the storefront pass of
  `check-token-usage.mjs`, `scripts/check-no-storefront-red.sh`). The colour gate above binds the
  console identity; a storefront colour outside the storefront token set is the same defect.

## Governance

This constitution supersedes all other practices and conventions. Where another document or
habit conflicts with it, this document wins.

- **Authority**: All plans and reviews MUST verify compliance with these principles. The
  Constitution Check in `plan-template.md` is the enforcement point.
- **Amendment procedure**: An amendment requires (1) a version bump per the policy below and
  (2) a note in the Sync Impact Report stating what changed and why. Dependent templates
  (`plan`, `spec`, `tasks`) MUST be re-checked for alignment as part of the same change.
- **Versioning policy** (semantic):
  - **MAJOR** - backward-incompatible governance change: a principle removed or redefined in a
    way that invalidates existing plans.
  - **MINOR** - a new principle or section added, or material expansion of guidance.
  - **PATCH** - clarifications, wording, and non-semantic refinements.
- **Compliance review**: Spec-driven artifacts are the audit trail. A feature whose committed
  spec/plan/tasks do not match its implementation is out of compliance and MUST be reconciled.
- **Runtime guidance**: `CLAUDE.md` provides day-to-day working guidance for agents and
  contributors; it elaborates but never overrides this constitution.

**Version**: 4.8.0 | **Ratified**: 2026-06-25 | **Last Amended**: 2026-12-17
