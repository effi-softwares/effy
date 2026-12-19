/**
 * The driver-surface wire contract: the aggregator the driver app's Kotlin DTOs are generated from
 * (`driver-contract:gen`). `DriverContract` forces every referenced type into the schema under
 * `--expose all`. No admin provisioning DTOs: the app never calls /admin/*.
 */
import type {
  AvatarRequest,
  DriverMeDTO,
  DriverMeRouteDTO,
  DutyRequest,
  DutyResponse,
  ProofPresignRequest,
  ProofPresignResponse,
  DriverVehicleCheckState,
  VehicleCheckEntry,
  VehicleCheckRequest,
  VehicleCheckResponse,
  ParcelsUnaccountedProblem,
} from "./driver";
import type {
  ArriveRequest,
  DeliverProofDTO,
  DeliverRequest,
  DriverHistoryDTO,
  DriverHistoryDayDTO,
  DriverHistoryStopDTO,
  DriverLocationDTO,
  DriverRouteDTO,
  DriverRouteHistoryDTO,
  DriverRouteSummaryDTO,
  DriverRouteTodayDTO,
  DriverStopDTO,
  DropAddressDTO,
  DropBagDTO,
  DropOutcomeDTO,
  FailRequest,
  NextRunDTO,
  PickupBagDTO,
  PickupMissingDTO,
  PickupRequest,
  RouteVanDTO,
  WarehousePlaceDTO,
} from "./route";
import type { DeliveryInstructionsDTO } from "./delivery-instructions";
import type { LabelReadDTO, ParcelDTO, ParcelHandover } from "./parcels";
import type { ProblemJSON } from "./problem";
import type { NotificationReadResponseDTO } from "./notification-destinations";
import type { InboxArchiveDTO, InboxArchiveRequest, InboxCountDTO, InboxCutoffRequest, InboxPageDTO, InboxReadAllDTO } from "./notification-inbox";

/** Codegen entry only. Every field forces a type into the schema. */
export interface DriverContract {
  notificationRead: NotificationReadResponseDTO;
  inboxPage: InboxPageDTO;
  inboxCount: InboxCountDTO;
  inboxCutoff: InboxCutoffRequest;
  inboxReadAll: InboxReadAllDTO;
  inboxArchiveRequest: InboxArchiveRequest;
  inboxArchive: InboxArchiveDTO;
  me: DriverMeDTO;
  meRoute: DriverMeRouteDTO;
  avatarRequest: AvatarRequest;
  dutyRequest: DutyRequest;
  dutyResponse: DutyResponse;
  routeToday: DriverRouteTodayDTO;
  nextRun: NextRunDTO;
  route: DriverRouteDTO;
  routeVan: RouteVanDTO;
  routeSummary: DriverRouteSummaryDTO;
  stop: DriverStopDTO;
  warehousePlace: WarehousePlaceDTO;
  dropAddress: DropAddressDTO;
  deliveryInstructions: DeliveryInstructionsDTO;
  pickupBag: PickupBagDTO;
  dropBag: DropBagDTO;
  dropOutcome: DropOutcomeDTO;
  location: DriverLocationDTO;
  arriveRequest: ArriveRequest;
  pickupRequest: PickupRequest;
  pickupMissing: PickupMissingDTO;
  deliverRequest: DeliverRequest;
  deliverProof: DeliverProofDTO;
  failRequest: FailRequest;
  proofPresignRequest: ProofPresignRequest;
  proofPresignResponse: ProofPresignResponse;
  history: DriverHistoryDTO;
  historyDay: DriverHistoryDayDTO;
  routeHistory: DriverRouteHistoryDTO;
  historyStop: DriverHistoryStopDTO;
  vehicleCheckState: DriverVehicleCheckState;
  vehicleCheckEntry: VehicleCheckEntry;
  vehicleCheckRequest: VehicleCheckRequest;
  vehicleCheckResponse: VehicleCheckResponse;
  parcel: ParcelDTO;
  parcelHandover: ParcelHandover;
  labelRead: LabelReadDTO;
  parcelsUnaccounted: ParcelsUnaccountedProblem;
  problem: ProblemJSON;
}
