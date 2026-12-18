# Contract: words - 134

Every word a person reads, once. Code keeps `shop`; people read "warehouse". Customers never read a warehouse.

## Package status (`@effy/shared-types/package-status.ts`) - B-16

| `PackageStatus` | `STATUS_WORD` | `STATUS_TONE` | Detail line (`PackageStatusView.detail`) |
|-----------------|---------------|---------------|------------------------------------------|
| `preparing` | Preparing | muted | - |
| `ready` | Ready | warning | "Back from a failed delivery" (stored `returned`); "Waiting for the rest of the order" is a separate flag, not a detail |
| `with_driver` | With driver | brand | - |
| `delivered` | Delivered | success | - |
| `returning` | Returning | warning | "Coming back to the warehouse" |
| `could_not_deliver` | Could not deliver | destructive | "Dispose of the goods" (warehouse) |
| `sent_by_courier` | Sent by courier | success | - |
| `cancelled` | Cancelled | muted | "Couldn't supply" · "Cancelled by the customer" · "Cancelled by Effy" · "Another part couldn't be supplied" |

`PACKAGE_STATUSES` order (least → most advanced): preparing, ready, with_driver, returning, delivered, sent_by_courier,
could_not_deliver, cancelled. `leastAdvanced`: the least advanced live package; `cancelled` only when all are.

## Customer order stage (`order-stage.ts` + `order-stage.fixtures.json` + `OrderStageWords.kt`)

Added: `sent_by_courier` → label "Sent by courier", note "On its way with the courier". Ranked with `on_the_way` (step 4 of
the track). `returning` and `could_not_deliver` packages read `attempt_failed` until spec C words them.

## Warehouse console words (`@effy/shared-types/warehouse-words.ts`, new)

| Key | Words |
|-----|-------|
| `courierSendByHand` | Courier - send by hand |
| `notOnShelf` | Not on shelf - buy from supplier |
| `cantSupply` | Can't supply |
| `cantSupplyConfirmTitle` | Can't supply this order? |
| `cantSupplyConfirmBody` | This cancels the whole order and refunds the customer in full. This can't be undone. |
| `cantSupplyConfirmAction` | Cancel and refund |
| `waitingForRest` | Waiting for the rest of the order |
| `notFinal` | Not final: orders can still come in until {cutoff} |
| `fixedAt` | Fixed at {cutoff} |
| `addedAfterCutoff` | Added after the cut-off |
| `movedAway` | Moved to {day} |
| `checkShelf` | Check the shelf |
| `toBuyOnly` | To buy only |
| `closedThatDay` | The warehouse is closed that day |
| `sent` | Sent by courier |
| `markSent` | Mark sent |
| `trackingLink` | Tracking link (optional) |
| `trackingInvalid` | Paste the full tracking link, starting with https:// |
| `belongsElsewhere` | This bag belongs to another warehouse |
| `notComingBack` | This bag isn't on its way back |
| `willRetry` | Will be retried |
| `dispose` | Could not deliver - dispose of the goods |
| `noneOnShelf` / `lowOnShelf` | None on shelf / Low on shelf |
| `nothingForDay` | Nothing for this day |

`CANT_SUPPLY_REASONS`: `supplier_out` "Supplier out of stock" · `damaged` "Damaged or unfit" · `discontinued`
"Discontinued" · `other` "Other" (note required).

App name: **Effy Warehouse** (title, manifest `name` and `short_name`). Nav group "Warehouse"; new nav items: "Today's
batch", "Buy list", "Pack sheets" (under Orders), "Courier to send", "Returned bags".

Back-office: nav "Warehouses"; page titles "Warehouses", "{name}" with breadcrumb "Warehouses"; location field "Location"
with "Latitude" / "Longitude" and the helper "Paste as latitude, longitude - for example -37.8136, 144.9631"; refusals as in
[staff-api.md](staff-api.md).

Customer: "Track parcel" (each link), "Tracking will follow by email".

## Tours - B-14, B-15

Words below are copied word for word into `specs/106-guided-tours/spec.md` (shop-web) and
`specs/107-backoffice-guided-tours/spec.md` (back-office), which the tour tests pin. Rewritten tours raise `version` by one.

### shop-web - new tours (version 1)

**BT - Today's batch**

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Page heading and day | One day's work | Every package for this day. Pick another day with the arrows. | |
| 2 | Not final / Fixed | Fixed at the cut-off | Before the cut-off this is a preview and still grows. At the cut-off it's fixed, and the buy list and pack sheets are final. | |
| 3 | The counts | Where the day is up to | How many packages are preparing, ready, sent or cancelled, and how many go with an Effy driver or by courier. | |
| 4 | The first row | A package | Open it to pack it. "Waiting for the rest of the order" means yours is ready and another part isn't yet. | There are rows |
| 5 | Buy list / Pack sheets | Print the day | Print the buy list for the supplier run and one pack sheet per package. | |

**BL - Buy list**

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Page heading | What to buy | Everything in the day's packages, added up by product and size. | |
| 2 | To buy column | To buy | What wasn't on the shelf when the order was paid. "Check the shelf" means the shelf count wasn't known. | |
| 3 | To buy only | Just the shopping | Show only what you need to buy, for the trip to the supplier. | |
| 4 | Print | Print it | Prints this list with the day and whether it was final. | |

**PK - Pack sheets**

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Page heading | One sheet per package | Every package of the day, ready to print in one go. | |
| 2 | Not on shelf mark | Not on shelf | Lines marked "Not on shelf - buy from supplier" come from the buy list, not the shelf. | |
| 3 | Print all | Print all | Prints every sheet, however many there are. | |

**CS - Courier to send**

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Page heading | Courier - send by hand | Packed courier orders waiting to go to the post office, oldest first. | |
| 2 | Address | The address | Write or print it on the parcel. | There are rows |
| 3 | Mark sent | Mark sent | Once it's handed over, mark it sent and paste the tracking link if you have one. The customer is told. | There are rows |
| 4 | Sent | Sent recently | What went in the last two weeks. You can fix a wrong tracking link here. | |

**RB - Returned bags**

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Scan box | Scan returns in | Scan each bag a driver brings back, or type its code. | |
| 2 | Coming back | Coming back | Bags on their way back to this warehouse after a failed delivery. | |
| 3 | Returned | Returned | Bags already in. "Will be retried" goes out again on its next day; "dispose of the goods" won't. | |

### shop-web - rewritten tours (version + 1)

Every row containing "shop" changes "shop" → "warehouse" ("your shop" → "your warehouse", "this shop console" → "this
warehouse console", "Effy Shop" → "Effy Warehouse", "Left the shop" → "Left the warehouse"). In addition:

| Tour | Step | New text |
|------|------|----------|
| W 1 | Title "Welcome to Effy Warehouse" | This is where your warehouse packs Effy's orders, keeps its products right, and sees how it's doing. The tour takes about a minute. |
| W 2 | Find your way | Today is where you start. Orders holds the day's batch, the buy list and pack sheets; Catalog holds your products and stock; Insights shows how the warehouse is doing. |
| W 6 | Search and commands | …such as "New product" or "Print pack sheets"… (otherwise unchanged) |
| T 2 | How the day is going | Today's batch: preview until the cut-off, then fixed. The counts show where it's up to. |
| T 3 | Needs you | Your work, most urgent first: what to pack, courier parcels to send, bags coming back. Each count opens its list. |
| T 5 | Today's batch (title and target) | Every package in today's batch, after it leaves your hands too, in the same words as the order page. |
| T 8 | Quick actions | Shortcuts to what you start most: a new product, receiving stock, the buy list, or exporting orders. |
| T 9 | Print pack sheets | One pack sheet for every package in today's batch. |
| OQ 2 | Awaiting pick | Paid orders nobody has started yet, soonest delivery day first. Open one to start picking. |
| OQ 4 | Ready | Packed, labelled and waiting for the Effy driver, or on Courier to send. |
| OQ 5 | Left the warehouse | Today's orders that have already gone with a driver or by courier. |
| OD 2 | The next step | One button for what comes next: Start picking, then Mark ready once every line is in and every bag is packed and labelled. |
| OD 4 | Can't supply | If you can't supply something, even from a supplier, choose Can't supply. The whole order is cancelled and the customer refunded in full. |
| OD 10 | (removed - no warehouse refunds) | |
| P 4 | Stock | How many you have of each size. Customers can still buy when it runs out; the shortfall goes on the buy list. |
| A 1 | Switch off what you can't get | Take a size off sale when you can't get it any more. It's instant, and no review is needed. |
| A 2 | Needs a look first | Sizes with none or little on the shelf come first. They still sell; the shortfall goes on the buy list. |
| IV 1 | Your three measures | Found rate, couldn't supply and time to ready. Open one for its chart. |
| IV 2 | Look closer | When you're slowest and how long orders take. |
| IV 3 | (removed - units short are no longer counted) | |
| TM 3 | Manager or Staff | Managers can also run the team and get the alerts meant for managers. Staff do the everyday work. |

### back-office (`specs/107-backoffice-guided-tours/spec.md`)

`shops` → **`warehouses`** (v1) and `shop` → **`warehouse`** (v1): the old tours' steps with "shop" → "warehouse", plus on
`warehouse` a step "Location - Where the warehouse is, in latitude and longitude. A warehouse can't be active without
one; drivers' routes start from it." pointing at the Location field. Every other back-office tour whose words say "shop"
raises its version with the same replacement; the order tour's package step reads "Each warehouse's part of the order and
where it's up to. Couldn't supply shows who and why."
