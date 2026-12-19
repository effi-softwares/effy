# Contract: words (135)

One source per audience; twins pinned to fixtures as today. "Warehouse" everywhere a person reads a fulfilment place (134's
guard). No "hub", "collection", "round", "At hub", "Out for delivery" for drivers or staff (`check-driver-delivery-words.sh`,
`check-shop-delivery-words.sh`).

## Package words (B, unchanged)

Preparing · Ready · With driver · Delivered · Returning · Could not deliver · Sent by courier · Cancelled. C only writes
the states. Staff screens show "With driver - {name}".

## Customer order stage (`order-stage.ts` + `OrderStageWords.kt`, `order-stage.fixtures.json`)

| Stage | Label | Note |
|-------|-------|------|
| `on_the_way` | On the way | Out for delivery *(unchanged)* |
| `attempt_failed` | Delivery attempt failed | We couldn't deliver it. We'll try again on the next delivery day. |
| `could_not_deliver` (new) | Couldn't be delivered | We're refunding your items. |

Shown in place of "On the way", like `attempt_failed`. The new day after a failed attempt is the order's delivery day line
("Arrives Fri 19 Dec", A's words).

## Customer notifications (`catalogue.ts`)

| Type | Title | Body |
|------|-------|------|
| `order_out_for_delivery` | On the way | Your order is on the way. |
| `order_delivered` | Delivered | Your order has been delivered. |
| `order_delivery_failed` | We couldn't deliver your order today | We'll try again on the next delivery day. |
| `order_delivery_changed` (A, retry) | Your delivery day changed | Tap to see the new day. *(A's words)* |
| `order_running_late` | Your order is running late | We'll be in touch. |
| `order_not_delivered` (new, important, email) | We couldn't deliver your order | We're refunding your items. |

Email `order-not-delivered`: the attempts made, the items refunded and the amount, "The delivery fee is not refunded",
help link. No warehouse name.

## Driver notifications

| Type | Title | Body |
|------|-------|------|
| `route_assigned` | Your route is ready | {n} drops · first pickup {warehouse} |
| `route_changed` | Your route changed | {n} drops now |
| `route_withdrawn` | Your route was withdrawn | It is no longer yours to do. |
| `driver_routes_today` | You have a route today | Open Today to see it. |

Kept: `vehicle_cleared`, `vehicle_changed`, `duty_ended`, `driver_test`, PIN, `driver_message`. Deleted: `run_*`,
`returns_due`, `delivery_report_closed`, `package_hold_settled`.

## Warehouse notification

`shop_bag_missing` - "A bag wasn't found at pickup" / "Order {number}: find the bag and mark the package Ready again."

## Driver app (Kotlin strings; guarded)

Today: "Next run {time}" · "No route yet" · "No more runs today" · "Route {n} · {drops} drops · {km} km · about {h m}".
Stops: "Pick up at {warehouse}" · "Scan every bag" · "{x} of {y} bags" · "Bag not here" (reasons "Not found",
"Damaged") · "Deliver to {address}" · "Can't deliver" · reasons "Nobody home", "Wrong address", "Customer refused",
"Access blocked", "Other" · "Return to {warehouse}" · "Hand the bags to the warehouse to scan" · "Open in Maps".
Location (asked at every duty start while not allowed; "Location is off - turn it on so we can plan your next route" if
switched off on duty, never blocking): "Share your location while you're on duty" / "Effy uses it only to plan your next route today. It's not shared
with customers or kept after your shift." Refusals: `parcels_unaccounted` "Scan or report every bag first",
`pickups_first` "Finish your pickups first", `route_unfinished` "Finish your route first - you still have bags".

## Back-office

Nav: Dispatch, Exceptions (Operations group). Settings › Routing. Run states: "Not planned yet", "Planned at {time}",
"Planned late at {time}", "Could not plan: {reason}" (`quarters_not_set` "drivers' quarters are not set",
`settings_missing`, `failed` "something went wrong - try Plan now"). Waiting reasons: "Waiting for the rest of the order
({warehouse})", "No driver free", "No van can carry it", "Too many stops", "Not enough shift time left", "No location for
this postcode". Start: "From quarters" · "From driver's location" · "Location not shared". Exceptions lists: "Not
delivered today" · "Retrying" · "Could not deliver"; "Bags not back"; retrying why: "Failed drop", "Route ended", "Bag
missing at pickup"; not delivered: "Last run not planned". Run reason `missed`: "Not planned on its day". Actions: "Move to next delivery day", "Cancel and
refund", "Move drop", "Re-plan run", "Plan now", "End route".

## Driver app: off duty with an unstarted route

"Go off duty? Your route hasn't started - it will go back to dispatch." (confirm sheet)

## Tours

Back-office new: `dispatch`, `route`, `exceptions`, `routing` (v1); raised: `delivery-days` (run times step), `drivers`
(no clearances). Spec 107's tables updated; 60 → 64 tours.
