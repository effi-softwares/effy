// The route engine's input and output (135, research R1/R2). Everything the engine needs is here; the store builds the
// input from the database (inputs.ts) and writes the output (store.ts).

export interface Point {
  lat: number;
  lng: number;
}

export interface PlanOrder {
  id: string;
  /** "EFY-12345": the tie-break inside a postcode. */
  number: string;
  postcode: string;
  /** The postcode's point (`public.postcode_point`); null → leftover `no_location`. */
  point: Point | null;
  grams: number;
  chilled: boolean;
  frozen: boolean;
  /** Every warehouse with a package of this order on the route. */
  warehouseIds: string[];
}

export interface PlanWarehouse {
  id: string;
  point: Point;
}

export type StartKind = "quarters" | "location" | "last_stop";

export interface PlanDriver {
  id: string;
  vanId: string;
  payloadGrams: number;
  chilled: boolean;
  frozen: boolean;
  start: Point;
  startKind: StartKind;
  /** Minutes until their stated shift end; null = they did not say (no limit). */
  shiftMinutesLeft: number | null;
}

export interface PlanSettings {
  roadFactor: number;
  speedKmh: number;
  minutesPerPickup: number;
  minutesPerDrop: number;
  maxStops: number;
  /** λ: weight of the spread of route times against total length. */
  balanceWeight: number;
}

export interface PlanInput {
  orders: PlanOrder[];
  warehouses: PlanWarehouse[];
  drivers: PlanDriver[];
  settings: PlanSettings;
}

export type LeftoverReason = "no_driver" | "no_van_can_carry" | "too_many_stops" | "shift_time" | "no_location";

export interface Leftover {
  orderId: string;
  reason: LeftoverReason;
}

export interface PlannedStop {
  kind: "pickup" | "drop";
  /** Pickup. */
  warehouseId?: string;
  /** Drop. */
  orderId?: string;
}

export interface PlannedRoute {
  driverId: string;
  vanId: string;
  start: Point;
  startKind: StartKind;
  stops: PlannedStop[];
  lengthKm: number;
  minutes: number;
  grams: number;
  chilled: boolean;
  frozen: boolean;
}

export interface PlanOutput {
  /** In sweep order (the first route starts after the widest gap). */
  routes: PlannedRoute[];
  leftovers: Leftover[];
}
