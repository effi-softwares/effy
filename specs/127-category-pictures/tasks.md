# Tasks: Category Pictures (127)

**Input**: `specs/127-category-pictures/` - spec.md, plan.md. `…/mobile` = `apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile`.

## Phase 1: Server (US3)

- [X] T001 Keep a category picture only if it is a PNG/WebP with transparency, ≥ 512 px; refuse and delete otherwise - `checkCategoryPicture` in `apis/edge-api/catalog/src/taxonomy/images.ts`, called by `service.update` before the write; the presign refuses JPEG
- [X] T002 [P] Tests for T001 in `apis/edge-api/catalog/src/taxonomy/images.test.ts`
- [X] T003 [P] Catalog IAM: delete (and list versions) on `categories/*` and `renditions/categories/*` in `apis/edge-api/catalog/serverless.yml`

## Phase 2: Back-office (US1, US3)

- [X] T004 Pure matching (`matchPictureFiles`) and the browser picture check (`readPicture`) in `apps/back-office/src/features/taxonomy/pictures.ts`, tests in `pictures.test.ts`
- [X] T005 `UploadPicturesDialog` (StaticTable, light/dark previews, three at a time) and the page-head action in `TaxonomyScreen.tsx`
- [X] T006 General tab: PNG/WebP only, the browser check before upload, a whole-picture preview on light and dark, corrected help text; new refusal words in `errorText.ts`

## Phase 3: Website (US2)

- [X] T007 `MediaFrame` `fit="contain"`; `CategoryStrip` draws category pictures whole

## Phase 4: App (US2)

- [X] T008 `renditionUrl` / `pictureUrl` in `…/mobile/core/image/Renditions.kt`, test against `media.fixtures.json` cases
- [X] T009 `Category.imageWidths` (mapper), `CategoryShortcut.imageWidths`
- [X] T010 `CategoryPicture` + `PrefetchPictures` in `…/mobile/core/presentation/CategoryPicture.kt`; used by `EffyCategoryShortcut` (Home) and `AisleTile` (aisle browser), each level prefetched

## Phase 5: Pictures and records

- [X] T011 `~/Projects/category-icon-kit` (outside the repo): `prepare.py`, the pilot map, `out/<key>.png`, review sheet
- [X] T012 FEATURE-HISTORY entry; CLAUDE.md feature line
- [ ] T013 Operator: deploy (`SERVICE=catalog`, back-office, customer-web, app build), upload the pilot set, walk Home + aisle browser in light and dark
