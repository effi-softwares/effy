/**
 * Driver app contracts (`/driver/v1/*`) other than the route itself (`route.ts`); the app's Kotlin types are generated
 * from `driver-contract.ts`. A driver picks up at the warehouses on their route, then delivers (135). Two rules are
 * structural:
 *  1. No monetary field anywhere: every number is a count, typed `WireInt`.
 *  2. No driver identifier in any request: scope comes from the access token's subject.
 */

// A wire integer; the definition lives in cart.ts.
import type { WireInt } from "./cart";
import type { DriverPhoneSession, DriverPinState } from "./shared-phones";

// Identity and duty

export type DriverDutyStatus = "on_duty" | "off_duty";

/**
 * What the driver is driving, for their Account screen, read from their open vehicle holding. Both
 * fields are null when they hold no vehicle.
 */
export interface DriverVehicle {
  type: string | null;
  plate: string | null;
}

/** GET /driver/v1/me: the record-backed identity. Display strings only. */
export interface DriverMeDTO {
  id: string;
  name: string;
  workEmail: string;
  vehicle: DriverVehicle;
  dutyStatus: DriverDutyStatus;
  /** Today's pre-trip vehicle check: `due` until answered (no work until then), `unsafe` until a dispatcher clears it, `none` with no vehicle. */
  vehicleCheck?: DriverVehicleCheckState | null;
  /** The picture they chose (`AVATARS`, 125); null until they have. */
  avatar: string | null;
  /** Their live route today (planned or started), or null (135). */
  route: DriverMeRouteDTO | null;
}

/** The driver's live route as `me` names it: its state only; the route itself is `GET /driver/v1/route`. */
export interface DriverMeRouteDTO {
  /** `planned` | `started`. */
  status: string;
}

/** PUT /driver/v1/avatar: answered with the fresh `DriverMeDTO`. */
export interface AvatarRequest {
  avatar: string;
}

/** The state of the driver's vehicle check today. */
export interface DriverVehicleCheckState {
  /** `due` | `ok` | `unsafe` | `none`, a string on the wire; the app treats an unknown value as `ok`. */
  state: string;
  /** "Toyota HiAce · ABC123", for the check screen's title. */
  vehicleLabel: string | null;
}

/** The six things a driver checks before taking the vehicle out. */
export type VehicleCheckItem = "tyres" | "lights" | "brakes" | "mirrors" | "cold_storage" | "body";
export type VehicleCheckAnswer = "ok" | "minor" | "unsafe";
export const VEHICLE_CHECK_ITEMS: readonly VehicleCheckItem[] = ["tyres", "lights", "brakes", "mirrors", "cold_storage", "body"];
export const VEHICLE_CHECK_WORDS: Record<VehicleCheckItem, string> = {
  tyres: "Tyres",
  lights: "Lights and indicators",
  brakes: "Brakes",
  mirrors: "Mirrors and windows",
  cold_storage: "Cold storage",
  body: "Body damage",
};

export interface VehicleCheckEntry {
  item: VehicleCheckItem;
  answer: VehicleCheckAnswer;
  note?: string | null;
}

/** POST /driver/v1/vehicle-check: every item, once. */
export interface VehicleCheckRequest {
  changeId: string;
  answers: VehicleCheckEntry[];
}
export interface VehicleCheckResponse {
  /** `ok` | `unsafe`. */
  state: string;
}

/**
 * POST /driver/v1/duty. Going off duty is refused (409 `route_unfinished`) while the driver has bags on board or an
 * open return stop; with a route not yet started it succeeds and the route goes back to dispatch (135).
 */
export interface DutyRequest {
  onDuty: boolean;
  changeId: string;
  /**
   * When the driver expects to finish, if they say; absence means unknown. Never defaulted to a shift
   * length: a guess would decide someone's workload as if it were a fact.
   */
  expectedEndAt?: string | null;
}
export interface DutyResponse {
  dutyStatus: DriverDutyStatus;
  since: string | null;
  /** null: the driver did not say. Render as "unknown", never as a time. */
  expectedEndAt: string | null;
}

// Proof and failed drops

export type ProofMethod = "photo" | "code" | "signature" | "contactless";

export type DeliveryFailureReason =
  | "nobody_home"
  | "wrong_address"
  | "customer_refused"
  | "access_blocked"
  | "other";

/** POST /driver/v1/stops/{stopId}/proof/presign: a photo or signature for a drop, or the photo of a failed one. */
export interface ProofPresignRequest {
  contentType: string;
  fileSize: WireInt;
  changeId: string;
}
export interface ProofPresignResponse {
  uploadUrl: string;
  mediaKey: string;
}

/** Which hand-over a driver makes: warehouse → driver, driver → door, driver → warehouse (a failed drop's bags). */
export type HandoverStep = "pickup" | "deliver" | "return";

/** The 409 when a pickup leaves a live bag neither scanned nor reported missing. */
export interface ParcelsUnaccountedProblem {
  type: "parcels_unaccounted";
  detail: string;
  parcels: Array<{ code: string; seq: WireInt; of: WireInt }>;
}

// Back-office fleet management (/fleet/v1/*). Back-office only: not in the driver app's generated
// contract. As above, no money and every count is `WireInt`. A driver's phone, emergency contact and
// licence reference appear on the profile type only, never on a list, exception, duty or history type.

/**
 * Employment lifecycle. `suspended` is a temporary stand-down (no access, restorable); `offboarded` is
 * permanent (retained for audit).
 */
export type DriverEmploymentStatus = "active" | "suspended" | "offboarded";

/** The name the driver app's `/driver/v1/me` uses; the same three values. */
export type DriverStatus = DriverEmploymentStatus;

/**
 * Why a driver cannot be given work: an enumerated cause, since the fix differs per cause. The console's
 * `BLOCKED_LABEL` is a `Record` over this (a missing key would render a blank reason), and
 * `model.test.ts` asserts it is exhaustive.
 */
export type DriverBlockedReason =
  | "suspended"
  | "offboarded"
  | "licence_expired"
  | "no_vehicle"
  | "vehicle_non_compliant";

/** Whether the platform record and the sign-in account agree. `record_only` / `identity_only` mean
 *  provisioning half-succeeded, which the profile must show. */
export type DriverAccountState = "ok" | "record_only" | "identity_only";

export type DriverDutyState = "on_duty" | "off_duty";

// Register

/** One row of the register. Carries no contact detail. */
export interface AdminDriverListItem {
  id: string;
  name: string;
  workEmail: string;
  dutyState: DriverDutyState;
  status: DriverEmploymentStatus;
  /** Empty when the driver can receive work; causes are shown inline. */
  blockedReasons: DriverBlockedReason[];
  /** A store review driver (129): back-office labels it; it gets demo work only. */
  reviewAccount: boolean;
}

/** The driver register as a console list (103). */
export type AdminDriverListResponse = import("./list").ListPage<AdminDriverListItem>;

// Profile of record

export interface AdminDriverCredentials {
  licenceReference: string | null;
  licenceExpiresOn: string | null;
  /** Australian licence class, so "may this driver drive this vehicle" is checked rather than assumed. */
  licenceClass: DriverLicenceClass | null;
}

export type DriverLicenceClass = "C" | "LR" | "MR" | "HR";

export interface AdminDriverEmergencyContact {
  name: string | null;
  phone: string | null;
}

/** The full profile: the only type here carrying contact details. */
export interface AdminDriverProfile {
  id: string;
  name: string;
  workEmail: string;
  contactPhone: string | null;
  vehicle: DriverVehicle;
  credentials: AdminDriverCredentials;
  emergencyContact: AdminDriverEmergencyContact;
  status: DriverEmploymentStatus;
  statusReason: string | null;
  statusChangedAt: string;
  startedOn: string | null;
  notes: string | null;
  dutyState: DriverDutyState;
  blockedReasons: DriverBlockedReason[];
  accountState: DriverAccountState;
  /** Their PIN for Effy phones - never the PIN (124). */
  pin: DriverPinState;
  /** The Effy phone they are signed in on now, or null (124). */
  phoneSession: DriverPhoneSession | null;
  /** 131: what happens to their data now they have left; null while they have not. */
  retention: import("./driver-retention").DriverRetention | null;
  /** 131: their personal extras are gone - those fields read "Erased". */
  personalErased: boolean;
  /** The optimistic-concurrency token: a PATCH echoes what it loaded; a stale one is a named 409. */
  updatedAt: string;
}

export interface AdminDriverCreateRequest {
  name: string;
  workEmail: string;
  contactPhone?: string | null;
  // A new driver starts holding no vehicle: one is issued deliberately afterwards.
  licenceReference?: string | null;
  licenceExpiresOn?: string | null;
  licenceClass?: DriverLicenceClass | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  startedOn?: string | null;
  notes?: string | null;
}

/**
 * Absent is not null: an absent key leaves the column alone, a key present with `null` clears it.
 * `workEmail` is absent: it is the identity key, so changing it is re-provisioning, not an edit.
 */
export interface AdminDriverUpdateRequest {
  name?: string;
  contactPhone?: string | null;
  // Vehicles have their own routes.
  licenceReference?: string | null;
  licenceExpiresOn?: string | null;
  licenceClass?: DriverLicenceClass | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  startedOn?: string | null;
  notes?: string | null;
  /** Required: the `updatedAt` the profile was loaded with. */
  updatedAt: string;
}

export interface AdminDriverStatusRequest {
  status: DriverEmploymentStatus;
  reason: string;
}

// Duty

export interface OnDutyDriver {
  driverId: string;
  driverName: string;
  sessionId: string;
  onDutySince: string;
  /** null: the driver did not say when they expect to finish. Render "unknown", never a default shift length. */
  expectedEndAt: string | null;
  /** An expected finish has already passed: visible, not alarming. */
  pastExpectedEnd: boolean;
  /** The session has been open longer than the configured threshold. */
  overdue: boolean;
}

/** Who is on duty now. Work waiting for a driver is Dispatch's (135: a run's Waiting list). */
export interface DutyResponseAdmin {
  onDuty: OnDutyDriver[];
}

// A driver's change log (`admin.audit_log`) is an activity log (104): `ActivityEntryDTO` from `/fleet/v1/drivers/{id}/audit`.

// Vehicles. Back-office only (a driver sees the vehicle they hold through `DriverVehicle`). No money and
// no coordinates.

export type VehicleBodyType = "van" | "ute" | "truck_light" | "car" | "motorcycle" | "bicycle";
export type VehicleFuelType = "petrol" | "diesel" | "hybrid" | "electric" | "none";
export type VehicleOwnership = "effy_owned" | "driver_owned";

/** `off_road` is temporary (the vehicle comes back); `retired` is terminal (the record survives for
 *  history). */
export type VehicleStatus = "active" | "off_road" | "retired";

/** Which compliance item has lapsed: derived on read from the three expiry dates, never stored. */
export type VehicleComplianceIssue =
  | "registration_expired"
  | "insurance_expired"
  | "roadworthy_expired";

/** One row of the register, with `complianceIssues` so roadworthiness shows without opening a record. */
export interface VehicleListItem {
  id: string;
  registrationPlate: string;
  make: string;
  model: string;
  bodyType: VehicleBodyType;
  ownership: VehicleOwnership;
  canCarryChilled: boolean;
  canCarryFrozen: boolean;
  status: VehicleStatus;
  currentHolderDriverId: string | null;
  currentHolderName: string | null;
  complianceIssues: VehicleComplianceIssue[];
}

/** The vehicle register as a console list (103). */
export type VehicleListResponse = import("./list").ListPage<VehicleListItem>;

export interface VehicleDetail extends VehicleListItem {
  year: WireInt | null;
  fuelType: VehicleFuelType | null;
  payloadKg: WireInt | null;
  loadVolumeLitres: WireInt | null;
  crateCapacity: WireInt | null;
  registrationExpiresOn: string | null;
  insurancePolicyReference: string | null;
  insuranceExpiresOn: string | null;
  roadworthyExpiresOn: string | null;
  odometerKm: WireInt | null;
  statusReason: string | null;
  notes: string | null;
  createdAt: string;
  /** Optimistic-concurrency token; a PATCH echoes what it loaded. */
  updatedAt: string;
}

export interface VehicleCreateRequest {
  registrationPlate: string;
  make: string;
  model: string;
  bodyType: VehicleBodyType;
  ownership: VehicleOwnership;
  year?: WireInt | null;
  fuelType?: VehicleFuelType | null;
  payloadKg?: WireInt | null;
  loadVolumeLitres?: WireInt | null;
  crateCapacity?: WireInt | null;
  canCarryChilled?: boolean;
  canCarryFrozen?: boolean;
  registrationExpiresOn?: string | null;
  insurancePolicyReference?: string | null;
  insuranceExpiresOn?: string | null;
  roadworthyExpiresOn?: string | null;
  odometerKm?: WireInt | null;
  notes?: string | null;
}

/**
 * Presence, not value: a key present with `null` clears the field, an absent key leaves it. Do not drop
 * nulls from this object on the way out.
 */
export type VehicleUpdateRequest = Partial<VehicleCreateRequest> & { updatedAt: string };

export interface VehicleStatusRequest {
  status: VehicleStatus;
  reason: string;
}

export interface HoldingIssueRequest {
  driverId: string;
  odometerStartKm?: WireInt | null;
  note?: string | null;
}

export interface HoldingReturnRequest {
  odometerEndKm?: WireInt | null;
  note?: string | null;
}

/** `POST /driver/v1/notifications/test` (123). 409 `no_phone`, 429 `test_too_soon`. */
export interface DriverTestNotificationDTO {
  sent: true;
}
