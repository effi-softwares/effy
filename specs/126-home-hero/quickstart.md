# Quickstart: validating Home Hero (126)

Operator steps run by the user (Claude does not run migrations or deploys).

## Deploy order

1. Commit, then `make db-up ENV=dev` - migration `…_home_hero.sql` (table, checks, state function).
2. `make edge-deploy SERVICE=admin-promotions ENV=dev` - the nine back-office routes (staff gateway 233/300).
3. `make edge-deploy SERVICE=media ENV=dev` - SVG copies (R4).
4. `make edge-deploy SERVICE=storefront ENV=dev` - `hero` on the home answer.
5. Back-office and customer-web deploy as usual (their CI), then the customer app (`make cm-apk`, `make cm-ios-version`).

Until step 4 the website shows the plain blue header (no slides); nothing breaks on the way. ⚠ **The customer app needs step 4 first**: its generated contract makes `hero` a required field, so a build from this tree against a storefront without it cannot read Home. Deploy the storefront before running the app.

## Checks

| # | Do | Expect |
|---|---|---|
| 1 | Back-office › Home hero › New slide: fill every field, pick amber `#F59E0B`, upload a transparent PNG | Preview shows dark words; "Dark words · 9.2 : 1" beside the colour; save works; list shows "Showing" |
| 2 | Choose a mid-grey `#777777` | "Words would be hard to read: 4.4 : 1 at best…" beside the colour; Create/Save disabled |
| 3 | Type a 41st headline character | The counter turns red at 41 / 40; saving is refused, naming the headline |
| 4 | Upload an SVG containing `<script>` | "That SVG can't be used: it carries scripts or links to other files…" (`picture_refused`), file deleted |
| 5 | Upload a clean SVG | Slide shows its glyph until the copies exist, then the picture |
| 6 | Create five slides, drag the 4th to the top | App and website (after reopening Home, ≤ 1 min) show it first |
| 7 | Schedule a slide to start in 2 minutes | Listed "Scheduled"; shoppers see it after the start (next time Home is shown) |
| 8 | Point a slide at a product, then hold the product | Listed "Leads nowhere"; gone from Home |
| 9 | Open the same slide in two tabs, save in both | Second save: "Someone else changed this slide while you were editing…" and the form shows the newer version |
| 10 | Hide every slide | App and website show the blue header with address/effy., bell, search |
| 11 | Promotions › Groups › home-hero | Note: "The top of Home is now set in Home hero" with a link; Home shows no promotion at the top |
| 12 | Activity (the button in the page head) on Home hero | Every change above, with who and when |
| 13 | Guided tour on Home hero, then on a slide | Five steps on the list and the Preview step on the slide, word for word from the spec; manage-only steps (and the slide tour) hidden for a CSA |

## Automated

- `pnpm --filter @effy/shared-types test` - limits, `heroInk`, `heroGlyph`, target shapes.
- `pnpm --filter @effy/edge-admin test` (+ container tests on local Postgres) - service rules, state function, reorder, 409s.
- `pnpm --filter @effy/edge-storefront test` - `hero` selection and order.
- `pnpm --filter @effy/back-office test` - screens, tours guard, list-screens guard.
- `pnpm --filter @effy/customer-web test` - hero component, skeleton guard.
- Customer app: `./gradlew :shared:testAndroidHostTest` - mapping and the poster's ink from the DTO.
