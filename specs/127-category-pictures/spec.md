# Feature Specification: Category Pictures

**Feature Branch**: `127-category-pictures`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "Categories and sub-categories are drawn with flat icons. Give them realistic 3D pictures with a truly clear background and a very subtle shadow, like the Home hero art. Back-office must support setting those pictures - one at a time and many at once - and the customer app and website must draw them beautifully, fast, reliably and without lag."

## Background

Every aisle the shopper sees - "Shop by aisle" on Home, and each level of the aisle browser - is drawn today as a flat line icon in a grey well. Staff could already attach a picture to a category (101), but the app cropped it to fill the well, loaded the full-size original and showed a shimmer while it came, and nothing required the picture to have a clear background, so a photograph sat in the well as a square. The operator is producing a set of realistic 3D cut-out pictures, one per category (about 750), and wants them to look like one family: whole objects on a clear background, sitting in the well, never cut off.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Staff upload many pictures at once (Priority: P1)

Staff have a folder of pictures, each file named after its category's key (`bakery.png`). In Categories & attributes they choose Upload pictures, pick the files, see each one matched to its category with a preview on light and dark, and upload them all.

**Why this priority**: About 750 pictures cannot be uploaded one at a time.

**Independent Test**: Upload five named files; each category shows its new picture; a misnamed file and a picture without a clear background are listed as not uploaded, with the reason.

**Acceptance Scenarios**:

1. **Given** files named after category keys, **When** staff choose them, **Then** each row shows the category's path, the picture on a light and a dark ground, and whether it replaces a picture the category already has.
2. **Given** a file whose name matches no category, **When** it is listed, **Then** it is marked "No category has this key" and is not uploaded.
3. **Given** a picture with no clear background, smaller than 512 pixels, or not a PNG or WebP, **When** it is listed, **Then** it is marked with that reason and is not uploaded.
4. **Given** staff press Upload, **When** the uploads run, **Then** each row shows its progress and result, a failure never stops the others, and the tree shows the new pictures when they finish.

---

### User Story 2 - Shoppers see whole 3D pictures, without lag (Priority: P1)

A shopper opening Home sees each aisle's picture whole, sitting in its round well; in the aisle browser each level's tiles show their pictures the same way. Pictures appear at once on later visits, and while one loads the well is already drawn - nothing jumps or shimmers.

**Why this priority**: The point of the feature.

**Independent Test**: With pictures on a few departments, open Home and the aisle browser in the app and on the website, in light and dark: each picture is whole (never cropped), the same size as its neighbours, and a category without a picture still shows its icon.

**Acceptance Scenarios**:

1. **Given** a category has a picture, **When** it is shown in Shop by aisle or the aisle browser, **Then** the whole picture is drawn inside its well, never cropped.
2. **Given** a picture is loading, **When** the shopper looks, **Then** the empty well is drawn in its place and the picture fades in; no shimmer.
3. **Given** a picture fails to load, **When** the shopper looks, **Then** the category's icon is drawn instead.
4. **Given** a picture was seen before, **When** the shopper comes back, **Then** it is drawn at once from the device.
5. **Given** the app opens an aisle, **When** its sub-aisles are listed, **Then** their pictures are fetched before they scroll into view.

---

### User Story 3 - Only clear-background pictures are accepted (Priority: P2)

Whichever way a picture is uploaded - one at a time on a category's General tab or many at once - the platform keeps it only if it is a PNG or WebP with a clear background, at least 512 pixels on its longer side.

**Independent Test**: Upload a JPEG, a PNG with no transparency and a 300-pixel PNG; each is refused with its reason and the category keeps its previous picture.

**Acceptance Scenarios**:

1. **Given** staff upload a picture without transparency, **When** it is saved, **Then** it is refused ("no clear background") and the file is removed.
2. **Given** staff upload a picture under 512 pixels, **When** it is saved, **Then** it is refused ("too small").

### Edge Cases

- A picture is replaced: shoppers see the new one on their next read (a new picture has a new address; the old address is never reused).
- A category without a picture keeps its icon everywhere.
- The website's aisle menu and the app's small icon rows keep their line icons: a 16-pixel 3D picture is unreadable.

## Requirements *(mandatory)*

- **FR-001**: Back-office MUST let staff upload many category pictures in one go, matching each file to the category whose key is the file's name.
- **FR-002**: Back-office MUST show, before uploading, each file's category, a light and dark preview, and any reason it will not be uploaded.
- **FR-003**: The platform MUST keep a category picture only if it is a PNG or WebP with transparency, at least 512 pixels on its longer side; anything else is refused and deleted.
- **FR-004**: The app and the website MUST draw a category picture whole (never cropped), inside its well, with the well drawn while the picture loads.
- **FR-005**: The app and the website MUST load a copy sized to the screen, never the original.
- **FR-006**: The app MUST fetch the pictures of a level's categories when the level is shown.
- **FR-007**: A picture that cannot be loaded MUST fall back to the category's icon.

## Success Criteria *(mandatory)*

- **SC-001**: Staff can upload 100 named pictures in one action.
- **SC-002**: On a second visit, aisle pictures appear with no visible loading.
- **SC-003**: No aisle picture is ever cropped.
- **SC-004**: A category picture sent to a phone is at most about 640 pixels wide (typically 20-40 KB).

## Assumptions

- The pictures themselves are produced outside the platform (see plan.md, "Producing the pictures").
- The "a row shows pictures only when all of its categories have one" rule is not part of this feature: during the pilot only some categories have pictures.
