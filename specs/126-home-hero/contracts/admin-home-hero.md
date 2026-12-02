# Contract: back-office Home hero routes (staff gateway, `admin-promotions` stack)

All routes: back-office sign-in (staff authorizer). **Read** = any active staff member; **manage** = `admin` or `manager`
(`canManagePromotions`, R6). Errors use the admin service's existing shape `{ code, message, fields? }`.

| # | Method & path | Who | Body → answer |
|---|---|---|---|
| 1 | `GET /admin/v1/home-hero/slides` | read | → `{ slides: AdminHomeHeroSlideDTO[], showing: number }`, in `position` order, every state |
| 2 | `POST /admin/v1/home-hero/slides` | manage | `HomeHeroSlideInput` → `201 AdminHomeHeroSlideDTO` (added at the end of the order) |
| 3 | `GET /admin/v1/home-hero/slides/{id}` | read | → `AdminHomeHeroSlideDTO` |
| 4 | `PUT /admin/v1/home-hero/slides/{id}` | manage | `HomeHeroSlideInput & { version }` → `AdminHomeHeroSlideDTO` |
| 5 | `DELETE /admin/v1/home-hero/slides/{id}?version=N` | manage | → `204`; the picture's files are deleted (versions included) |
| 6 | `POST /admin/v1/home-hero/slides/{id}/actions` | manage | `{ action: "hide" \| "show", version }` → `AdminHomeHeroSlideDTO` |
| 7 | `PUT /admin/v1/home-hero/order` | manage | `{ ids: string[] }` (every slide, new order) → `{ slides: AdminHomeHeroSlideDTO[] }` |
| 8 | `POST /admin/v1/home-hero/slides/{id}/picture` | manage | `{ step: "upload", contentType, fileSize }` → `{ uploadUrl, storageKey }`; then `{ step: "confirm", storageKey, version }` → `AdminHomeHeroSlideDTO`; `{ step: "remove", version }` → `AdminHomeHeroSlideDTO` |
| 9 | `GET /admin/v1/home-hero/activity` | read | the activity drawer's query (104: search, type, dates, paging, CSV) → `activityResponse` |

`HomeHeroSlideInput`: `{ eyebrow?, headline, supporting?, button?, link?: { kind, query?, categoryId?, productId?, promotionId? },
ground, startsAt?, endsAt? }`.

Refusals:

| Status | `code` | When |
|---|---|---|
| 422 | `validation_failed` | a limit (`HOME_HERO_LIMITS`), a missing button with a destination, a destination's id unknown, `endsAt <= startsAt` - `fields` names each |
| 422 | `colour_unreadable` | `heroInk(ground)` is null - message gives the best ratio reached |
| 422 | `picture_refused` | wrong kind, too small (< 800 px longer side), no transparency (raster), unsafe SVG (R4), > size limit |
| 409 | `slide_changed` | `version` is not the stored one - nothing is written; the editor re-reads the slide (route 3) and shows the newer version |
| 409 | `order_changed` | the reorder's ids are not exactly the stored set |
| 404 | `not_found` | no such slide |
| 403 | `forbidden` | read-only staff calling a manage route |

Every write: one transaction, audit row (data-model), then `announce({ scope: "ops", kind: "promotions" })` after commit.

# Contract: shoppers (shared gateway, no new route)

`GET /storefront/v1/home` → `StorefrontHomeDTO` gains **`hero: HomeHeroSlideDTO[]`**: the slides whose state is `showing`, in
order; `picture`: a raster as its original plus `widths`; a vector only as its largest WebP copy with `widths: []` (so no client can derive the SVG), and absent until the copies exist; `target` resolved to keys
(`categoryKey`) as banners are. Cache unchanged (≤ 60 s). The `home-hero` promotion group is no longer requested by either
client.
