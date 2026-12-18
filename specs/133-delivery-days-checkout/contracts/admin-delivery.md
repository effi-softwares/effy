# Contract: Back-office delivery settings, fee plans and coverage (admin, staff gateway)

Types in `packages/shared-types/src/delivery-admin.ts`. Writes are admin + manager; reads every back-office role (as
today). Every write is audited and announces `{scope: "ops", kind: "pricing"}` (plans, settings) or `"coverage"` after
commit, as today.

## `GET /admin/v1/delivery/settings` → `DeliverySettingsDTO`

```ts
interface DeliverySettingsDTO {
  cutoffTime: string;                 // "HH:MM", Effy's clock
  dailyOrderLimit: number;            // 1..100000
  daysAhead: number;                  // 0..30
  attemptsLimit: number;              // 1..10
  closedWeekdays: number[];           // ISO 1..7, never all seven
  closedDates: { day: string; note: string | null; paidOrders: number }[];   // today and later, ascending
  courierOffered: boolean;
  courierEstimate: string;            // 1..80 chars, e.g. "usually 3-5 business days"
  pricingPoint: { latitude: string; longitude: string };
  costModel: { driverPerHour: string; vanPerHour: string; dropsPerHour: string };
  costPerDrop: string;                // F5, computed by the server for display
  distances?: DistanceRecomputeDTO;   // on a PUT that moved the pricing point
}
```

## `PUT /admin/v1/delivery/settings`

Body: every field above except `closedDates`, `costPerDrop`, `distances`. 422 problem with every field error at once
(`{ errors: [{ field, message }] }`, the `Fields` pattern of `pricing.service.ts`). Moving the pricing point recomputes
computed distances in the same transaction and returns `distances` (`recomputed`, `unchanged`, `manualFlagged`).

## `POST /admin/v1/delivery/closed-dates`

`{ day: "2026-12-25", note?: string }` → 201 `{ day, note, paidOrders }`. 409 `closed_date_exists`; 422 for a past day.

## `DELETE /admin/v1/delivery/closed-dates/{day}` → 204

## Fee plans (paths kept)

`GET/POST /admin/v1/delivery/plans`, `PUT /plans/{planId}`, `POST /plans/{planId}/activate`, `POST /plans/simulate`.

```ts
interface FeePlanInput {
  kind: "effy" | "courier";
  name: string;
  baseAmount: string;
  roundingStepAmount: string;
  floorAmount: string;
  capAmount: string;
  freeOverAmount: string | null;
  smallOrderUnderAmount: string | null;     // effy only
  smallOrderFeeAmount: string | null;       // effy only
  maxParcelGrams: number | null;            // courier only, required
  distanceBands: DistanceBandDTO[];         // effy only
  weightBands: WeightBandDTO[];
}
```

Removed: `todayPremiumAmount`, `slotPremiums` / `SlotPremiumDTO`. New gap code `courier_top_band_below_parcel`.

### Simulator

```ts
interface FeeSimulationRequest {
  planId: string | null;              // null: the active plan of the kind
  kind: "effy" | "courier";
  postcode?: string;                  // effy: distance from the list, or
  km?: string;                        // effy: a typed distance
  basketAmount: string;
  grams?: number;                     // effy: the whole order
  warehouseGrams?: number[];          // courier: one weight per warehouse
}
interface FeeSimulationDTO {
  coverage: CoverageKind | null;      // when a postcode was given
  plan: { id; name; kind; state } | null;
  fee: DeliveryFeeDTO | null;         // what the customer would see
  steps: FeeSimulationStepDTO[];      // base, distance band, weight band(s) per parcel, rounding, clamp, free, small order
  parcels: number | null;             // courier: shown to staff only
  costPerDrop: string | null;         // effy: F5 from the settings' cost model
  margin: string | null;              // effy: fee - costPerDrop (signed)
  note: string | null;
}
```

Removed: `slotId`, `windowIsToday`, `forceKind`.

## Coverage (paths kept)

`GET /admin/v1/delivery/coverage` (list, `parseListQuery`), `GET …/coverage/places`, `GET …/coverage/check`,
`POST …/coverage/postcodes` (add/import), `PATCH …/coverage/postcodes` (manual distance, review), `DELETE
…/coverage/postcodes/{postcode}`.

- `CoveragePostcodeDTO`: drop `groupId`, `todayOffered`. `distanceKm` is "from the pricing point".
- `CoverageCheckDTO`: drop `groupName`, `exclusionReason`, `todayOffered`. `CoverageReason`: `listed` | `courier_offered`
  | `courier_off` | `courier_not_ready` | `unknown_postcode`.
- Removed types: `CoverageGroupDTO`, `CourierServiceDTO`, `CourierServiceInput`, `CourierServiceListDTO`,
  `CourierReachDTO`, `CourierReachUpdateDTO`, `CourierExclusionDTO`, `CourierBlocker`, `CourierCollection`,
  `CollectionRunDTO`, `DeliverySlot*`, `NonDeliveryDate*`, `DeliveryDaysDTO`, `DeliveryDaysInput`, `HubRecomputeDTO`
  (→ `DistanceRecomputeDTO`).
