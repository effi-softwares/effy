# Melbourne delivery setup (dev seed)

What `make seed-delivery ENV=dev` puts in the database and why. The seed is
[`db/seeds/047_delivery_dev.sql`](../../db/seeds/047_delivery_dev.sql); change the two together. The values are the
warehouse PRD's launch values ([docs/prd/2026-12-warehouse-prd.md](../prd/2026-12-warehouse-prd.md) §4) and the model is
spec [133](../../specs/133-delivery-days-checkout/spec.md).

**Everything is on Effy's clock** (`Australia/Melbourne`, dev's operating zone).

## 1. The model in one picture

```
 Customer pays  ──before 11:00──►  delivered TODAY
                ──after 11:00───►  the NEXT delivery day   (or a later day the customer chooses, up to 7 days ahead)

 a day is skipped when it is: a closed weekday · a closed date · full (1,000 orders) · a closed day of a warehouse in the basket
```

There are no windows, slots, "any time", same-day/standard sections or surcharges. A chosen later day costs the same.

## 2. Settings (back-office › Settings › Delivery days)

| Setting | Value | Meaning |
|---|---|---|
| Cut-off | 11:00 | paid before it → today; after → the next delivery day |
| Daily order limit | 1,000 | Effy-delivered orders a day (paid + being paid); courier orders are not counted |
| Days ahead | 7 | the furthest day a customer may choose |
| Delivery attempts | 3 | used by spec C (failed deliveries) |
| Closed weekdays | none | delivers seven days a week |
| Closed dates | 25 Dec 2026, Good Friday and Anzac Day 2027, 25 Dec 2027 | never offered |

## 3. Pricing (back-office › Settings › Delivery fees)

**Pricing point**: Fishermans Bend, Port Melbourne (-37.826, 144.925). Each listed postcode's distance is the straight line
from here to its main locality. It is not a hub.

**Effy plan - Melbourne launch 2027 (active)**: base $8.00; distance ≤6 km +$0 · ≤10 +$1 · ≤15 +$2 · ≤20 +$3.50 · ≤30 +$5
· beyond +$8; weight (whole order) ≤10 kg +$0 · ≤20 +$1.50 · ≤30 +$3 · ≤45 +$5 · ≤70 +$8 · ≤100 +$12 (heavier: +$12);
rounded up to $0.50, between $8 and $25; free from $99; +$5 small-order fee under $40.

Worked examples: 8 km, 6 kg, $35 → $8 + $1 = $9.00 + $5.00 small order. 12 km, 14 kg, $85 → $8 + $2 + $1.50 = $11.50.
$120 anywhere → free.

**Courier plan - Australia Post parcels 2027 (active)**: per parcel. Each warehouse's items travel separately; a parcel is
at most 22 kg (heavier shares are split evenly). Each parcel: $11.50 + ≤0.5 kg +$0 · ≤3 +$6.50 · ≤5 +$12.50 · ≤10 +$18.50 ·
≤22 +$26.50; the sum rounded up to $0.50, between $11.50 and $150 (step, floor and cap are placeholders to confirm); no
free delivery. Shown to the customer as one "Courier delivery" line, never a parcel count.

**Courier delivery**: on, "usually 3-5 business days". Offered only to postcodes off the list that the place data knows.

**Cost model** (simulator only): driver $36/h + van $18/h at 5 drops an hour = about $10.80 a drop.

A draft **Christmas peak 2027** (free from $150) is there to try in the simulator.

## 4. Coverage

One flat list of 86 Melbourne postcodes (0.9-20.2 km from the pricing point). No groups, no per-postcode switches.

## 5. Not seeded, on purpose

- **Legal name and ABN** for tax invoices: real identifiers the business supplies.
- **Drivers**: Cognito accounts, added in back-office › Drivers.
- **Vans**: `make seed-fleet ENV=dev` (`db/seeds/fleet_dev.json`).

## 6. How to run it

```
make load-localities ENV=dev CSVREL=db/reference/au-localities-full.csv REPLACE=1   # once: the whole country
make purge-orders ENV=dev                                                            # if any order exists
make seed-delivery ENV=dev
```

- It refuses to run while any order exists, and without the Victorian localities (no distance is ever guessed).
- It is safe to run again: the list, the plans and the closed dates are replaced.
- It prints the list's size and distance range and the plans with which are active.
