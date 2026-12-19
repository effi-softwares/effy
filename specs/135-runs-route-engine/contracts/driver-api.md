# Contract: driver service - routes (135)

Shared gateway, driver pool authorizer, record-gated (active driver; 124's phone signature on an Effy phone). Types in
`@effy/shared-types/route.ts` (new; replaces the round DTOs in `driver.ts`) and generated into `contract-driver/`.
Problem shape `{code, message, fields?}`. **A refusal is never 401/403** (124). Every write takes a `changeId` (UUID): a
repeat with the same `changeId` changes nothing and answers the first result (FR-027). Every write may carry
`location?: DriverLocationDTO` (research R6).

```ts
interface DriverLocationDTO { lat: number; lng: number; accuracyM?: number | null; at: string /* ISO, device */ }
```

## `GET /driver/v1/route`

```ts
interface DriverRouteTodayDTO {
  date: string;                                  // Effy's today
  onDuty: boolean;
  next: { runTime: string /* "15:00" */ } | null; // null = "No more runs today"
  current: DriverRouteDTO | null;                 // planned or started; null = "No route yet"
  finished: DriverRouteSummaryDTO[];              // today, newest first
  locationWanted: boolean;                        // on duty: the app should report location
}
interface DriverRouteDTO {
  routeId: string; number: number; runTime: string;
  status: "planned" | "started" | "finished" | "ended";
  van: { registration: string; chilled: boolean; frozen: boolean };
  lengthKm: number; minutes: number; drops: number;
  stops: DriverStopDTO[];                          // in seq order: pickups, drops, returns
}
type DriverStopDTO =
  | { stopId: string; seq: number; kind: "pickup"; status: StopStatus; warehouse: WarehousePlaceDTO;
      bags: Array<{ parcelId: string; code: string; orderNumber: string; storage: "frozen" | "chilled" | "ambient";
                    state: "to_pick_up" | "with_driver" | "missing" }> }
  | { stopId: string; seq: number; kind: "drop"; status: StopStatus; orderNumber: string;
      address: DropAddressDTO; instructions: DeliveryInstructionsDTO | null; proofLead: ProofMethod | null;
      bags: Array<{ parcelId: string; code: string; storage: "frozen" | "chilled" | "ambient" }>;
      outcome: null | { delivered: { method: ProofMethod; at: string } } | { failed: { reason: DeliveryFailureReason; at: string } } }
  | { stopId: string; seq: number; kind: "return"; status: StopStatus; warehouse: WarehousePlaceDTO;
      bagsExpected: number; bagsIn: number };
type StopStatus = "pending" | "arrived" | "done" | "failed" | "removed";
interface WarehousePlaceDTO { name: string; address: string }   // "Effy Warehouse North"
```

**As built (2026-12-19):** the wire is ONE flat `DriverStopDTO` - `kind` is a string, and the fields of the other kinds
are empty (`pickupBags: []`, `dropBags: []`, `bagsExpected: 0`, `bagsIn: 0`) or absent (`warehouse`, `address`, `outcome`,
…). The union above is the meaning; a flat shape is what the Kotlin generator (quicktype) can map without a custom
serializer. A drop's bags are `dropBags`, a pickup's `pickupBags`; `outcome` is `{ kind: "delivered" | "failed", at,
method?, reason? }`. The app leaves out a stop of a kind it does not know.

`DropAddressDTO`, `DeliveryInstructionsDTO`, `ProofMethod`, `DeliveryFailureReason` keep their 049/066 shapes. A drop
carries the address only while the route is `planned | started` (history shows the suburb only).

## `POST /driver/v1/stops/{stopId}/arrive` → `204`
`{changeId, location?}`. Refusals: 404 `not_found` (not this driver's live route), 409 `stop_settled`.

## `POST /driver/v1/stops/{stopId}/pickup` → `DriverRouteDTO`

```ts
interface PickupRequest {
  changeId: string;
  reads: LabelReadDTO[];                                      // 090's read shape; ≤ 200
  missing: Array<{ parcelId: string; reason: "not_found" | "damaged" }>;
  location?: DriverLocationDTO;
}
```
Every expected bag must be accepted (now or in an earlier call for this stop) or listed missing, else 409
`parcels_unaccounted` `{fields: [{field: "codes", message: "EFY-…, EFY-…"}]}`; reads are recorded either way. A missing
bag takes its whole order off the route (research R7). Refusals: 409 `stop_settled`, 409 `route_not_yours`.

## `POST /driver/v1/stops/{stopId}/proof/presign` → `{uploadUrl, mediaKey}`
`{changeId, contentType, fileSize}`; JPEG/PNG/WebP ≤ 8 MB; key `proof/<stopId>/<32hex>.<ext>`. Drop stops only.

## `POST /driver/v1/stops/{stopId}/deliver` → `DriverRouteDTO`

```ts
interface DeliverRequest {
  changeId: string;
  proof: { method: ProofMethod; mediaKey?: string; code?: string; note?: string };
  parcels?: ParcelHandover[];      // per-bag method (scan | typed | manual); default manual for every bag
  location?: DriverLocationDTO;
}
```
Refusals: 409 `pickups_first`, 422 `proof_invalid`, 409 `stop_settled`.

## `POST /driver/v1/stops/{stopId}/fail` → `DriverRouteDTO`

```ts
interface FailRequest {
  changeId: string;
  reason: DeliveryFailureReason;   // nobody_home | wrong_address | customer_refused | access_blocked | other
  note?: string;                   // required for other; ≤ 500
  photoKey?: string;               // required unless other; from the presign above
  location?: DriverLocationDTO;
}
```
Adds a return stop per warehouse with bags on board (research R10). Refusals: 409 `pickups_first`, 422 `photo_required`,
422 `note_required`, 409 `stop_settled`.

## `POST /driver/v1/location` → `204`
`DriverLocationDTO`. Off duty → `204`, nothing stored. Rate: the app sends at most every 2 minutes.

## `GET /driver/v1/history?before=YYYY-MM-DD` → `{days: Array<{date, routes: DriverRouteSummaryDTO[]}>, nextBefore}`
## `GET /driver/v1/history/{routeId}` → `DriverRouteHistoryDTO` (stops with suburb, outcome, times; proof viewable 180 days)

```ts
interface DriverRouteSummaryDTO { routeId: string; date: string; runTime: string; status: string;
  delivered: number; failed: number; removed: number; lengthKm: number; minutes: number }
```

## Changed

- `POST /driver/v1/duty` `{onDuty: false}` and `POST /driver/v1/phone/session/end`: 409 `route_unfinished` while the
  driver has a started route with bags on board or an open return stop; with a route not yet started they succeed and
  release it (its drops wait for a later run).
- `GET /driver/v1/me`: `today` fields describing rounds removed; `route: {status} | null` added.

## Removed (wire shapes only - the routes went in 133)

Every round DTO in `driver.ts` (`TodayDTO`, `UpcomingRound`, `RoundOpening`, `DriverCollectionRunDTO`, `Collection*`,
`HubCheckin*`, `DeliveryRunDTO`, `DeliveryDrop*`, `DropStatus*`, `ManifestLine` …), `run-stage.ts`.
