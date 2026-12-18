# Quickstart: validating 134 (Warehouse Console)

What proves the feature works, locally and then in dev. Shapes: [contracts/](contracts/); schema:
[data-model.md](data-model.md).

## 1. Local checks (Claude runs these; no AWS)

```bash
pnpm --filter @effy/shared-types test            # package-status (8 words), order-stage + fixtures, warehouse-words, categories
pnpm --filter @effy/shared-types commerce-contract:check
pnpm --filter @effy/edge-shared test             # status map, refunds (cant-supply cancel), labels guard, change-map guard
pnpm --filter @effy/edge-shop test && pnpm --filter @effy/edge-orders test && pnpm --filter @effy/edge-admin test
pnpm --filter @effy/edge-commerce test && pnpm --filter @effy/edge-notifications test
pnpm --filter @effy/shop-web test && pnpm --filter @effy/back-office test && pnpm --filter @effy/customer-web test
pnpm --filter @effy/web-kit test && pnpm --filter @effy/emails test && pnpm --filter @effy/legal-content test
pnpm -r typecheck
bash scripts/check-warehouse-words.sh            # new: no user-facing "shop"
bash scripts/check-shop-delivery-words.sh && bash scripts/check-driver-delivery-words.sh
bash scripts/check-no-refresh-timers.sh && bash scripts/mobile-guard.sh && bash scripts/driver-guard.sh
(cd apps/customer-mobile && ./gradlew :shared:testAndroidHostTest)   # OrderStageWords pinned to the fixture
(cd apps/driver-mobile && ./gradlew :shared:compileAndroidMain)      # words renamed, still builds
pnpm --filter @effy/edge-shared exec vitest run src/lib/gateway-capacity.contract.test.ts  # shared 192, staff 201
```

Container tests (local Postgres, per the repo's container-test notes):
- `cant-supply.container.test.ts` (shop): staff and manager both allowed; the order cancelled, this package `cant_supply`,
  the other `withdrawn`; card + points refunded once; promotion use released; **20 simultaneous requests → one refund**
  (SC-003); a departed package → 409 `already_left`; a disputed payment → cancelled, refund `held`; notification rows
  `order_not_supplied` (customer) and `shop_order_cancelled` (the other warehouse only).
- `batch.container.test.ts`: test clock before/after the cut-off; Effy by delivery day, courier by first cut-off after
  payment; late confirmation and day-change shown as changes; buy list sums equal the line sums incl. "check the shelf"
  (SC-001); pack sheets over a **1,000-package** batch page to the end with every package once (SC-002).
- `courier.container.test.ts`: Sent from Ready only, courier only; link rules; link edit without a second notification;
  the customer notified once when the last of two parts is sent; tracking links only then.
- `returns.container.test.ts`: scans at the right / wrong warehouse, repeats, a package complete only when every live bag
  is back (SC-008); hand-over and read rows written once.
- `admin shops`: activation refused without a location; out-of-range and swapped pairs refused; migration fill from
  locality.
- The migration's Up and Down on a copy of dev data (status mapping both ways).

## 2. Operator steps in dev (the user runs these; never Claude)

```bash
make db-up-one ENV=dev                         # 20261219090000_warehouse_console.sql (fills locations, then checks)
SERVICE=shop make edge-deploy ENV=dev          # straight after the migration: it reads the new states
SERVICE=commerce make edge-deploy ENV=dev
SERVICE=orders make edge-deploy ENV=dev
SERVICE=admin make edge-deploy ENV=dev
SERVICE=notifications make edge-deploy ENV=dev # new types and templates
# then push: customer-web, shop-web, back-office (Amplify builds)
make legal-docs ENV=dev                        # refunds-returns v3, driver-privacy v2, driver-terms v2
make gateway-usage ENV=dev                     # expect shared 192, staff 201
# app builds: customer app (OrderStageWords), driver app (words)
```

Use the exact `make` targets in the repo's README if they differ; the order is what matters (B-19).

## 3. The walk (operator, dev)

1. Back-office › Warehouses: open a warehouse, clear its location → refused while active; set "-37.81, 144.96" → saved;
   create one without a location and activate → "Add the warehouse's location before activating it".
2. shop-web shows "Effy Warehouse"; no page says "shop".
3. Before 11:00 pay two orders (one from two warehouses) → Today's batch says "Not final" and grows. After 11:00 →
   "Fixed at 11:00"; Buy list totals and To buy match; print the buy list and the pack sheets (one sheet per package,
   "Not on shelf" lines marked).
4. Pack and label the two-warehouse order in one warehouse → "Waiting for the rest of the order"; back-office names the
   other warehouse; Mark ready in the second → the order is complete.
5. Can't supply as a staff (not manager) user on another order → confirm → customer notified "Order cancelled", refund in
   back-office, the other warehouse's package Cancelled and its staff told.
6. Courier order: pack, Mark ready → on Courier to send → Mark sent with a link → the customer sees "Sent by courier" and
   Track parcel; fix the link → no second notification.
7. Returned bags (with a fixture package in Returning until spec C): scan its bags → returned; a bag of another
   warehouse → "This bag belongs to another warehouse".
8. Today and Insights show no collection runs, "ready before the driver", or "short" figures.
