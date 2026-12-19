/**
 * The driver's route (135): `GET /driver/v1/route`, the stop actions, location and history. A route is one driver's
 * pickups at every warehouse it needs, then its drops, then any return stops. Generated into the driver app through
 * `driver-contract.ts`. No money; counts are `WireInt`; no driver id in a request.
 */

import type { WireInt } from "./cart";
import type { DeliveryInstructionsDTO } from "./delivery-instructions";
import type { DeliveryFailureReason, ProofMethod } from "./driver";
import type { LabelReadDTO, ParcelHandover, ParcelZone } from "./parcels";

/** Where the phone was, as the app read it. Sent with every step and on its own while on duty (`POST /driver/v1/location`). */
export interface DriverLocationDTO {
  lat: number;
  lng: number;
  accuracyM?: WireInt | null;
  /** When the phone read it (ISO). */
  at: string;
}

/** `pending` → `arrived` → `done`; a drop may end `failed`; a drop or pickup taken off the route is `removed`. */
export type StopStatus = "pending" | "arrived" | "done" | "failed" | "removed";

/** The words a driver reads for a warehouse: its name and street address. */
export interface WarehousePlaceDTO {
  name: string;
  address: string;
}

/** A drop's address, while the route is live; history shows the suburb only. */
export interface DropAddressDTO {
  customerName: string;
  /** One line, as the customer gave it. */
  full: string;
  suburb: string;
  postcode: string;
  /** The checkout phone, for calling from the door; only on a live route. */
  phone: string | null;
}

/** A bag a pickup expects. `state` follows its hand-overs on this route. */
export interface PickupBagDTO {
  parcelId: string;
  code: string;
  orderNumber: string;
  storage: ParcelZone;
  /** `to_pick_up` | `with_driver` | `missing`. */
  state: string;
}

export interface DropBagDTO {
  parcelId: string;
  code: string;
  storage: ParcelZone;
}

/** What happened at a drop: delivered (how) or failed (why). Null while it is open. */
export interface DropOutcomeDTO {
  /** `delivered` | `failed`. */
  kind: string;
  /** Delivered: how. */
  method: ProofMethod | null;
  /** Failed: why. */
  reason: DeliveryFailureReason | null;
  at: string;
}

/**
 * One stop. `kind` says which fields are set: a pickup and a return name a warehouse; a drop names an order and its
 * address. One shape (not a union) so the generated Kotlin stays one class.
 */
export interface DriverStopDTO {
  stopId: string;
  seq: WireInt;
  /** `pickup` | `drop` | `return`. */
  kind: string;
  status: StopStatus;
  /** Pickup and return. */
  warehouse: WarehousePlaceDTO | null;
  /** Pickup: every bag expected here for this route's drops. */
  pickupBags: PickupBagDTO[];
  /** Drop. */
  orderNumber: string | null;
  address: DropAddressDTO | null;
  instructions: DeliveryInstructionsDTO | null;
  /** How the customer asked for it to be handed over leads the proof chooser; never removes a way. */
  proofLead: ProofMethod | null;
  dropBags: DropBagDTO[];
  outcome: DropOutcomeDTO | null;
  /** Return: the bags to hand back at this warehouse, and how many it has scanned in. */
  bagsExpected: WireInt;
  bagsIn: WireInt;
}

export interface RouteVanDTO {
  registration: string;
  chilled: boolean;
  frozen: boolean;
}

/** One route: its stops in order (pickups, drops, returns). */
export interface DriverRouteDTO {
  routeId: string;
  number: WireInt;
  /** "15:00"; null for a demo route. */
  runTime: string | null;
  /** `planned` | `started` | `finished` | `ended`. */
  status: string;
  van: RouteVanDTO;
  lengthKm: number;
  minutes: WireInt;
  drops: WireInt;
  stops: DriverStopDTO[];
}

/** A route in a list: Today's finished routes and history. */
export interface DriverRouteSummaryDTO {
  routeId: string;
  date: string;
  runTime: string | null;
  status: string;
  delivered: WireInt;
  failed: WireInt;
  removed: WireInt;
  lengthKm: number;
  minutes: WireInt;
}

/** The next run today; null on the wire means "No more runs today". */
export interface NextRunDTO {
  runTime: string;
}

/** `GET /driver/v1/route`. */
export interface DriverRouteTodayDTO {
  /** Effy's today. */
  date: string;
  onDuty: boolean;
  next: NextRunDTO | null;
  /** Planned or started; null = "No route yet". */
  current: DriverRouteDTO | null;
  /** Today's finished or ended routes, newest first. */
  finished: DriverRouteSummaryDTO[];
  /** On duty: the app reports its location. */
  locationWanted: boolean;
}

/** `POST /driver/v1/stops/{stopId}/arrive`. */
export interface ArriveRequest {
  changeId: string;
  location?: DriverLocationDTO | null;
}

/** Why a bag a pickup expects is not here. */
export type PickupMissingReason = "not_found" | "damaged";

export interface PickupMissingDTO {
  parcelId: string;
  reason: PickupMissingReason;
}

/**
 * `POST /driver/v1/stops/{stopId}/pickup`. Every expected bag is scanned (now or earlier at this stop) or listed
 * missing, else 409 `parcels_unaccounted`. A missing bag takes its whole order off the route.
 */
export interface PickupRequest {
  changeId: string;
  reads: LabelReadDTO[];
  missing: PickupMissingDTO[];
  location?: DriverLocationDTO | null;
}

/** The proof a drop is closed with. */
export interface DeliverProofDTO {
  method: ProofMethod;
  mediaKey?: string | null;
  code?: string | null;
  note?: string | null;
}

/** `POST /driver/v1/stops/{stopId}/deliver`. */
export interface DeliverRequest {
  changeId: string;
  proof: DeliverProofDTO;
  /** Per bag (scan | typed | manual); a bag not named is handed over `manual`. */
  parcels?: ParcelHandover[] | null;
  location?: DriverLocationDTO | null;
}

/** `POST /driver/v1/stops/{stopId}/fail`. */
export interface FailRequest {
  changeId: string;
  reason: DeliveryFailureReason;
  /** Required for `other`; at most 500. */
  note?: string | null;
  /** Required unless `other`: the door, from the proof presign. */
  photoKey?: string | null;
  location?: DriverLocationDTO | null;
}

/** `GET /driver/v1/history?before=`: days of routes, newest first. */
export interface DriverHistoryDayDTO {
  date: string;
  routes: DriverRouteSummaryDTO[];
}
export interface DriverHistoryDTO {
  days: DriverHistoryDayDTO[];
  /** Pass as `before` for older days; null at the end. */
  nextBefore: string | null;
}

/** One stop of a past route: suburb only, never a full address. */
export interface DriverHistoryStopDTO {
  stopId: string;
  seq: WireInt;
  kind: string;
  status: StopStatus;
  /** Pickup and return: the warehouse name. Drop: the suburb. */
  place: string;
  orderNumber: string | null;
  outcome: DropOutcomeDTO | null;
  arrivedAt: string | null;
  finishedAt: string | null;
  /** A drop's proof can still be seen (180 days). */
  proofViewable: boolean;
}

/** `GET /driver/v1/history/{routeId}`. */
export interface DriverRouteHistoryDTO {
  route: DriverRouteSummaryDTO;
  stops: DriverHistoryStopDTO[];
}
