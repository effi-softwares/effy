// GENERATED FROM packages/shared-types/src/driver.ts (+ problem.ts) - DO NOT EDIT.
// Regenerate: pnpm --filter @effy/shared-types driver-contract:gen
// The wire contract lives in TypeScript ONCE (Principle II); this file is derived and diff-guarded.

package com.effyshopping.driver.mobile.contract

import kotlinx.serialization.*
import kotlinx.serialization.json.*
import kotlinx.serialization.descriptors.*
import kotlinx.serialization.encoding.*

/**
 * `POST /driver/v1/stops/{stopId}/arrive`.
 */
@Serializable
data class ArriveRequest (
    @SerialName("changeId")
    val changeID: String,

    val location: DriverLocationDTO? = null
)

/**
 * Where the phone was, as the app read it. Sent with every step and on its own while on
 * duty (`POST /driver/v1/location`).
 */
@Serializable
data class DriverLocationDTO (
    val accuracyM: Long? = null,

    /**
     * When the phone read it (ISO).
     */
    val at: String,

    val lat: Double,
    val lng: Double
)

/**
 * PUT /driver/v1/avatar: answered with the fresh `DriverMeDTO`.
 */
@Serializable
data class AvatarRequest (
    val avatar: String
)

/**
 * The proof a drop is closed with.
 */
@Serializable
data class DeliverProofDTO (
    val code: String? = null,
    val mediaKey: String? = null,
    val method: ProofMethod,
    val note: String? = null
)

@Serializable
enum class ProofMethod(val value: String) {
    @SerialName("code") Code("code"),
    @SerialName("contactless") Contactless("contactless"),
    @SerialName("photo") Photo("photo"),
    @SerialName("signature") Signature("signature");
}

/**
 * `POST /driver/v1/stops/{stopId}/deliver`.
 */
@Serializable
data class DeliverRequest (
    @SerialName("changeId")
    val changeID: String,

    val location: DriverLocationDTO? = null,

    /**
     * Per bag (scan | typed | manual); a bag not named is handed over `manual`.
     */
    val parcels: List<ParcelHandover>? = null,

    val proof: DeliverProofDTO
)

@Serializable
data class ParcelHandover (
    val method: HandoverMethod,
    val parcelCode: String? = null,

    @SerialName("parcelId")
    val parcelID: String? = null
)

/**
 * How a package was handed over: scanned from its label, its code typed (a torn label), or
 * ticked by hand.
 */
@Serializable
enum class HandoverMethod(val value: String) {
    @SerialName("manual") Manual("manual"),
    @SerialName("scan") Scan("scan"),
    @SerialName("typed") Typed("typed");
}

@Serializable
data class DeliveryInstructionsDTO (
    val handover: HandoverPreference? = null,

    /**
     * Plain text, already normalised; never interpreted as markup.
     */
    val note: String? = null
)

/**
 * Delivery instructions: how to hand the order over, and a short note. The vocabulary, the
 * length limit and the normalisation rule live here only; the customer surfaces use them
 * for a remaining-characters count and checkout calls `normaliseDeliveryInstructions`
 * itself, so client and server agree. `delivery-instructions.fixtures.json` is the rule's
 * table of cases.
 */
@Serializable
enum class HandoverPreference(val value: String) {
    @SerialName("leave_at_door") LeaveAtDoor("leave_at_door"),
    @SerialName("meet_at_door") MeetAtDoor("meet_at_door");
}

/**
 * A drop's address, while the route is live; history shows the suburb only.
 */
@Serializable
data class DropAddressDTO (
    val customerName: String,

    /**
     * One line, as the customer gave it.
     */
    val full: String,

    /**
     * The checkout phone, for calling from the door; only on a live route.
     */
    val phone: String? = null,

    val postcode: String,
    val suburb: String
)

@Serializable
data class DropBagDTO (
    val code: String,

    @SerialName("parcelId")
    val parcelID: String,

    val storage: ParcelZone
)

@Serializable
enum class ParcelZone(val value: String) {
    @SerialName("ambient") Ambient("ambient"),
    @SerialName("chilled") Chilled("chilled"),
    @SerialName("frozen") Frozen("frozen");
}

/**
 * What happened at a drop: delivered (how) or failed (why). Null while it is open.
 */
@Serializable
data class DropOutcomeDTO (
    val at: String,

    /**
     * `delivered` | `failed`.
     */
    val kind: String,

    /**
     * Delivered: how.
     */
    val method: ProofMethod? = null,

    /**
     * Failed: why.
     */
    val reason: DeliveryFailureReason? = null
)

@Serializable
enum class DeliveryFailureReason(val value: String) {
    @SerialName("access_blocked") AccessBlocked("access_blocked"),
    @SerialName("customer_refused") CustomerRefused("customer_refused"),
    @SerialName("nobody_home") NobodyHome("nobody_home"),
    @SerialName("other") Other("other"),
    @SerialName("wrong_address") WrongAddress("wrong_address");
}

/**
 * POST /driver/v1/duty. Going off duty is refused (409 `route_unfinished`) while the driver
 * has bags on board or an open return stop; with a route not yet started it succeeds and
 * the route goes back to dispatch (135).
 */
@Serializable
data class DutyRequest (
    @SerialName("changeId")
    val changeID: String,

    /**
     * When the driver expects to finish, if they say; absence means unknown. Never defaulted to
     * a shift length: a guess would decide someone's workload as if it were a fact.
     */
    val expectedEndAt: String? = null,

    val onDuty: Boolean
)

@Serializable
data class DutyResponse (
    val dutyStatus: DriverDutyStatus,

    /**
     * null: the driver did not say. Render as "unknown", never as a time.
     */
    val expectedEndAt: String? = null,

    val since: String? = null
)

@Serializable
enum class DriverDutyStatus(val value: String) {
    @SerialName("off_duty") OffDuty("off_duty"),
    @SerialName("on_duty") OnDuty("on_duty");
}

/**
 * `POST /driver/v1/stops/{stopId}/fail`.
 */
@Serializable
data class FailRequest (
    @SerialName("changeId")
    val changeID: String,

    val location: DriverLocationDTO? = null,

    /**
     * Required for `other`; at most 500.
     */
    val note: String? = null,

    /**
     * Required unless `other`: the door, from the proof presign.
     */
    val photoKey: String? = null,

    val reason: DeliveryFailureReason
)

@Serializable
data class DriverHistoryDTO (
    val days: List<DriverHistoryDayDTO>,

    /**
     * Pass as `before` for older days; null at the end.
     */
    val nextBefore: String? = null
)

/**
 * `GET /driver/v1/history?before=`: days of routes, newest first.
 */
@Serializable
data class DriverHistoryDayDTO (
    val date: String,
    val routes: List<DriverRouteSummaryDTO>
)

/**
 * A route in a list: Today's finished routes and history.
 */
@Serializable
data class DriverRouteSummaryDTO (
    val date: String,
    val delivered: Long,
    val failed: Long,

    @SerialName("lengthKm")
    val lengthKM: Double,

    val minutes: Long,
    val removed: Long,

    @SerialName("routeId")
    val routeID: String,

    val runTime: String? = null,
    val status: String
)

/**
 * One stop of a past route: suburb only, never a full address.
 */
@Serializable
data class DriverHistoryStopDTO (
    val arrivedAt: String? = null,
    val finishedAt: String? = null,
    val kind: String,
    val orderNumber: String? = null,
    val outcome: DropOutcomeDTO? = null,

    /**
     * Pickup and return: the warehouse name. Drop: the suburb.
     */
    val place: String,

    /**
     * A drop's proof can still be seen (180 days).
     */
    val proofViewable: Boolean,

    val seq: Long,
    val status: StopStatus,

    @SerialName("stopId")
    val stopID: String
)

/**
 * `pending` → `arrived` → `done`; a drop may end `failed`; a drop or pickup taken off the
 * route is `removed`.
 */
@Serializable
enum class StopStatus(val value: String) {
    @SerialName("arrived") Arrived("arrived"),
    @SerialName("done") Done("done"),
    @SerialName("failed") Failed("failed"),
    @SerialName("pending") Pending("pending"),
    @SerialName("removed") Removed("removed");
}

@Serializable
data class InboxArchiveDTO (
    val archived: Boolean,
    val id: String
)

/**
 * `PATCH …/{id}`.
 */
@Serializable
data class InboxArchiveRequest (
    val archived: Boolean
)

/**
 * `GET …/unseen-count` and `POST …/seen`.
 */
@Serializable
data class InboxCountDTO (
    val unseenCount: Double
)

/**
 * `POST …/seen` and `POST …/read-all`: the createdAt of the newest item the person was
 * shown.
 */
@Serializable
data class InboxCutoffRequest (
    val before: String
)

/**
 * `GET /{audience}/v1/notifications`.
 */
@Serializable
data class InboxPageDTO (
    /**
     * First page only: the categories that have listed items. null on later pages.
     */
    val categories: List<String>? = null,

    /**
     * Newest first.
     */
    val items: List<InboxItemDTO>,

    /**
     * null at the end.
     */
    val nextCursor: String? = null,

    /**
     * Important unread items still pinned; first page only, otherwise empty. Never repeated in
     * `items`.
     */
    val pinned: List<InboxItemDTO>,

    val unseenCount: Double
)

/**
 * One notification in a list.
 */
@Serializable
data class InboxItemDTO (
    val body: String,
    val category: String,

    /**
     * ISO 8601.
     */
    val createdAt: String,

    /**
     * As stored (109's vocabulary); parse it with the same lenient parser as a push.
     */
    val destination: Map<String, String>,

    /**
     * "Ends Sun", only for offers, news, announcements and important items with an end;
     * otherwise null.
     */
    val endsLabel: String? = null,

    val id: String,

    /**
     * A message's picture (112), at Effy's public picture address; null for everything else.
     */
    @SerialName("imageUrl")
    val imageURL: String? = null,

    val importance: Importance,

    /**
     * The order it is about, as the customer knows it ("EFY-7K2M9P"); null when it is not about
     * an order.
     */
    val orderNumber: String? = null,

    val pinnedUntil: String? = null,
    val readAt: String? = null,

    /**
     * What it belongs to (123): the one order or the one run it is about, so everything about
     * it is one row (`foldInbox`). Worked out when the inbox is read; null for an item that
     * stands alone.
     */
    val thread: String? = null,

    val title: String,
    val type: String
)

@Serializable
enum class Importance(val value: String) {
    @SerialName("important") Important("important"),
    @SerialName("normal") Normal("normal");
}

/**
 * `POST …/read-all`.
 */
@Serializable
data class InboxReadAllDTO (
    val unseenCount: Double,
    val updated: Double
)

/**
 * One read as the client made and judged it. `clientReadId` makes an offline replay record
 * once; `deviceAt` is when it happened on the device, kept however late it arrives.
 */
@Serializable
data class LabelReadDTO (
    val appVersion: String? = null,

    @SerialName("clientReadId")
    val clientReadID: String,

    val deviceAt: String,

    @SerialName("deviceId")
    val deviceID: String? = null,

    val method: ReadMethod,
    val outcome: ReadOutcome,
    val parcelCode: String? = null,
    val raw: String
)

/**
 * How a read was made. A bag ticked by hand is not a read: it is a hand-over with method
 * `manual`.
 */
@Serializable
enum class ReadMethod(val value: String) {
    @SerialName("scan") Scan("scan"),
    @SerialName("typed") Typed("typed");
}

/**
 * What a read means, everywhere. `not_found` is decided by the server only.
 */
@Serializable
enum class ReadOutcome(val value: String) {
    @SerialName("accepted") Accepted("accepted"),
    @SerialName("already_counted") AlreadyCounted("already_counted"),
    @SerialName("belongs_elsewhere") BelongsElsewhere("belongs_elsewhere"),
    @SerialName("cancelled") Cancelled("cancelled"),
    @SerialName("not_a_label") NotALabel("not_a_label"),
    @SerialName("not_found") NotFound("not_found"),
    @SerialName("not_on_this_work") NotOnThisWork("not_on_this_work"),
    @SerialName("voided") Voided("voided");
}

/**
 * GET /driver/v1/me: the record-backed identity. Display strings only.
 */
@Serializable
data class DriverMeDTO (
    /**
     * The picture they chose (`AVATARS`, 125); null until they have.
     */
    val avatar: String? = null,

    val dutyStatus: DriverDutyStatus,
    val id: String,
    val name: String,

    /**
     * Their live route today (planned or started), or null (135).
     */
    val route: DriverMeRouteDTO? = null,

    val vehicle: DriverVehicle,

    /**
     * Today's pre-trip vehicle check: `due` until answered (no work until then), `unsafe` until
     * a dispatcher clears it, `none` with no vehicle.
     */
    val vehicleCheck: DriverVehicleCheckState? = null,

    val workEmail: String
)

/**
 * The driver's live route as `me` names it: its state only; the route itself is `GET
 * /driver/v1/route`.
 */
@Serializable
data class DriverMeRouteDTO (
    /**
     * `planned` | `started`.
     */
    val status: String
)

/**
 * What the driver is driving, for their Account screen, read from their open vehicle
 * holding. Both fields are null when they hold no vehicle.
 */
@Serializable
data class DriverVehicle (
    val plate: String? = null,
    val type: String? = null
)

/**
 * The state of the driver's vehicle check today.
 */
@Serializable
data class DriverVehicleCheckState (
    /**
     * `due` | `ok` | `unsafe` | `none`, a string on the wire; the app treats an unknown value
     * as `ok`.
     */
    val state: String,

    /**
     * "Toyota HiAce · ABC123", for the check screen's title.
     */
    val vehicleLabel: String? = null
)

/**
 * The next run today; null on the wire means "No more runs today".
 */
@Serializable
data class NextRunDTO (
    val runTime: String
)

/**
 * `POST /{audience}/v1/notifications/{id}/read` (109): the caller's own notification, now
 * read. `destination` is the stored one, as a plain object, so an app parses it with the
 * same lenient parser it uses for a push.
 */
@Serializable
data class NotificationReadResponseDTO (
    val destination: Map<String, String>,

    @SerialName("notificationId")
    val notificationID: String,

    /**
     * ISO 8601. The first read time; a repeat keeps it.
     */
    val readAt: String
)

/**
 * A live parcel as every surface sees it. `of` = this package's live bags.
 */
@Serializable
data class ParcelDTO (
    val code: String,
    val of: Long,

    @SerialName("parcelId")
    val parcelID: String,

    val seq: Long,
    val zone: ParcelZone
)

/**
 * The 409 when a pickup leaves a live bag neither scanned nor reported missing.
 */
@Serializable
data class ParcelsUnaccountedProblem (
    val detail: String,
    val parcels: List<Parcel>,
    val type: Type
)

@Serializable
data class Parcel (
    val code: String,
    val of: Long,
    val seq: Long
)

@Serializable
enum class Type(val value: String) {
    @SerialName("parcels_unaccounted") ParcelsUnaccounted("parcels_unaccounted");
}

/**
 * A bag a pickup expects. `state` follows its hand-overs on this route.
 */
@Serializable
data class PickupBagDTO (
    val code: String,
    val orderNumber: String,

    @SerialName("parcelId")
    val parcelID: String,

    /**
     * `to_pick_up` | `with_driver` | `missing`.
     */
    val state: String,

    val storage: ParcelZone
)

@Serializable
data class PickupMissingDTO (
    @SerialName("parcelId")
    val parcelID: String,

    val reason: PickupMissingReason
)

/**
 * Why a bag a pickup expects is not here.
 */
@Serializable
enum class PickupMissingReason(val value: String) {
    @SerialName("damaged") Damaged("damaged"),
    @SerialName("not_found") NotFound("not_found");
}

/**
 * `POST /driver/v1/stops/{stopId}/pickup`. Every expected bag is scanned (now or earlier at
 * this stop) or listed missing, else 409 `parcels_unaccounted`. A missing bag takes its
 * whole order off the route.
 */
@Serializable
data class PickupRequest (
    @SerialName("changeId")
    val changeID: String,

    val location: DriverLocationDTO? = null,
    val missing: List<PickupMissingDTO>,
    val reads: List<LabelReadDTO>
)

@Serializable
data class ProblemJSON (
    /**
     * A stable refusal code where the route defines one (e.g. `delivery_day_changed`), mapped
     * by the client to its own copy; `detail` is prose.
     */
    val code: String? = null,

    val detail: String? = null,

    /**
     * Field issues (the wire key is `errors`).
     */
    val errors: List<ProblemFieldIssue>? = null,

    val instance: String? = null,
    val status: Double,
    val title: String,
    val type: String
)

/**
 * RFC 9457 problem+json: the platform's one machine-readable error shape.
 */
@Serializable
data class ProblemFieldIssue (
    /**
     * The offending field path, or for a whole-request refusal a stable machine-readable code
     * (e.g. `cap_below_floor`, `bands_required`), so the client can say which rule was broken.
     */
    val field: String,

    val message: String
)

/**
 * POST /driver/v1/stops/{stopId}/proof/presign: a photo or signature for a drop, or the
 * photo of a failed one.
 */
@Serializable
data class ProofPresignRequest (
    @SerialName("changeId")
    val changeID: String,

    val contentType: String,
    val fileSize: Long
)

@Serializable
data class ProofPresignResponse (
    val mediaKey: String,

    @SerialName("uploadUrl")
    val uploadURL: String
)

/**
 * One route: its stops in order (pickups, drops, returns).
 */
@Serializable
data class DriverRouteDTO (
    val drops: Long,

    @SerialName("lengthKm")
    val lengthKM: Double,

    val minutes: Long,
    val number: Long,

    @SerialName("routeId")
    val routeID: String,

    /**
     * "15:00"; null for a demo route.
     */
    val runTime: String? = null,

    /**
     * `planned` | `started` | `finished` | `ended`.
     */
    val status: String,

    val stops: List<DriverStopDTO>,
    val van: RouteVanDTO
)

/**
 * One stop. `kind` says which fields are set: a pickup and a return name a warehouse; a
 * drop names an order and its address. One shape (not a union) so the generated Kotlin
 * stays one class.
 */
@Serializable
data class DriverStopDTO (
    val address: DropAddressDTO? = null,

    /**
     * Return: the bags to hand back at this warehouse, and how many it has scanned in.
     */
    val bagsExpected: Long,

    val bagsIn: Long,
    val dropBags: List<DropBagDTO>,
    val instructions: DeliveryInstructionsDTO? = null,

    /**
     * `pickup` | `drop` | `return`.
     */
    val kind: String,

    /**
     * Drop.
     */
    val orderNumber: String? = null,

    val outcome: DropOutcomeDTO? = null,

    /**
     * Pickup: every bag expected here for this route's drops.
     */
    val pickupBags: List<PickupBagDTO>,

    /**
     * How the customer asked for it to be handed over leads the proof chooser; never removes a
     * way.
     */
    val proofLead: ProofMethod? = null,

    val seq: Long,
    val status: StopStatus,

    @SerialName("stopId")
    val stopID: String,

    /**
     * Pickup and return.
     */
    val warehouse: WarehousePlaceDTO? = null
)

/**
 * The words a driver reads for a warehouse: its name and street address.
 */
@Serializable
data class WarehousePlaceDTO (
    val address: String,
    val name: String
)

@Serializable
data class RouteVanDTO (
    val chilled: Boolean,
    val frozen: Boolean,
    val registration: String
)

/**
 * `GET /driver/v1/history/{routeId}`.
 */
@Serializable
data class DriverRouteHistoryDTO (
    val route: DriverRouteSummaryDTO,
    val stops: List<DriverHistoryStopDTO>
)

/**
 * `GET /driver/v1/route`.
 */
@Serializable
data class DriverRouteTodayDTO (
    /**
     * Planned or started; null = "No route yet".
     */
    val current: DriverRouteDTO? = null,

    /**
     * Effy's today.
     */
    val date: String,

    /**
     * Today's finished or ended routes, newest first.
     */
    val finished: List<DriverRouteSummaryDTO>,

    /**
     * On duty: the app reports its location.
     */
    val locationWanted: Boolean,

    val next: NextRunDTO? = null,
    val onDuty: Boolean
)

@Serializable
data class VehicleCheckEntry (
    val answer: VehicleCheckAnswer,
    val item: VehicleCheckItem,
    val note: String? = null
)

@Serializable
enum class VehicleCheckAnswer(val value: String) {
    @SerialName("minor") Minor("minor"),
    @SerialName("ok") Ok("ok"),
    @SerialName("unsafe") Unsafe("unsafe");
}

/**
 * The six things a driver checks before taking the vehicle out.
 */
@Serializable
enum class VehicleCheckItem(val value: String) {
    @SerialName("body") Body("body"),
    @SerialName("brakes") Brakes("brakes"),
    @SerialName("cold_storage") ColdStorage("cold_storage"),
    @SerialName("lights") Lights("lights"),
    @SerialName("mirrors") Mirrors("mirrors"),
    @SerialName("tyres") Tyres("tyres");
}

/**
 * POST /driver/v1/vehicle-check: every item, once.
 */
@Serializable
data class VehicleCheckRequest (
    val answers: List<VehicleCheckEntry>,

    @SerialName("changeId")
    val changeID: String
)

@Serializable
data class VehicleCheckResponse (
    /**
     * `ok` | `unsafe`.
     */
    val state: String
)
