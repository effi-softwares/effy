package com.effyshopping.driver.mobile.features.route.domain

import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.scan.HandedOver

/**
 * A driver's route (135): pickups at Effy's warehouses first, then drops in the order the driver goes, then - after a
 * failed drop - a return stop at each warehouse that still has bags on board. Drivers start from quarters and are never
 * tied to a warehouse. No currency, ever: every number here is a count.
 */
enum class RouteStatus { PLANNED, STARTED, FINISHED, ENDED }

enum class StopKind { PICKUP, DROP, RETURN }

enum class StopState { PENDING, ARRIVED, DONE, FAILED, REMOVED }

enum class Storage { FROZEN, CHILLED, AMBIENT }

/** How a delivery was proved. A code is the customer's word, never chosen by the driver here. */
enum class ProofMethod { PHOTO, SIGNATURE, CONTACTLESS }

enum class FailureReason { NOBODY_HOME, WRONG_ADDRESS, CUSTOMER_REFUSED, ACCESS_BLOCKED, OTHER }

/** What the customer asked for at the door (066). */
enum class Handover(val driverSentence: String) {
    LeaveAtDoor("Leave it at the door"),
    MeetAtDoor("Hand it to the customer"),
}

/** Where a bag at a pickup stands: still on the warehouse shelf, in the van, or declared missing. */
enum class BagState { TO_PICK_UP, WITH_DRIVER, MISSING }

data class PickupBag(val parcelId: String, val code: String, val orderNumber: String, val storage: Storage, val state: BagState)

data class DropBag(val parcelId: String, val code: String, val storage: Storage)

data class DropAddress(val customerName: String, val full: String, val suburb: String, val postcode: String, val phone: String?) {
    /** "12 High St" - the first line of the address. */
    val street: String get() = full.split(", ").firstOrNull()?.takeIf { it.isNotBlank() } ?: full
}

/** What became of a drop. */
sealed interface DropOutcome {
    val atIso: String
    data class Delivered(val method: ProofMethod?, override val atIso: String) : DropOutcome
    data class Failed(val reason: FailureReason?, override val atIso: String) : DropOutcome
}

/** One stop on the route. Which fields are set depends on [kind]. */
data class Stop(
    val stopId: String,
    val seq: Int,
    val kind: StopKind,
    val state: StopState,
    /** Pickup and return: "Effy Warehouse North" and its address. */
    val warehouseName: String? = null,
    val warehouseAddress: String? = null,
    /** Drop. */
    val orderNumber: String? = null,
    val address: DropAddress? = null,
    val handover: Handover? = null,
    val instructionNote: String? = null,
    val proofLead: ProofMethod? = null,
    val dropBags: List<DropBag> = emptyList(),
    val outcome: DropOutcome? = null,
    /** Pickup. */
    val pickupBags: List<PickupBag> = emptyList(),
    /** Return: bags to hand back, and how many the warehouse has scanned in. */
    val bagsExpected: Int = 0,
    val bagsIn: Int = 0,
) {
    val settled: Boolean get() = state == StopState.DONE || state == StopState.FAILED || state == StopState.REMOVED

    /** Where Navigate goes. */
    val destination: String? get() = when (kind) {
        StopKind.DROP -> address?.full
        else -> warehouseAddress
    }?.trim()?.takeIf { it.isNotEmpty() }

    val coldBags: Int get() = when (kind) {
        StopKind.DROP -> dropBags.count { it.storage != Storage.AMBIENT }
        else -> pickupBags.count { it.storage != Storage.AMBIENT }
    }

    /** The bags this stop counts. */
    val bagCount: Int get() = when (kind) {
        StopKind.PICKUP -> pickupBags.count { it.state != BagState.MISSING }
        StopKind.DROP -> dropBags.size
        StopKind.RETURN -> bagsExpected
    }
}

data class Route(
    val routeId: String,
    val number: Int,
    /** "13:00"; null only for a store-review route. */
    val runTime: String?,
    val status: RouteStatus,
    val vanRegistration: String,
    val vanChilled: Boolean,
    val vanFrozen: Boolean,
    val lengthKm: Double,
    val minutes: Int,
    val drops: Int,
    val stops: List<Stop>,
) {
    /** The stops still to do, in order (pickups first - the server refuses a drop before them). */
    val toDo: List<Stop> get() = stops.filter { !it.settled }

    /** The next stop - the one Today and the route list point at. */
    val next: Stop? get() = toDo.firstOrNull()

    val dropsDone: Int get() = stops.count { it.kind == StopKind.DROP && it.state == StopState.DONE }
    val dropsFailed: Int get() = stops.count { it.kind == StopKind.DROP && it.state == StopState.FAILED }

    /** True while a pickup is still to do: drops wait for it. */
    val pickupsLeft: Boolean get() = stops.any { it.kind == StopKind.PICKUP && !it.settled }

    /** "Drop 3 of 9" - the number a stop has among its kind. */
    fun positionOf(stop: Stop): Pair<Int, Int> {
        val same = stops.filter { it.kind == stop.kind && it.state != StopState.REMOVED }
        return (same.indexOfFirst { it.stopId == stop.stopId } + 1) to same.size
    }

    fun stop(stopId: String): Stop? = stops.firstOrNull { it.stopId == stopId }
}

/** A route already over (Today's finished list, History). */
data class RouteSummary(
    val routeId: String,
    val dateIso: String,
    val runTime: String?,
    val status: String,
    val delivered: Int,
    val failed: Int,
    val removed: Int,
    val lengthKm: Double,
    val minutes: Int,
)

/** `GET /driver/v1/route`: the driver's day. */
data class RouteToday(
    val dateIso: String,
    val onDuty: Boolean,
    /** The next run time; null = no more runs today. */
    val nextRunTime: String?,
    /** The planned or started route; null = no route yet. */
    val current: Route?,
    val finished: List<RouteSummary>,
    /** On duty: the app reports where the driver is (on duty only, at most every 2 minutes). */
    val locationWanted: Boolean,
    /** The last copy kept on the phone, shown with no signal - not a fresh read. */
    val stale: Boolean = false,
)

enum class MissingReason(val wire: String, val words: String) {
    NOT_FOUND("not_found", "Not found"),
    DAMAGED("damaged", "Damaged"),
}

/** A bag the driver could not take at a pickup. Its whole order comes off the route. */
data class MissingPickup(val parcelId: String, val reason: MissingReason)

/** Where the phone is, for the route's next start and the step's record. */
data class LocationFix(val lat: Double, val lng: Double, val accuracyM: Long?, val atIso: String)

/** History: one route with its stops, as they ended. */
data class RouteHistory(val route: RouteSummary, val stops: List<HistoryStop>)

data class HistoryStop(
    val stopId: String,
    val seq: Int,
    val kind: StopKind,
    val state: StopState,
    /** The warehouse, or the drop's suburb. */
    val place: String,
    val orderNumber: String?,
    val outcome: DropOutcome?,
    val arrivedAtIso: String?,
    val finishedAtIso: String?,
)

data class HistoryPage(val days: List<HistoryDay>, val nextBefore: String?)

data class HistoryDay(val dateIso: String, val routes: List<RouteSummary>)

/**
 * The route's reads and steps. Every step carries a changeId (a repeat changes nothing) and, where the phone has one,
 * where it is. With no signal a step is saved and sent later ([WriteOutcome.QUEUED]); a proof photo waits on the phone.
 */
interface RouteRepository {
    suspend fun today(): RouteToday
    suspend fun arrive(stopId: String, changeId: String): WriteOutcome
    suspend fun pickup(stopId: String, changeId: String, missing: List<MissingPickup>): WriteOutcome
    suspend fun deliver(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>): WriteOutcome
    suspend fun fail(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?): WriteOutcome
    suspend fun history(before: String?): HistoryPage
    suspend fun historyRoute(routeId: String): RouteHistory
}
