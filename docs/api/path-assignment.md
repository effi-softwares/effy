# Service Assignment Rule - which service does a new endpoint belong to?

Effy has **one backend**: serverless TypeScript services under `apis/edge-api/`, reached through
**three HTTP gateways** - the **shared** gateway (customer, shop, driver, public), the **staff**
gateway (back-office) and the **catalogue** gateway (back-office catalogue and stock: `catalog`,
`inventory-staff`) (constitution v4.1.0, Principle III; features 075 and 124). Every endpoint is
assigned to exactly **one service**, every service stack to exactly **one gateway**, and the owning
feature's `plan.md` records both and why.

> **History.** Until feature 070 the backend was two paths - an always-on Go service (the "fast"
> path) for shopper traffic and this serverless fleet (the "cold path") for everything
> else - and this document chose between them. 070 retired the Go service. Plans from 004 to 069
> that record a choice between the two as their "Path:" are history, not live law.

## The rule

Ask, in order:

1. **Whose credential does the route take?** That decides the **gateway** and narrows the service:

   | Credential | Gateway |
   |---|---|
   | back-office staff | **staff** (the catalogue and back-office stock: **catalogue**, 124) |
   | customer, shop, driver, or none (public) | **shared** |

   A service holds one audience where it can. An authorizer is per-route and all-or-nothing, and the
   staff gateway has only one - so a back-office route cannot be put on the shared gateway, or the
   other way round, even by mistake: `gateway-placement.contract.test.ts` fails.
2. **Which domain owns the data it writes?** Put the route with the code that already owns the
   rule. A rule has exactly one implementation.
3. **Is the capability used by two audiences on two gateways?** Then it is **one service, two
   stacks**: a second `serverless.<name>.yml` in the same directory, attached to the other gateway,
   bundling the same handlers. `inventory` is the model (`serverless.yml` for shops,
   `serverless.staff.yml` for back-office). Never a second directory, never the rule written twice.
4. **Would it take the service past its limits?** A service is one CloudFormation stack, capped at
   500 resources (roughly five per route). A new domain, or a service nearing the cap, gets a new
   `apis/edge-api/<service>/` - and a line in the placement table of
   `gateway-placement.contract.test.ts`, which refuses a stack nobody has placed.

### Three examples

| New capability | Service | Gateway | Why |
|---|---|---|---|
| A back-office screen to edit the delivery-day settings | `admin` (delivery configuration) | staff | staff credential; `admin` owns delivery configuration |
| A customer route listing the days they may choose | `commerce` (checkout) | shared | customer credential; checkout sells the day |
| "Mark a product unavailable", used by shops for their own shop and by staff for any shop | `inventory` - shop route in `serverless.yml`, staff route in `serverless.staff.yml` | shared **and** staff | two audiences, one stock rule: two stacks, one source |

## When a gateway nears its ceiling

A gateway holds at most **300 routes** and **300 integrations** (one per function). The route limit can
be raised by a quota request; **the integration limit cannot**, so it is the one that binds. A new
service on the same gateway adds no room.

On 2026-10-08 the shared gateway reached both. The deployment that found out was refused half-way and
completed only by merging two routes into one (074) - a contract changed to fit a counter. That is the
thing this section exists to prevent.

| Fullest limit | What it means | What to do |
|---|---|---|
| under 75% | room | nothing |
| **75%** (warning alarm) | room for a feature or two | **Plan.** Decide now what will move, while nothing is urgent. Write it into the next feature's plan. |
| **90%** (critical alarm; `make gateway-usage` exits non-zero) | the next feature may be refused | **Stop adding routes to that gateway** until something has moved. |
| 100% | deployments are refused | Too late to plan; see the options below, in order. |

The options, in the order to consider them:

1. **Split a mixed-audience service by gateway** (rule 3 above) if one is still mixed.
2. **Move an audience to its own gateway.** This is what 075 did for back-office. It needs a
   **constitution amendment first** - a third gateway is not a plan-level decision - and a client that
   can change its base address (a website: easy; a released mobile app: every installed copy keeps the
   old address, so its routes must be forwarded for as long as old versions are in use).
3. **Request a route-quota increase** - only useful where one function already serves several routes,
   because integrations still cap at 300.

Not options:

- ⚠ **Merging routes to fit.** It changes a public contract to satisfy a counter, and buys one route.
- ⚠ **One function per service with an internal router.** It removes the limit, and with it
  per-route authorizers, per-function permissions and timeouts, and every guard that reads the stack
  files. A far larger change than the problem.
- ⚠ **Raising the constant in the capacity test.** The provider does not read it.

See the numbers: `make gateway-usage ENV=<env>` (deployed) · `pnpm --filter @effy/edge-shared test`
(about to be deployed).

## The services

| Service (stack) | Gateway | Audience | Owns |
|---|---|---|---|
| `storefront` | shared | public | catalogue reads, search, facets, promotions, serviceability, localities |
| `commerce` | shared | customer (+ public cart preview/policy and the payment webhook) | saved items, lists, cart, promo, checkout, payment, customer order reads, customer cancel and refund request |
| `customer` | shared | customer (+ a few public account routes) | profile, addresses, password, sessions, closure, feedback, newsletter, devices, receipt resend |
| `shop` | shared | shop | the warehouse console (134; code name `shop`): the day's batch, buy list, pack sheets, packing, can't supply, courier to send, returned bags, products, insights |
| `inventory` | shared | shop | stock - a shop managing its own |
| `inventory-staff` (same source as `inventory`) | **staff** | back-office | stock - staff managing it on a shop's behalf (`/inventory/v1/admin/…`) |

> **098 - stock is per variant.** The per-item stock routes name a variant: `/inventory/v1/variants/{variantId}/stock[...]`
> (shop) and `/inventory/v1/admin/shops/{shopId}/variants/{variantId}/stock[...]` (staff). The cart's per-line routes
> are keyed by `{variantId}` (`/commerce/v1/cart/items/{variantId}`, `/commerce/v1/cart/saved/{variantId}`); saved items
> and lists stay keyed by `{productId}`. One new shop route: `POST /shop/v1/products/{id}/variants/{variantId}/state`
> (`shop`, shared gateway). Renames replaced routes one for one - no gateway integrations were added by them.

> **102 - the back-office product catalogue.** `catalog` (staff) gained 14 routes: `GET /catalog/v1/products`,
> `GET`/`PATCH /catalog/v1/products/{productId}`, `POST /catalog/v1/products` (Effy creates for a shop),
> `POST …/{productId}/media`, `…/hold`, `…/release`, `…/variants/{variantId}/state`, `POST /catalog/v1/products/bulk`,
> and `POST`/`GET /catalog/v1/imports`, `GET /catalog/v1/imports/template`, `GET /catalog/v1/imports/{importId}`,
> `POST /catalog/v1/imports/{importId}/create` - plus the route-less `productImportWorker` (SQS). Staff 189 → 203/300.

> **101 - the category-driven catalogue.** Product types are gone. `admin`'s 18 `/admin/v1/catalog/…` schema routes
> were deleted; `catalog` (staff) gained 14 `/catalog/v1/taxonomy/…` routes (categories, move, status, picture,
> resolved form, attachments, attribute library), `PUT /catalog/v1/products/{productId}/placements` and
> `GET /catalog/v1/products/missing-details`, and lost the two GST bulk routes (staff −4 net). `shop` (shared)
> replaced `GET /shop/v1/catalog/schema` with `GET /shop/v1/catalog/categories` and
> `GET /shop/v1/catalog/categories/{id}/form` (+1).

> **106 - guided tours.** `shop` (shared) gained `GET` and `PATCH /shop/v1/me/tours`: the caller's own record of which
> console tours they have been offered (shared 165 → 167/300).
>
> **107 - back-office guided tours.** `admin` (staff) gained `GET` and `PATCH /admin/v1/me/tours`, the same pair for a
> back-office person (audience `admin` in the same table; staff 208 → 210/300).
>
> **Back-office settings redesign (2026-11-03).** `admin` (staff) gained `GET /admin/v1/staff`: everyone with a
> back-office record, for Settings › Team and access, admin only from the staff record (staff 210 → 211/300). `fleet`'s
> `PUT /fleet/v1/delivery-days` gained two optional fields (`planningLeadMin`, `perStopAllowanceMin`) - no new route.
>
> **112 - back-office messages.** A new stack, `admin-messages` (staff), from the `admin` source: 13 routes under
> `/admin/v1/messages…` (list, create, read, edit, audience count, picture, test, send, cancel, stop, withdraw, activity,
> received). Sending is the route-less `messages` worker in `notifications`. Staff 218 → **231/300 (77%), past the 75%
> warning.** The plan the warning asks for (112 research R2): before the staff gateway reaches about 255, amend the
> constitution for a third gateway and move `catalog` and `inventory-staff` (45 routes) to it. Nothing moved in 112, and
> no route was merged to fit.
>
> **113 - data lifecycle.** Three staff routes in `orders` for Settings › Clean-ups: `GET /orders/v1/housekeeping`,
> `PUT /orders/v1/housekeeping/settings` (admins only) and `GET /orders/v1/housekeeping/activity`. Staff 231 →
> **234/300 (78%)**; 112's plan stands. The clean-ups themselves are route-less: `unpaidOrders` (commerce),
> `accountErasure` (customer) and a step of the notifications purge.
>
> **115 - messages by email, automatic and repeating messages.** `customer` (shared) gained two PUBLIC routes for the
> unsubscribe link in a marketing email: `POST /customer/v1/email-unsubscribe` (the website page, or a mail program's
> RFC 8058 one-click `?t=…&m=…`) and `POST /customer/v1/email-unsubscribe/undo`. The token is the credential; no
> authorizer (shared 187 → 189/300). `admin-messages` (staff) gained six routes for automatic messages under 112's
> prefix, `/admin/v1/messages/automations…` (list, create, read, edit, state, activity); the literal segment wins over
> 112's `{id}` (`automations/routes.test.ts`). Staff 234 → **240/300 (80%)**. The runner is route-less, in the
> `messages` worker. 112's plan stands and is now near: a third gateway before about 255.
>
> **119 - back-office team management.** A new stack, `admin-team` (staff), from the `admin` source: 13 new routes for
> Settings › Team and access (add, read, rename, role, status, remove, sign out everywhere, invitation, repair,
> activity, the sign-in check, deleting a sign-in account with no record, and `PATCH /admin/v1/me` to rename yourself),
> plus `GET /admin/v1/staff`, MOVED from `admin` (deploy `admin` first, to free its route key). It is the only stack
> that may change the back-office sign-in pool (`team.guard.test.ts`). Staff 240 → **253/300 (84%)**. ⚠ **The next
> feature that adds staff routes MUST first amend the constitution for a third gateway** (112's plan: move `catalog` and
> `inventory-staff`). No route was merged to fit.
>
> **124 - shared driver phones, and the third gateway.** Constitution v4.1.0 added the **catalogue** gateway
> (`catalogue-api.<zone>`, back-office authorizer only); `catalog` (38) and `inventory-staff` (7) moved to it, so
> staff 258 → **213/300** and catalogue **45/300**. Back-office sends `/catalog/…` and `/inventory/v1/admin/…` there
> (`VITE_CATALOGUE_API_URL`). Then a new stack `fleet-phones` (staff, from `fleet`'s source) added 11 routes (staff
> 213 → **224/300**), and `driver` (shared) seven under `/driver/v1/phone…` and `/driver/v1/pin…` - three of them
> PUBLIC (`phone/register`, `phone/roster`, `phone/sign-in`): no authorizer, the phone's signature is the credential
> (`verifyPhoneRequest`). Shared 192 → **199/300**. `gateway-capacity.contract.test.ts` now also holds staff ≤ 270.
>
> **129 - store reviewer access.** A new stack `fleet-review` (staff, from `fleet`'s source, `serverless.review.yml`)
> with nine routes under `/fleet/v1/review-access…` for Settings › Review access, and the five-minute `reviewUpkeep`
> (demo work, review orders cancelled after 24 h, the daily top-up). Staff 233 → **242/300**. The one writer is
> `@effy/edge-shared/review`; the stack may write 035's OTP table (the review grants the auth triggers read).
>
> **133 - delivery days and checkout.** The window, slot, hub, collection-run, planner, dispatch, courier-service,
> consignment, hand-over and driver-work routes were deleted outright (contracts/removed-routes.md in
> `specs/133-delivery-days-checkout`): `admin` 54 → 44, `fleet` 54 → 25, `orders` 45 → 37, `driver` 38 → 23, `shop`
> 61 → 60. New: `POST`/`DELETE /admin/v1/delivery/closed-dates[/{day}]` (admin) and
> `POST /orders/v1/orders/{orderId}/delivery-day` + `GET …/delivery-day/options` (orders). Staff **202/300 (68%)**,
> shared **186/300 (62%)**, catalogue 45/300. The checkout routes kept their paths and changed their bodies.
>
> **134 - warehouse console.** `shop` (shared) gained `GET /shop/v1/batch`, `GET /shop/v1/batch/buy-list`,
> `POST /shop/v1/fulfillments/{id}/cant-supply`, `GET /shop/v1/courier`, `POST /shop/v1/fulfillments/{id}/courier-sent`,
> `GET /shop/v1/returns` and `POST /shop/v1/returns/scan`, and lost `POST /shop/v1/orders/{orderId}/refunds` (no warehouse
> line refund); `GET /shop/v1/pick-lists` now answers pack sheets, paged. `orders` (staff) lost the refund-proposal dismiss
> route. Shared **192/300 (64%)**, staff **201/300 (67%)**, catalogue 45/300. People read "warehouse"; the paths keep `shop`.
>
> **135 - runs and routes.** `driver` (shared) gained nine: `GET /driver/v1/route`, `POST /driver/v1/stops/{stopId}/arrive`,
> `…/pickup`, `…/deliver`, `…/fail`, `…/proof/presign`, `POST /driver/v1/location`, `GET /driver/v1/history` and
> `GET /driver/v1/history/{routeId}`. `fleet` (staff) gained eight for Dispatch and Exceptions: `GET /fleet/v1/runs`,
> `POST /fleet/v1/runs/{runId}/replan`, `GET /fleet/v1/routes/{routeId}`, `GET /fleet/v1/routes/{routeId}/activity`,
> `POST /fleet/v1/routes/{routeId}/end`, `POST /fleet/v1/stops/{stopId}/move`, `GET /fleet/v1/stops/{stopId}/proof` and
> `GET /fleet/v1/exceptions`, plus the route-less one-minute `runsPlanner`. `admin` (staff) gained
> `GET`/`PUT /admin/v1/delivery/routing` (Settings › Routing). Shared **201/300 (67%)**, staff **211/300 (70%)**, catalogue 45/300.
>
> **136 - warehouse cleanup.** No route added or removed (every client path was checked against a deployed route; none
> calls a deleted one). Today: shared **201/300 (67%)**, staff **211/300 (70%)**, catalogue **45/300 (15%)**.
| `driver` | shared | driver | driver app: duty, vehicle check, PIN and Effy phones, the route and its stop steps, location, history (135) |
| `admin` | **staff** | back-office | staff, shops, delivery configuration (incl. run times and Settings › Routing, 135) |
| `admin-promotions` (same source as `admin`, 095) | **staff** | back-office | promotions, display groups, skins and pictures (`/admin/v1/promotions…`, `/admin/v1/promotion-groups…`, `/admin/v1/promotion-skins…`) - split out at CloudFormation's 500-resource limit |
| `admin-messages` (same source as `admin`, 112) | **staff** | back-office | back-office messages to customers, drivers and shops (`/admin/v1/messages…`) |
| `admin-team` (same source as `admin`, 119) | **staff** | back-office | the back-office team: Settings › Team and access (`/admin/v1/staff…`, `PATCH /admin/v1/me`); the one writer of the team is `@effy/edge-shared/team` |
| `catalog` | **catalogue** (124) | back-office | the catalogue taxonomy (categories, attribute library, attachments, `/catalog/v1/taxonomy/…`), extra placements, product review and margin (101 moved the taxonomy here from `admin`); every shop's products, holds, Effy-created products and imports (`/catalog/v1/products…`, `/catalog/v1/imports…`, 102) |
| `fleet` | **staff** | back-office | drivers, vehicles, duty, vehicle checks; runs and routes (135): Dispatch, a route, Exceptions, and the one-minute run planner. The one writer of routes is `@effy/edge-shared/routing` |
| `fleet-phones` (same source as `fleet`, 124) | **staff** | back-office | Fleet › Phones: registered shared phones, registration codes, sign-ins on a phone, a driver's PIN unlock/clear (`/fleet/v1/phones…`, `/fleet/v1/drivers/{id}/pin/…`); the hourly close of sign-ins past 03:00. The one writer is `@effy/edge-shared/phones` |
| `fleet-review` (same source as `fleet`, 129) | **staff** | back-office | Settings › Review access: the switch with an end date, the four review accounts, review drivers' codes, code sign-ins, review orders (`/fleet/v1/review-access…`); the five-minute review upkeep. The one writer is `@effy/edge-shared/review` |
| `orders` | **staff** | back-office | order console, refunds, cancellation, a paid order's delivery day (133); the clean-ups page (113) |
| `notifications` | shared | none (workers) | push and receipt drains; the back-office message sender (112); old phone registrations removed by the purge (113) |
| `auth` | none | none (Cognito triggers) | one-time-code issuance; the driver pool's PIN ticket (124) |
| `live` | none | none (invoked by the live channel) - all four audiences, by necessity | the live-update channel's authorizer (071). No route. Each audience's own service carries its `GET /…/v1/live` |

## Rules that follow from having one backend

- **Shopper-facing services** (`storefront`, `commerce`) connect to the database as a dedicated,
  connection-limited role, so a shopper burst cannot starve staff, shop or driver traffic. A new
  shopper-facing service uses the same role.
- **Money logic lives once**, in the shared library's payments module. A service that moves money
  imports it and is granted the payment secret; it never re-implements a refund.
- **A capability offered to guests and to signed-in shoppers is two routes**, one with the
  authorizer and one without.
- **A service that mixes audiences or carries unauthenticated routes records why** in its plan
  (Principle III). Since 075 no service mixes back-office with another audience in one stack.

## Process

A feature's `plan.md` MUST contain a line: *"Service: `<name>`, on the `<shared|staff>` gateway - because
<audience + domain>."* An
endpoint placed without one is a Constitution Check failure (Principle III). Paths are
`/<service>/v<major>/...`; see [versioning-policy.md](./versioning-policy.md) and
[shared-gateway.md](./shared-gateway.md).
