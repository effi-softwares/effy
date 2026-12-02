# Research: Home Hero (126)

Each decision below resolves a question the spec left to the plan. Every one was checked against the code as it stands on
2026-12-02.

## R1. Where slides live, and how "showing" is decided

- **Decision**: A new table `public.home_hero_slide`, and ONE SQL function, `public.home_hero_slide_state(slide, now)`, that
  returns `showing | scheduled | ended | hidden | leads_nowhere`. Back-office lists every slide with that state; the storefront
  selects only `showing`. Nothing stores the state.
- **Rationale**: The same shape as promotions (`public.promotion_state`, "a promotion's state is never stored"). One definition
  means back-office's "Showing" and what shoppers see cannot disagree. Schedules flip at read time, so no job is needed.
- **Alternatives**: A stored `status` column flipped by a scheduled job - a second source of truth and a job to run. Reusing
  `public.promotion` with a new kind - the hero has none of a promotion's money, groups, skins or codes; 108 already stretched
  that table with a "never money" kind, and a second stretch would put every promotion reader at risk.

## R2. Where a slide leads

- **Decision**: The slide stores `link_kind` (`search | sale | category | product | promotion`) plus one of `link_query`,
  `link_category_id`, `link_product_id`, `link_promotion_id`. Customers receive a `HomeHeroTarget`, banners' `BannerTarget`
  with search words added (`{ kind: "search"; query: string | null }`). "Leads nowhere" = the aisle is inactive or gone, the
  product is not on sale (inactive or held), or the promotion is not live (`promotion_state`); such a slide is never sent.
- **Rationale**: The same destinations banners use (108) and the same client navigation; banners' `search` has no words, and the
  spec asks for search words. Foreign keys `ON DELETE SET NULL` (as 108) so deleting an aisle never blocks on a slide; the
  slide then reads "leads nowhere".
- **Alternatives**: Free URLs - mobile has no URL router, and a typo would ship.

## R3. Colour and the words on it

- **Decision**: One rule in `@effy/shared-types` - `heroInk(colour)` returns `"light"` (white words), `"dark"` (zinc-950 words) or
  `null` when neither reaches **4.5:1** against the colour (`contrastRatio`, already in `promotion-skins.ts`). The admin service
  refuses a `null` colour (422 `colour_unreadable`); the storefront sends `ink` with each slide; the app and the website never
  work it out themselves. Back-office shows the ratio as staff choose.
- **Rationale**: WCAG AA for the smallest text on the poster (the supporting line). One rule, three readers. The app's local
  `isLightGround` (built for the promotions poster) is deleted.
- **Constitution**: Principle V allows staff-chosen colours only for promotion skins (v3.6.0). Slide colours are the same kind
  of thing - staff content, confined to its own frame, held to AA on the server - so the plan's first task is a **MINOR
  amendment (v4.2.0 → v4.3.0)** extending that one exception to Home hero slides, with the same limits (inside the poster only,
  AA on the server, flat fills).

## R4. The picture: raster and vector, safely

- **Decision**: Uploads go to the existing public `promotions/` prefix as `promotions/home-hero-<slideId>/…` (the precedent is
  112's `promotions/messages-<id>/`), so no Terraform change and no new public prefix. Accepted: PNG and WebP with transparency,
  and SVG. On confirm the admin service reads the file: a raster must be ≥ 800 px on its longer side and carry an alpha channel;
  an SVG must parse, be ≤ 1 MB, and contain no `script`, `foreignObject`, event-handler attributes, or `href`/`xlink:href` to
  anything but a fragment in the same file - otherwise 422 `picture_refused` and the object is deleted. The `media` worker
  (`sharp`, which renders SVG through librsvg with external loading off) makes WebP copies for **both** kinds; the storefront
  sends **only WebP copies** for a vector picture (never the SVG itself), and nothing until the copies exist (the slide shows its
  glyph meanwhile).
- **Rationale**: Clients render one raster format they already handle (`renditionUrl` / `imageWidths`, 086); a vector file never
  reaches a shopper's renderer; one upload path, one worker. `ALLOWED_IMAGE_CONTENT_TYPES` gains `image/svg+xml` behind a flag
  only the hero's presign passes, so products and promotions keep refusing SVG.
- **Alternatives**: Serving SVG to clients - needs an SVG renderer on both mobile platforms and the website, and widens the
  attack surface. Rasterising in the admin Lambda - would put `sharp` in a second stack.

## R5. The glyph when there is no picture

- **Decision**: `heroGlyph(words)` in `@effy/shared-types` - the app's `offerIcon` word rules (fruit → apple, dairy → milk…),
  moved there and returning a `CATEGORY_ICONS` key. The storefront sends `glyph`; both clients map the key through the icon
  list they already share (`category-icons.fixtures.json`).
- **Rationale**: One rule; the website currently has no equivalent, which is how the two would drift.

## R6. Back-office routes: which service, stack and gateway

- **Decision**: The `admin` service, **stack `admin-promotions`** (same audience, same managers, same media permissions), on the
  **staff gateway**. Nine routes: list, create, read, update, delete, show/hide, reorder, picture upload, activity. Staff gateway
  224 → **233 / 300 (78%)**, under the 90% stop line. The stack grows 33 → 42 functions, far from CloudFormation's limit.
- **Alternatives**: A new stack `admin-home-hero` - more deploy steps for nine routes. The catalogue gateway (15%) - the
  constitution reserves it for `catalog` and `inventory-staff`; using it needs an amendment for no benefit while the staff
  gateway has room.

## R7. How shoppers get slides

- **Decision**: `GET /storefront/v1/home` (no new route) gains `hero: HomeHeroSlideDTO[]` - the showing slides in order, with
  `ink`, `glyph`, `target` and the picture's WebP URL and widths. Its existing cache (`max-age` + `stale-while-revalidate` ≤ 60 s)
  bounds staleness, which is SC-004's one minute. Both clients stop reading the `home-hero` promotion group. The app re-reads
  Home when it is shown again (resume, tab re-selection, pull to refresh) - never on a timer (071's rule; there is no customer
  live kind for store content).
- **Alternatives**: A new `/storefront/v1/home-hero` route - one more shared-gateway route and one more request on Home's first
  load. A live kind to customers - the channel is per person; a public channel does not exist and is not worth adding for this.

## R8. Concurrency and order

- **Decision**: Each slide carries `version`; an update or delete sends the version it read; a mismatch is **409
  `slide_changed`** with the current slide. Reorder sends the complete list of ids; it is refused (409 `order_changed`) if the
  set differs from the stored set (a slide added or deleted meanwhile). Writes run under a row lock (update) or a transaction
  advisory lock (reorder, create) and audit in the same transaction.
- **Rationale**: FR-013 ("nothing is overwritten silently"); the pattern 094 uses for groups.

## R9. Back-office editing UI

- **Decision**: A new feature `apps/back-office/src/features/home-hero/`: a list page (an ordered editor, so the raw table is
  allowed - "editors" are a named exception to 103) with drag handles **and** Move up / Move down buttons (the group screen's
  pattern, for keyboard and screen-reader users), and an editor page with the live preview. Drag uses **`@dnd-kit/core` +
  `@dnd-kit/sortable`** (accessible, keyboard sensor), pinned. The preview and the website hero are one component,
  **`@effy/web-kit/home-hero`** (`HomeHeroPoster`), as `promo-skin` is one renderer for both.
- **Alternatives**: Native HTML drag - no keyboard support, inconsistent on touch screens.

## R10. The promotions' old place

- **Decision**: The `home-hero` display group is left in place, untouched (its members keep their other groups); no client reads
  it any more. Back-office's group screen shows a note on that group: "The top of Home is now set in Home hero" with a link
  (FR-023). The website's `home-side` cards stay promotions (spec assumption).
- **Rationale**: Nothing staff set up is deleted; the change is reversible by reading the group again.

## R11. Live updates in back-office

- **Decision**: Writes announce the existing ops kind `promotions` (its comment widened to "a promotion, a display group or a Home
  hero slide changed"); back-office maps it to the Home hero query keys as well. No new kind.
- **Rationale**: The same managers watch both; a new closed-list kind touches five files for no difference in behaviour.
