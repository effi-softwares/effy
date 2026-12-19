/**
 * Back-office runs, routes and exceptions (135): `/fleet/v1/runs`, `/fleet/v1/routes/*`, `/fleet/v1/stops/*`,
 * `/fleet/v1/exceptions`. Replaces `dispatch.ts`. Words staff read live here (`RUN_WORDS`, `WAITING_WORDS`,
 * `START_WORDS`, `EXCEPTION_WORDS`), once.
 */

import type { WireInt } from "./cart";
import type { DeliveryFailureReason, ProofMethod } from "./driver";
import type { RefundStatus } from "./refund";

/** What a run is: waiting for its time, planned, or could not be planned (with a reason). */
export type RunStatus = "scheduled" | "planned" | "could_not_plan";
export type RunPlanFailure = "quarters_not_set" | "settings_missing" | "failed" | "missed";

/** Why a run left an order waiting. */
export type WaitingReason =
  | "waiting_for_rest"
  | "no_driver"
  | "no_van_can_carry"
  | "too_many_stops"
  | "shift_time"
  | "no_location";
export const WAITING_REASONS: readonly WaitingReason[] = [
  "waiting_for_rest", "no_driver", "no_van_can_carry", "too_many_stops", "shift_time", "no_location",
];

export type RouteStatus = "planned" | "started" | "finished" | "ended";
export type RouteStartKind = "quarters" | "location" | "last_stop";
export type RouteStopKind = "pickup" | "drop" | "return";
export type RouteStopStatus = "pending" | "arrived" | "done" | "failed" | "removed";
export type StopRemovedReason =
  | "reopened"
  | "cancelled"
  | "day_changed"
  | "moved"
  | "bag_missing"
  | "route_ended"
  | "driver_off_duty"
  | "day_over";

/** Words for a run's state. `{time}` is filled by `runStateWords`. */
export const RUN_WORDS = {
  scheduled: "Not planned yet",
  planned: "Planned at {time}",
  plannedLate: "Planned late at {time}",
  couldNotPlan: "Could not plan: {reason}",
  reasons: {
    quarters_not_set: "drivers' quarters are not set",
    settings_missing: "the routing settings are missing",
    failed: "something went wrong - try Plan now",
    missed: "Not planned on its day",
  } satisfies Record<RunPlanFailure, string>,
} as const;

/** The words for one run's state: "Planned at 13:02", "Could not plan: drivers' quarters are not set". */
export function runStateWords(status: RunStatus, plannedAtTime: string | null, late: boolean, reason: RunPlanFailure | null): string {
  if (status === "scheduled") return RUN_WORDS.scheduled;
  if (status === "planned") return (late ? RUN_WORDS.plannedLate : RUN_WORDS.planned).replace("{time}", plannedAtTime ?? "");
  if (reason === "missed") return RUN_WORDS.reasons.missed;
  return RUN_WORDS.couldNotPlan.replace("{reason}", reason ? RUN_WORDS.reasons[reason] : RUN_WORDS.reasons.failed);
}

export const WAITING_WORDS: Record<WaitingReason, string> = {
  waiting_for_rest: "Waiting for the rest of the order",
  no_driver: "No driver free",
  no_van_can_carry: "No van can carry it",
  too_many_stops: "Too many stops",
  shift_time: "Not enough shift time left",
  no_location: "No location for this postcode",
};

/** "Waiting for the rest of the order (Effy Warehouse North)" - the still-packing warehouses named. */
export function waitingWords(reason: WaitingReason, stillPacking: readonly string[]): string {
  if (reason === "waiting_for_rest" && stillPacking.length > 0) return `${WAITING_WORDS[reason]} (${stillPacking.join(", ")})`;
  return WAITING_WORDS[reason];
}

/** Where a route starts. A route from the driver's last stop means their location was not shared. */
export const START_WORDS: Record<RouteStartKind, string> = {
  quarters: "From quarters",
  location: "From driver's location",
  last_stop: "Location not shared",
};

export const LOCATION_NOT_SHARED = "Location not shared";

export const ROUTE_STATUS_WORDS: Record<RouteStatus, string> = {
  planned: "Planned",
  started: "Started",
  finished: "Finished",
  ended: "Ended",
};

export const STOP_STATUS_WORDS: Record<RouteStopStatus, string> = {
  pending: "To do",
  arrived: "Arrived",
  done: "Done",
  failed: "Failed",
  removed: "Removed",
};

export const STOP_REMOVED_WORDS: Record<StopRemovedReason, string> = {
  reopened: "The warehouse reopened the package",
  cancelled: "The order was cancelled",
  day_changed: "The delivery day changed",
  moved: "Moved to another route",
  bag_missing: "A bag was missing at pickup",
  route_ended: "The route was ended",
  driver_off_duty: "The driver went off duty",
  day_over: "The day ended before the route started",
};

/** Why an on-duty driver has no route. */
export type DriverWithoutRouteWhy = "no_van" | "van_payload_missing" | "vehicle_check" | "on_route" | "available";
export const DRIVER_WITHOUT_ROUTE_WORDS: Record<DriverWithoutRouteWhy, string> = {
  no_van: "No van issued",
  van_payload_missing: "Van has no payload set",
  vehicle_check: "Vehicle check not cleared",
  on_route: "On another route",
  available: "Free for the next run",
};

export interface RouteDriverRef {
  id: string;
  name: string;
}

export interface RouteVanRef {
  id: string;
  registration: string;
  payloadKg: WireInt;
  chilled: boolean;
  frozen: boolean;
}

/** One route on the Dispatch board. */
export interface RouteSummaryDTO {
  routeId: string;
  number: WireInt;
  driver: RouteDriverRef;
  van: RouteVanRef;
  status: RouteStatus;
  startKind: RouteStartKind;
  pickups: WireInt;
  drops: WireInt;
  done: WireInt;
  failed: WireInt;
  lengthKm: number;
  minutes: WireInt;
  kg: number;
  chilled: boolean;
  frozen: boolean;
}

export interface RunWaitingDTO {
  orderId: string;
  orderNumber: string;
  postcode: string;
  reason: WaitingReason;
  /** The warehouses still packing the order (back-office only). */
  stillPacking: string[];
}

export interface RunDTO {
  /** Null before the planner made today's rows. */
  runId: string | null;
  runTime: string;
  isLast: boolean;
  status: RunStatus;
  plannedAt: string | null;
  late: boolean;
  reason: RunPlanFailure | null;
  routes: RouteSummaryDTO[];
  waiting: RunWaitingDTO[];
}

export interface DriverWithoutRouteDTO {
  driverId: string;
  name: string;
  why: DriverWithoutRouteWhy;
  /** False → "Location not shared". */
  locationShared: boolean;
}

/** `GET /fleet/v1/runs?date=`. */
export interface RunsDayDTO {
  date: string;
  isDeliveryDay: boolean;
  runs: RunDTO[];
  driversWithoutRoute: DriverWithoutRouteDTO[];
}

/** One stop on the route page. */
export interface RouteStopDetailDTO {
  stopId: string;
  seq: WireInt;
  kind: RouteStopKind;
  status: RouteStopStatus;
  removedReason: StopRemovedReason | null;
  /** Pickup and return: the warehouse's name. */
  warehouseName: string | null;
  /** Drop. */
  orderId: string | null;
  orderNumber: string | null;
  suburb: string | null;
  postcode: string | null;
  bags: WireInt;
  arrivedAt: string | null;
  finishedAt: string | null;
  failureReason: DeliveryFailureReason | null;
  proofMethod: ProofMethod | null;
  /** A drop's proof can be opened (`GET /fleet/v1/stops/{id}/proof`). */
  proofAvailable: boolean;
}

/** `GET /fleet/v1/routes/{routeId}`. Its activity is the drawer's (`/activity`), never here. */
export interface RouteDetailDTO extends RouteSummaryDTO {
  runId: string | null;
  runDate: string;
  runTime: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  endedAt: string | null;
  endedReason: string | null;
  stops: RouteStopDetailDTO[];
}

/** `POST /fleet/v1/stops/{stopId}/move`: to another not-started route of the run, or back to waiting (`null`). */
export interface MoveDropRequest {
  toRouteId: string | null;
  reason?: string | null;
}

/** `POST /fleet/v1/routes/{routeId}/end`. */
export interface EndRouteRequest {
  reason: string;
}

/** `GET /fleet/v1/stops/{stopId}/proof`: a signed link, five minutes. */
export interface StopProofDTO {
  url: string | null;
  method: ProofMethod;
  capturedAt: string;
}

// Exceptions (derived; research R11)

export type ExceptionList = "not_delivered" | "retrying" | "could_not_deliver";
export const EXCEPTION_LISTS: readonly ExceptionList[] = ["not_delivered", "retrying", "could_not_deliver"];
export type ExceptionReason = WaitingReason | "became_complete_late" | "run_not_planned";
export type RetryWhy = "failed_drop" | "route_ended" | "bag_missing";
export type ExceptionBags = "returning" | "back" | "not_back";

export interface ExceptionRowDTO {
  orderId: string;
  orderNumber: string;
  deliveryDate: string;
  customerSuburb: string;
  list: ExceptionList;
  reason: ExceptionReason | null;
  why: RetryWhy | null;
  attempts: WireInt;
  attemptsLimit: WireInt;
  bags: ExceptionBags | null;
  nextDate: string | null;
  refund: { status: RefundStatus; amount: string } | null;
}

export const EXCEPTION_WORDS = {
  lists: {
    not_delivered: "Not delivered today",
    retrying: "Retrying",
    could_not_deliver: "Could not deliver",
  } satisfies Record<ExceptionList, string>,
  reasons: {
    ...WAITING_WORDS,
    became_complete_late: "Ready after the last run",
    run_not_planned: "Last run not planned",
  } satisfies Record<ExceptionReason, string>,
  why: {
    failed_drop: "Failed drop",
    route_ended: "Route ended",
    bag_missing: "Bag missing at pickup",
  } satisfies Record<RetryWhy, string>,
  bags: {
    returning: "Coming back",
    back: "Back",
    not_back: "Bags not back",
  } satisfies Record<ExceptionBags, string>,
  actions: {
    moveDay: "Move to next delivery day",
    cancel: "Cancel and refund",
  },
} as const;

// Kept from the old dispatch contract: still answered by the fleet service.

/** A staff action's plain confirmation. */
export interface StaffActionResponse {
  message: string;
}

/** `POST /fleet/v1/drivers/{id}/vehicle-check/clear`. */
export interface ClearVehicleCheckRequest {
  note: string;
}

/** `GET /fleet/v1/reports/driver-hours`: time on duty per driver per day. */
export interface DriverHoursReportDTO {
  from: string;
  to: string;
  days: { driverId: string; driverName: string; day: string; minutes: WireInt; sessions: WireInt }[];
  drivers: { driverId: string; driverName: string; minutes: WireInt; days: WireInt }[];
}
