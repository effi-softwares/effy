# Tasks: Home Hero (126)

**Input**: Design documents from `specs/126-home-hero/` - plan.md, spec.md, research.md (R1–R11), data-model.md, contracts/admin-home-hero.md, quickstart.md

**Tests**: Included. The repository's own rules require them (container tests for SQL, guard tests for tours, lists, skeletons, gateway capacity, live kinds); each story lists its tests before its implementation.

**Organization**: by user story (spec.md), P1 first. Paths are from the repository root. `…/mobile` = `apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US5 from spec.md

---

## Phase 1: Setup

- [X] T001 Amend the constitution to v4.3.0 (MINOR): extend Principle V's content-only colour exception (v3.6.0) to **Home hero slides** - staff content, any colour, held to WCAG AA on the server by `heroInk`, confined to the poster, flat fills - and add a Sync Impact Report entry, in `.specify/memory/constitution.md`; update the matching sentence in `CLAUDE.md` (Design system › content exception)
- [X] T002 [P] Add pinned `@dnd-kit/core` and `@dnd-kit/sortable` to `apps/back-office/package.json` (research R9); the user runs `pnpm install`

---

## Phase 2: Foundational (blocks every story)

- [X] T003 Write migration `db/migrations/20261203090000_home_hero.sql` (goose Up/Down): `public.home_hero_slide` with every column and named check of data-model.md (lengths by `char_length`, link shape, button ↔ link, picture all-or-none, `ground` hex, schedule order, deferrable unique `position`), FKs `ON DELETE SET NULL` to category/product/promotion, and `public.home_hero_slide_state(s public.home_hero_slide, at timestamptz DEFAULT now())` returning hidden → leads_nowhere → ended → scheduled → showing exactly as data-model.md; grant SELECT to the shopper role as the storefront's other reads are granted
- [X] T004 [P] Create `packages/shared-types/src/home-hero.ts`: `HOME_HERO_LIMITS`, `HomeHeroLinkKind`, `HomeHeroTarget`, `HomeHeroSlideDTO`, `AdminHomeHeroSlideDTO`, `HomeHeroSlideInput`, `HomeHeroSlideState`, `heroInk(ground)` (white `#FFFFFF` vs zinc-950 `#09090B`, each against the ground with `contrastRatio` from `promotion-skins.ts`; the better one if ≥ 4.5, else null), `heroInkRatio(ground)` for back-office's "9.6 : 1", and `heroGlyph(words)` (the app's `offerIcon` word rules from `…/mobile/features/catalog/presentation/CategoryIcons.kt`, returning a `CATEGORY_ICONS` key); export from `packages/shared-types/src/index.ts`
- [X] T005 [P] Write `packages/shared-types/src/home-hero.test.ts`: limits; `heroInk` light on `#047857`/`#2563EB`/`#18181B`, dark on `#F59E0B`/white, null on `#8A8A8A`; `heroGlyph` matches every case the app's `offerIcon` handles today
- [X] T006 Add `hero: HomeHeroSlideDTO[]` to `StorefrontHomeDTO` in `packages/shared-types/src/storefront.ts`; add `homeHeroSlide: HomeHeroSlideDTO` and `homeHeroTarget: HomeHeroTarget` to `CustomerCommerceContract` in `packages/shared-types/src/customer-commerce-contract.ts`; run `pnpm --filter @effy/shared-types commerce-contract:gen` and check the diff of `packages/shared-types/contract/CommerceDto.kt` is additions only
- [X] T007 [P] Let `presignUpload` accept `image/svg+xml` only when its caller passes `{ allowVector: true }` (products, promotions and messages keep refusing it) in `apis/edge-api/shared/src/lib/media.ts`, with a test beside it
- [X] T008 [P] Accept `svg` in the media worker: render with `sharp(original, { density })` so each WebP copy is drawn at its target width, transparency kept, in `apis/edge-api/media/src/render/service.ts`; extend `apis/edge-api/media/src/render/service.test.ts` with a small SVG fixture

**Checkpoint**: table, rules and contracts exist; stories can start.

---

## Phase 3: User Story 1 - Staff publish a slide; shoppers see it (P1) 🎯 MVP

**Goal**: one slide created in back-office appears at the top of Home in the app and on the website, leading to its destination.

**Independent test**: quickstart checks 1–5 and 12.

### Tests (US1)

- [X] T009 [P] [US1] Service tests for create/update/picture rules (limits, `colour_unreadable`, button ↔ destination, unknown destination ids, `slide_changed` on a stale `version`, unsafe SVG refused) in `apis/edge-api/admin/src/home-hero/service.test.ts`
- [X] T010 [P] [US1] Container test on local Postgres (the stub trick in memory `container-tests-local-postgres`): checks reject bad rows; `home_hero_slide_state` gives each state; destination gone → `leads_nowhere`, in `apis/edge-api/admin/src/home-hero/home-hero.container.test.ts`
- [X] T011 [P] [US1] Storefront test: `hero` lists only showing slides, in order, with `ink`, `glyph`, resolved `categoryKey`, and a vector picture only as WebP copies (none before copies exist), in `apis/edge-api/storefront/src/home/service.test.ts`

### Backend (US1)

- [X] T012 [US1] Repository (raw SQL, row lock on update, advisory lock on create, `version` raised on every write, state via `home_hero_slide_state`, names of the linked aisle/product/promotion for the editor) in `apis/edge-api/admin/src/home-hero/repository.ts`
- [X] T013 [US1] Service (validation with `HOME_HERO_LIMITS`, `heroInk` refusal, destination checks, audit rows per data-model.md in the same transaction, `announce({ scope: "ops", kind: "promotions" })` after commit) in `apis/edge-api/admin/src/home-hero/service.ts`
- [X] T014 [US1] Picture flow (presign under `promotions/home-hero-<id>/` with `allowVector`; confirm: raster ≥ 800 px longer side with alpha, SVG ≤ 1 MB parsed and refused on `script`/`foreignObject`/`on*`/non-fragment `href`, object deleted on refusal; remove; delete all versions on slide delete via `deleteMediaVersions`) in `apis/edge-api/admin/src/home-hero/picture.ts`
- [X] T015 [US1] Activity source (words for each `home_hero.*` action, kinds edit/picture/order/visibility) answered by `activityResponse`, in `apis/edge-api/admin/src/home-hero/activity.ts`
- [X] T016 [US1] Handlers `home-hero-list-v1-get.ts`, `home-hero-create-v1-post.ts`, `home-hero-detail-v1-get.ts`, `home-hero-update-v1-put.ts`, `home-hero-delete-v1-delete.ts`, `home-hero-picture-v1-post.ts`, `home-hero-activity-v1-get.ts` in `apis/edge-api/admin/src/functions/` (read = any active staff; manage = `admin`/`manager`, as `canManagePromotions`; structured logs + metrics through the shared helper)
- [X] T017 [US1] Declare the seven routes above on the staff gateway with the back-office authorizer in `apis/edge-api/admin/serverless.promotions.yml`; run `npx vitest run src/lib/gateway-capacity.contract.test.ts` in `apis/edge-api/shared` and confirm staff ≤ 233/300
- [X] T018 [US1] Storefront: select showing slides (`home_hero_slide_state(s) = 'showing' ORDER BY position`), resolve targets (category key, product id, promotion id, search words), pictures via `publicImageUrl` + `renditionWidthsSql` (vector → copies only), `ink`/`glyph` from shared-types, into `hero` in `apis/edge-api/storefront/src/home/repository.ts` and `service.ts`

### Shared web renderer (US1)

- [X] T019 [P] [US1] `HomeHeroPoster` (the approved poster: ground, ink, eyebrow, headline ≤ 3 lines with no mid-word breaks, supporting line, pill button, picture or glyph on the right, never under the words; `size="phone"` for back-office's preview and responsive for the website) and `HomeHeroPosterSkeleton`, in `packages/web-kit/src/home-hero/HomeHeroPoster.tsx` and `index.ts`, exported as `@effy/web-kit/home-hero`; test in `packages/web-kit/src/home-hero/HomeHeroPoster.test.tsx`

### Back-office (US1)

- [X] T020 [P] [US1] `repo.ts`, `queries.ts`, `model.ts` (draft ↔ input, counters from `HOME_HERO_LIMITS`, error words for each refusal code) in `apps/back-office/src/features/home-hero/`
- [X] T021 [US1] Editor screen: the fields with live counters, destination picker (aisle, product search, promotion, search words, On sale - reusing the promotions editor's pickers), colour swatches + hex with the ratio from `heroInkRatio`, picture upload (presign → PUT → confirm, with the refusal words), schedule, and the live preview (`HomeHeroPoster` in light and dark, beside the form; below it on narrow windows); `slide_changed` shows the newer version, in `apps/back-office/src/features/home-hero/HomeHeroEditorScreen.tsx` (+ `HomeHeroEditorScreen.test.tsx`)
- [X] T022 [US1] List screen (first cut): slides in order with thumbnail, headline, state word and period, "N showing", New slide, Activity in the page head (`ActivityLogDrawer`), skeleton from `PanelSkeleton`, in `apps/back-office/src/features/home-hero/HomeHeroListScreen.tsx` (+ test)
- [X] T023 [US1] Routes `/home-hero`, `/home-hero/new`, `/home-hero/$slideId` in `apps/back-office/src/routes/home-hero.tsx` and `apps/back-office/src/router.tsx`; nav item "Home hero" beside Promotions in `apps/back-office/src/components/shell/nav.ts`

### Website (US1)

- [X] T024 [US1] `HomeHero` (carousel of `HomeHeroPoster`s from `home.hero`, the page's address/effy. and bell are the site header's, the side cards stay the `home-side` group) replacing `PromoHero`'s slides in `apps/customer-web/app/(shop)/_components/HomeHero.tsx`; read `hero` from the home answer in `apps/customer-web/app/(shop)/page.tsx`; test `HomeHero.test.tsx`

### Customer app (US1)

- [X] T025 [P] [US1] Domain `HomeHeroSlide`/`HomeHeroTarget` and `HomeContent.heroSlides` in `…/mobile/features/catalog/domain/Catalog.kt`; map the generated DTOs in `…/mobile/features/catalog/data/CatalogMappers.kt`; host test `CatalogMappersTest`
- [X] T026 [US1] Feed the poster from slides: `HomePoster` takes `HomeHeroSlide`s (ground from `ground`, ink from `ink` - delete `isLightGround`/`posterLook`'s promotion logic and their test cases, glyph via `categoryIcon(glyph)`, picture via `ProductImage` with the rendition URL), taps go through a new `onHeroTarget` that the shell maps (search words → `Results(query)`, sale, aisle, product, promotion) in `…/mobile/features/catalog/presentation/HomePoster.kt`, `HomeScreen.kt`, `…/mobile/app/CustomerShell.kt`; update `HomePosterTest`

**Checkpoint**: MVP - a slide made in back-office shows on both clients.

---

## Phase 4: User Story 2 - Many slides, ordered, turning (P1)

**Goal**: any number of slides, ordered by drag (or Move up/down), turning by themselves and by swipe on both clients.

**Independent test**: quickstart check 6.

- [X] T027 [P] [US2] Container + service tests for reorder (`order_changed` when the id set differs; positions rewritten atomically) in `apis/edge-api/admin/src/home-hero/home-hero.container.test.ts` and `service.test.ts`
- [X] T028 [US2] Reorder in repository/service (advisory lock, full id list, audit `home_hero.reordered`) and handler `home-hero-order-v1-put.ts` + route `PUT /admin/v1/home-hero/order` in `apis/edge-api/admin/serverless.promotions.yml`
- [X] T029 [US2] Sortable list: `@dnd-kit` drag handles with the keyboard sensor, plus Move up / Move down buttons (the group screen's pattern), saving the new order, in `apps/back-office/src/features/home-hero/HomeHeroListScreen.tsx` (+ test for both ways)
- [X] T030 [US2] Website carousel turns every 5 s (never while hovered, focused or touched; never under `prefers-reduced-motion`), swipe/arrows, position dots, in `apps/customer-web/app/(shop)/_components/HomeHero.tsx`

---

## Phase 5: User Story 3 - Schedule and hide (P2)

**Goal**: slides show between dates by themselves; staff hide and show them.

**Independent test**: quickstart checks 7 and 10 (hide part).

- [X] T031 [P] [US3] Container test: schedule boundaries (scheduled → showing → ended at `starts_at`/`ends_at`, on Effy's clock) and hide/show, in `apis/edge-api/admin/src/home-hero/home-hero.container.test.ts`
- [X] T032 [US3] Show/hide action in repository/service (audit `home_hero.hidden`/`shown`) and handler `home-hero-actions-v1-post.ts` + route `POST /admin/v1/home-hero/slides/{id}/actions` in `apis/edge-api/admin/serverless.promotions.yml`
- [X] T033 [US3] List: state words (Showing / Scheduled / Ended / Hidden / Leads nowhere, with the reason) and Hide/Show per row; editor: "Always" / "From – to" with a note when the period is already over, in `apps/back-office/src/features/home-hero/HomeHeroListScreen.tsx` and `HomeHeroEditorScreen.tsx`

---

## Phase 6: User Story 4 - Promotions leave the top of Home (P2)

**Goal**: no promotion at the top of Home; every other placement unchanged.

**Independent test**: quickstart check 11.

- [X] T034 [P] [US4] App: stop requesting the `home-hero` group (keep `HOME_BETWEEN`), drop `BannerPlacement.CAROUSEL` and `HomeBlock.Offers` and their branches, in `…/mobile/features/catalog/data/HttpCatalogRepository.kt`, `…/mobile/features/catalog/presentation/HomeBlocks.kt`, `HomeScreen.kt`; update `HomeBlocksTest`
- [X] T035 [P] [US4] Website: stop requesting `homeHero` (keep `homeSide`, `homeBetween`); remove `PromoHero`'s carousel path, in `apps/customer-web/app/(shop)/page.tsx` and `_components/PromoHero.tsx`
- [X] T036 [P] [US4] Back-office: on the `home-hero` group's screen, the note "The top of Home is now set in Home hero" with a link to `/home-hero`, in `apps/back-office/src/features/promotion-groups/PromotionGroupScreen.tsx` (+ test)

---

## Phase 7: User Story 5 - No live slide (P3)

**Goal**: with nothing showing, a plain blue header with address/effy., bell and search.

**Independent test**: quickstart check 10.

- [X] T037 [P] [US5] App: with `heroSlides` empty, the poster frame's blue header (already drawn for no offers) - confirm and test in `…/mobile/features/catalog/presentation/HomePoster.kt` / `HomePosterTest`
- [X] T038 [P] [US5] Website: blue header band with the search when `hero` is empty, in `apps/customer-web/app/(shop)/_components/HomeHero.tsx` (+ test)

---

## Phase 8: Polish & cross-cutting

- [X] T039 Tour: the six steps word for word from spec.md's "Guided tour" (steps 2, 4, 5 `roles: ["admin","manager"]`) in `apps/back-office/src/features/tours/tours.ts`; `useTourPage` + `data-tour` keys on both screens; run `apps/back-office/src/features/tours/tours.guard.test.ts`
- [X] T040 [P] Live: widen the `promotions` kind's comment in `packages/shared-types/src/live.ts` and `apis/edge-api/shared/src/live/announce.ts`; map it to the Home hero query keys in `apps/back-office/src/features/live/routes.ts` (+ `routes.test.ts`)
- [X] T041 [P] Analytics: `home_hero_viewed` / `home_hero_opened` (slide id only) in the shared event taxonomy, fired by the app poster and the website hero
- [X] T042 [P] Run the guards: `pnpm --filter @effy/design-system test`, back-office `list-screens.guard.test.ts` + `skeletons.guard.test.ts`, customer-web `skeletons.guard.test.ts`, `bash scripts/mobile-guard.sh`, `scripts/check-no-refresh-timers.sh`, gateway capacity
- [X] T043 Record the feature: FEATURE-HISTORY.md entry (what, defects, verified, deploy order from quickstart.md), CLAUDE.md feature line and the Home hero rules (one state function, ink/glyph server-side, SVG converted, the group no longer read), memory file
- [ ] T044 Walk quickstart.md checks 1–13 (operator) after deploy

---

## Dependencies & execution order

- **Setup (T001–T002)** first; T001 before any code (constitution gate).
- **Foundational (T003–T008)** blocks every story. T006 depends on T004.
- **US1 (T009–T026)** after Foundational; inside it: tests → T012 → T013 → T014/T015 → T016 → T017; T018 after T004/T006; T019 before T021 and T024; T025 before T026.
- **US2 (T027–T030)** after US1's list (T022) and repository (T012).
- **US3 (T031–T033)** after US1; independent of US2.
- **US4 (T034–T036)** after US1's clients read `hero` (T024, T026).
- **US5 (T037–T038)** after US1.
- **Polish** last; T043 after everything built; T044 after the operator deploys.

### Parallel opportunities

- Foundational: T004/T005, T007, T008 in parallel after T003 is written.
- US1: T009, T010, T011 together; T019, T020, T025 together once T004/T006 exist; backend (T012–T018) alongside web (T019–T024) and app (T025–T026).
- US4: T034, T035, T036 all in parallel.
- US5: T037, T038 in parallel.
- Polish: T040, T041, T042 in parallel.

## Parallel example: User Story 1

```text
Together: T009 service tests · T010 container test · T011 storefront test
Together: T019 web-kit poster · T020 back-office repo/queries/model · T025 app domain + mapper
Then:     T012 → T013 → T014 + T015 → T016 → T017   |   T021 → T022 → T023   |   T024   |   T026
```

## Implementation strategy

- **MVP = Setup + Foundational + US1**: one slide, published from back-office, on both clients. Deployable on its own (quickstart
  deploy order); slides beyond the first already turn in the app because its poster is a pager.
- **Then US2** (order and turning on the web), **US3** (schedule/hide), **US4** (promotions off the top - may ship with US1 if the
  operator wants the top cleared at once), **US5**, **Polish**.
- Operator steps (migration, deploys, `pnpm install`) are handed over with exact commands; Claude runs none of them.
