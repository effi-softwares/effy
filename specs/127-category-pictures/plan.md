# Implementation Plan: Category Pictures (127)

**Spec**: `specs/127-category-pictures/spec.md` · **Created**: 2026-12-03

## Summary

Most of the plumbing exists since 101/086: `category.image_key` (public `categories/` prefix), a presigned upload route in
`catalog`, the media worker's WebP copies (alpha kept), `StorefrontCategoryDTO.imageUrl` + `imageWidths`, and the generated
Kotlin contract already carries `imageWidths`. This feature closes four gaps:

1. **Server check** - `catalog` keeps a category picture only if it is a PNG or WebP with transparency, ≥ 512 px on its longer
   side (`hasImageAlpha` / `readImageDimensions`, as 126's hero check). Read when `imageKey` is set (PATCH category), before the
   write; a refused file is deleted. Codes: `picture_not_clear`, `picture_too_small`, `picture_unreadable`, `not_uploaded`.
   The presign refuses JPEG.
2. **Bulk upload** - back-office › Categories & attributes › **Upload pictures** (page-head action, admin/manager): a dialog over
   `StaticTable` (a capped set: at most 200 files) matching `<key>.png|webp` to active categories, checking each picture in the
   browser (type, size, ≥ 512 px, four clear corners), previews on light and dark, uploads three at a time through the existing
   presign → PUT → PATCH, then re-reads the tree. No new route.
3. **App** - one `CategoryPicture` (core/presentation): the copy for the well's pixel size (`pictureUrl` over `imageWidths`,
   Kotlin twin of `renditionUrl`, held to `media.fixtures.json`), `ContentScale.Fit` with an inset, the well drawn at once, a
   150 ms fade, the icon on error, no shimmer. `PrefetchPictures` enqueues a level's copies when the level is shown. `Category`
   gains `imageWidths`.
4. **Website** - `MediaFrame` gains `fit="contain"` (object-contain with an inset); `CategoryStrip` uses it. The aisle menu keeps
   its 16 px line icons.

No migration, no new route, no contract change. Gateways unchanged. Catalog IAM gains delete on `categories/*`.

## The well (operator, 2026-12-04)

A **squircle**: continuous corners drawn by four cubic curves with control points 12% in from each corner - `CategoryWellShape` in
the app and the `.sf-squircle` mask on the website, one path. Home 84 dp tile with a 60 dp picture; website 84/104 px with a 12%
inset. (Tried first: a 16 pt soft square; the fallback remains the round well with the picture at ~70%.)

## Speed

- A copy, never the original: the app asks for the smallest width ≥ the well's pixel size (72 dp × 3 = 216 → 320); the website's
  `srcset` already does.
- Addresses are immutable (a new upload = a new key) and the CDN serves them `max-age=31536000, immutable` (086); Coil's memory
  and disk caches serve every later visit.
- The well is drawn before the picture: no layout shift, no shimmer.

## Producing the pictures (outside the repo)

`~/Projects/category-icon-kit` (like `~/Projects/avatar-kit`): `prepare.py` takes generated PNGs and a `file → key` map, clears
near-zero alpha haze, trims to the object, pads to a square with an even margin, writes `out/<key>.png` at 1024 px and a review
sheet on light and dark. A picture without real transparency is listed and skipped (regenerate it, or cut it out).

## Constitution check

- Principle III (one backend): routes unchanged; catalog's own service. ✔
- Principle V (layout): a dialog with a table, no cards. ✔
- Principle VI (architecture): repository/service/edge unchanged in shape; the app's picture helper sits in `core`. ✔
- Console rules: `StaticTable` for a capped set (103); the page keeps its tour (106/107) - the new button needs no step.

## Deploy order

`make edge-deploy SERVICE=catalog ENV=dev` (check + IAM) → back-office → customer-web → app. Nothing breaks if the clients go first.
