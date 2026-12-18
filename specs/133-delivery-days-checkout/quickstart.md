# Quickstart: validating 133 (Delivery Days and Checkout)

What proves the feature works, locally and then in dev. Shapes are in [contracts/](contracts/) and the schema in
[data-model.md](data-model.md); this guide does not repeat them.

## 1. Local checks (Claude runs these; no AWS)

```bash
pnpm --filter @effy/shared-types test                # delivery-day words + fixtures, delivery-type, fee labels
pnpm --filter @effy/shared-types commerce-contract:check
pnpm --filter @effy/edge-shared test                 # days.ts (F1 table), engine (F2/F3), availability, guards
pnpm --filter @effy/edge-commerce test
pnpm --filter @effy/edge-admin test
pnpm --filter @effy/edge-orders test
pnpm --filter @effy/edge-fleet test && pnpm --filter @effy/edge-driver test && pnpm --filter @effy/edge-shop test
pnpm --filter @effy/customer-web test && pnpm --filter @effy/back-office test && pnpm --filter @effy/shop-web test
pnpm -r typecheck
bash scripts/check-shop-delivery-words.sh && bash scripts/check-driver-delivery-words.sh
bash scripts/mobile-guard.sh && bash scripts/check-no-refresh-timers.sh
(cd apps/customer-mobile && ./gradlew :shared:allTests)   # DeliveryDayWords pinned to the fixtures
(cd apps/driver-mobile && ./gradlew :shared:compileKotlinMetadata)  # still builds, untouched
```

Container tests (local Postgres per the repo's container-test notes): `checkout.container.test.ts` (refusals, day hold),
`days.container.test.ts` (**50 concurrent intents for 10 places → exactly 10 held**, 20 runs; SC-002), `fee.container.test.ts`
(≥ 200-case grid through quote, intent and simulator; SC-003), `finalize` (to-buy quantities, shelf never below 0),
`delivery-day.container.test.ts` (staff change, refusals, activity, notification row), `erasure.container.test.ts`.

The F1 table (SC-001) is a unit test in `days.test.ts` using `test-clock.ts`: 10:59 / 11:00 / 11:01; closed weekday;
closed date; full day; warehouse closed day; warehouse pause starting tomorrow; the April and October DST Sundays;
days-ahead 0 and 30; nothing open for 60 days.

## 2. Operator steps in dev (the user runs these; never Claude)

```bash
make purge-orders ENV=dev DRY_RUN=1      # preview
make purge-orders ENV=dev                # dev orders are dummy (FR-038)
make db-up-one ENV=dev                   # 20261218090000_delivery_days.sql (refuses while orders exist)
make seed-delivery ENV=dev               # launch values, plans, postcode list (rewritten 047)
for s in admin orders fleet fleet-review driver shop notifications commerce storefront; do
  make edge-deploy SERVICE=$s ENV=dev
done
# then the web apps through their CI (customer-web, back-office, shop-web) and a customer app build
make gateway-usage ENV=dev               # staff gateway drops by ~45 routes
```

## 3. Walk (dev)

| # | Do | Expect |
|---|----|--------|
| 1 | Before 11:00, listed postcode, check out | "Arrives today", countdown; pay; order, receipt email and order page say "Arrives today" |
| 2 | Back-office › Settings › Delivery days: cut-off to a minute from now; wait | The step changes to "Arrives tomorrow" without a reload; Pay with the stale screen → refused, new day shown |
| 3 | "Choose another day", pick Saturday | Same fee; order says "Arrives Sat …" |
| 4 | Daily limit 1, place one order, open checkout as a second customer | Today not offered; next day shown |
| 5 | Add 25 Dec as a closed date | Not offered; the page reports paid orders on that day |
| 6 | Pause a warehouse | Its products show unavailable; a checkout that showed them is refused |
| 7 | Unlisted postcode, courier switch on | Courier panel, one "Courier delivery" line, Pay disabled until accepted |
| 8 | Courier switch off | Refusal sentence |
| 9 | Buy 6 of a size with 2 on the shelf | Paid; shelf 0; order item to-buy 4 (order page / data) |
| 10 | Delivery fees: copy the Effy plan, free over $120, simulate, activate | Simulator shows fee and cost per drop ($10.80); next quote uses it |
| 11 | Coverage: add, import, remove, check postcodes; move the pricing point | Distances recomputed; checker answers as checkout |
| 12 | Order page › Change day | Only open days; the log records it; the customer gets "Your delivery day changed" |
| 13 | Search every customer surface and back-office | No window, slot, ASAP, Same-day/Standard, surcharge or courier-service wording (SC-008) |
