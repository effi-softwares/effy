# Contract: back-office ↔ `fleet-review` (staff gateway)

> ⚠ **Amendment B (2026-12-12) changed this contract.** Ten routes still, three now per review set:
> `PUT /fleet/v1/review-access/sets/{set}` (switch and end date, `{set}` = `apple` | `google`, `404 unknown_set`),
> `POST /fleet/v1/review-access/sets/{set}/code` (the set's ONE driver code, both its drivers; `201 { code, setAt }`),
> `POST /fleet/v1/review-access/sets/{set}/phone-code` (the set's phone setup code). Slots are six
> (`apple-customer`, `apple-driver-1`, `apple-driver-2`, `google-…`); `not_a_driver_slot` is gone. `ReviewAccessView` is
> now `{ sets: ReviewSetView[2], demoPostcode, lastUpkeepAt, mayEdit }` - each `ReviewSetView` carries its own
> `on/endsAt/endsSoon/turnedOnBy`, `driverCode`, `phoneCode`, `shop`, `vans` and three `accounts` (each with `set` and
> `person`). The authoritative types are `@effy/shared-types/review-access.ts`; the rest of this file is the first version.

New stack `fleet-review` from the `fleet` source (`apis/edge-api/fleet/serverless.review.yml`). Nine routes. Every
back-office role may read; **admin** only may write (from the staff record, 119; anything else `403 forbidden`). Every
write appends a `review_access_change` row, writes `admin.audit_log`, rewrites the grants after commit, and announces
the live kind `reviewers`. Types live in `@effy/shared-types/review-access.ts`.

| Route | Purpose | Answer |
|---|---|---|
| `GET /fleet/v1/review-access` | the whole page | `ReviewAccessView` |
| `PUT /fleet/v1/review-access` | `{ on: true, endsOn: "YYYY-MM-DD" }` (ends at 23:59 Effy time that day) or `{ on: false }` | `200 ReviewAccessView`; `422 end_too_far` (more than 30 days), `422 end_in_past` |
| `POST /fleet/v1/review-access/accounts/{slot}/mark` | mark the account found at that slot's address | `200 ReviewAccessView`; `404 no_account` (nobody has that address in that audience); `409 already_marked` |
| `POST /fleet/v1/review-access/accounts/{slot}/unmark` | unmark; a driver's code and grant are removed, its sessions ended, its open demo set ended | `200 ReviewAccessView` |
| `POST /fleet/v1/review-access/accounts/{slot}/code` | driver slots only: make a new code | `201 { code: "123456", setAt }` - **the only response that ever carries the code**; `409 not_marked`; `422 not_a_driver_slot` |
| `POST /fleet/v1/review-access/accounts/{slot}/reset` | driver: end the open demo set (`reset`), build a new one if access is on; customer: rebuild history, saved address and points | `202 ReviewAccessView` |
| `GET /fleet/v1/review-access/sign-ins` | code sign-ins, newest first, capped at 50 (`StaticTable`) | `{ items: SignInRow[], capped: boolean }` |
| `GET /fleet/v1/review-access/orders` | review orders (`review = 'order'`), newest first, capped at 50 | `{ items: ReviewOrderRow[], capped: boolean }` |
| `GET /fleet/v1/review-access/activity` | the activity drawer (`activityResponse`, 104) over `review_access_change` | 104's shape |

```ts
type ReviewSlot = "apple-customer" | "google-customer" | "apple-driver" | "google-driver"

interface ReviewAccessView {
  on: boolean
  endsAt: string | null          // ISO; null when off
  endsSoon: boolean              // on and ends within 3 days
  turnedOnBy: string | null      // staff display name
  lastUpkeepAt: string | null
  mayEdit: boolean               // an Administrator
  accounts: ReviewAccountRow[]   // always four, in REVIEW_ACCOUNTS order
}

interface ReviewAccountRow {
  slot: ReviewSlot
  address: string                // from REVIEW_ACCOUNTS
  audience: "customer" | "driver"
  store: "apple" | "google"
  account: { id: string; name: string } | null   // found at the address, marked or not
  marked: boolean
  ready: boolean                 // every check below that applies is true
  checks: {
    exists: boolean
    marked: boolean
    notClosing?: boolean         // customers
    savedAddress?: boolean       // customers
    pointsAtTarget?: boolean     // customers; balance ≥ half of REVIEW_POINTS_TARGET
    codeSet?: boolean            // drivers
    codeSetAt?: string | null    // drivers
    demoWorkOpen?: boolean       // drivers; meaningful only while on
  }
}

interface SignInRow { slot: ReviewSlot; at: string; app: "driver" }
interface ReviewOrderRow { orderId: string; orderNumber: string; slot: ReviewSlot; placedAt: string; total: string;
  state: "placed" | "cancelled"; cancelsAt: string | null }
```

The customer and driver lists that already exist (`GET /orders/v1/customers…`, `GET /fleet/v1/drivers…`) gain
`reviewAccount: boolean` on each row, for the "Review account" label (FR-010). No new route.

## POST /fleet/v1/review-access/phone-code (Amendment A)

Administrator only. Makes a new review phone setup code (FR-A1) and answers it **once**:
`201 { "code": "K7P4QX2MN", "setAt": "…" }`. Nothing else ever carries it. `GET /fleet/v1/review-access` gains
`phoneCode: { set, setAt, phones }` - never the code.

The driver service's existing `POST /driver/v1/phone/register` takes the setup code like a single-use one; every refusal
is `400 code_invalid`. `POST /driver/v1/phone/session` answers `409 driver_unavailable` for a driver on the wrong kind of
phone.

## Scheduled (no route)

`reviewUpkeep`, `rate(1 minute)`; its daily part runs on the first pass after 03:00 on Effy's clock (as built, research "As built"):

1. compare every grant with Postgres and rewrite any that differs; write `ended_by_date` once after an end;
2. while on: end finished or idle (12 h) demo sets, build a set for each review driver without one, keep open demo
   rounds open (research R10);
3. cancel review orders placed more than 24 h ago;
4. daily: top up review customers' points, rebuild missing or changed history and saved addresses.

Each step commits on its own; a failure is logged with metric `review_upkeep_failed` (alarm) and retried next pass.
Announces `review` when anything changed.

Staff gateway: 233 + 9 = **242/300**.
