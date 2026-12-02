# Data Model: Home Hero (126)

## `public.home_hero_slide` (new)

| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `eyebrow` | text NULL | trimmed, 1–24 characters when present (`char_length`) |
| `headline` | text NOT NULL | trimmed, 1–40 characters |
| `supporting` | text NULL | trimmed, 1–80 characters when present |
| `button_label` | text NULL | trimmed, 1–18 characters; **required when `link_kind` is set**, absent when not |
| `link_kind` | text NULL | `search` \| `sale` \| `category` \| `product` \| `promotion` |
| `link_query` | text NULL | 1–60 characters; only with `link_kind = 'search'` (NULL there = open Search empty) |
| `link_category_id` | uuid NULL → `public.category(id)` ON DELETE SET NULL | only with `category` |
| `link_product_id` | uuid NULL → `public.product(id)` ON DELETE SET NULL | only with `product` |
| `link_promotion_id` | uuid NULL → `public.promotion(id)` ON DELETE SET NULL | only with `promotion` |
| `ground` | text NOT NULL | `#RRGGBB` (upper-case hex); readability checked by the admin service (`heroInk`), not the database |
| `picture_key` | text NULL | a key under `promotions/home-hero-<id>/`; set only by the picture confirm |
| `picture_kind` | text NULL | `raster` \| `vector`; with `picture_key` |
| `picture_width`, `picture_height` | int NULL | read from the file (a vector's viewBox) |
| `position` | int NOT NULL | 0-based; unique (`DEFERRABLE INITIALLY DEFERRED`, so a reorder can rewrite all) |
| `hidden` | boolean NOT NULL default false | |
| `starts_at`, `ends_at` | timestamptz NULL | both NULL = always; `ends_at > starts_at` when both set |
| `version` | int NOT NULL default 1 | raised by every write (R8) |
| `created_at`, `updated_at` | timestamptz NOT NULL | |
| `created_by`, `updated_by` | text NOT NULL | staff `sub` |

Checks (one per rule, named `home_hero_slide_*_ck`): lengths; `link_*` shape (exactly the column its kind needs, none for others);
`button_label` ↔ `link_kind`; picture columns all-or-none; `ground` hex; schedule order.

Erasure: holds no customer data. Staff `sub`s follow the audit log's existing treatment.

## `public.home_hero_slide_state(s public.home_hero_slide, at timestamptz DEFAULT now())` (new, STABLE)

Returns, first match wins:

1. `hidden` - `s.hidden`
2. `leads_nowhere` - `link_kind` set and its target is gone: `category` → no active category with that id; `product` → no product
   with that id that is `active` (a held product is `unavailable`, 102); `promotion` → `promotion_state(...) <> 'live'`
3. `ended` - `ends_at IS NOT NULL AND ends_at <= at`
4. `scheduled` - `starts_at IS NOT NULL AND starts_at > at`
5. `showing`

Both readers call it: the admin list (every slide, with its state) and the storefront (`WHERE … = 'showing' ORDER BY position`).

## Audit (`admin.audit_log`, existing)

`target_type = 'home_hero_slide'`, actions: `home_hero.created`, `home_hero.updated`, `home_hero.deleted`, `home_hero.hidden`,
`home_hero.shown`, `home_hero.reordered` (target = the moved slide), `home_hero.picture_set`, `home_hero.picture_removed`. Detail
holds what changed (field names and before/after words), never a picture's bytes.

## Wire shapes (`@effy/shared-types`, new `home-hero.ts`)

- `HOME_HERO_LIMITS` - `{ eyebrow: 24, headline: 40, supporting: 80, button: 18, query: 60 }` - the one list both the admin
  service and the back-office form use.
- `HomeHeroTarget` = `{kind:"search"; query:string|null} | {kind:"sale"} | {kind:"category"; categoryKey:string} |
  {kind:"product"; productId:string} | {kind:"promotion"; promotionId:string}`.
- `HomeHeroSlideDTO` (shoppers): `{ id, eyebrow|null, headline, supporting|null, button|null, target|null, ground, ink:
  "light"|"dark", glyph, picture: { url, widths: number[], width, height } | null }`.
- `AdminHomeHeroSlideDTO` (back-office): everything above plus `state`, `position`, `hidden`, `startsAt|null`, `endsAt|null`,
  `version`, `link*` ids and names for the editor, `updatedAt`, `updatedBy`.
- `heroInk(ground)` and `heroGlyph(words)` - R3, R5.
- `StorefrontHomeDTO` gains `hero: HomeHeroSlideDTO[]` (required; empty when nothing shows).

## Kotlin (customer app)

`HomeHeroSlideDTO` / `HomeHeroTarget` are generated into `CommerceDto.kt` by `commerce-contract:gen` (the home DTO is already in
the commerce contract). Domain: `HomeHeroSlide(id, eyebrow, headline, supporting, button, target, ground, darkInk, glyph,
picture)` in `features/catalog/domain`, mapped in `CatalogMappers.kt`; `HomeContent` gains `heroSlides`.

## State transitions

```
            hide              show
 showing ─────────▶ hidden ─────────▶ (showing | scheduled | ended | leads_nowhere, by the rules)
 scheduled ──(starts_at passes)──▶ showing ──(ends_at passes)──▶ ended
 any ──(target gone)──▶ leads_nowhere ──(staff change the destination, or it comes back)──▶ by the rules
```
