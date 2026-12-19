package com.effyshopping.driver.mobile.features.route.data

import com.effyshopping.driver.mobile.contract.ArriveRequest
import com.effyshopping.driver.mobile.contract.DeliverProofDTO
import com.effyshopping.driver.mobile.contract.DeliverRequest
import com.effyshopping.driver.mobile.contract.DeliveryFailureReason
import com.effyshopping.driver.mobile.contract.DriverHistoryDTO
import com.effyshopping.driver.mobile.contract.DriverHistoryStopDTO
import com.effyshopping.driver.mobile.contract.DriverLocationDTO
import com.effyshopping.driver.mobile.contract.DriverRouteDTO
import com.effyshopping.driver.mobile.contract.DriverRouteHistoryDTO
import com.effyshopping.driver.mobile.contract.DriverRouteSummaryDTO
import com.effyshopping.driver.mobile.contract.DriverRouteTodayDTO
import com.effyshopping.driver.mobile.contract.DriverStopDTO
import com.effyshopping.driver.mobile.contract.DropOutcomeDTO
import com.effyshopping.driver.mobile.contract.FailRequest
import com.effyshopping.driver.mobile.contract.HandoverPreference
import com.effyshopping.driver.mobile.contract.ParcelZone
import com.effyshopping.driver.mobile.contract.PickupMissingDTO
import com.effyshopping.driver.mobile.contract.PickupMissingReason
import com.effyshopping.driver.mobile.contract.PickupRequest
import com.effyshopping.driver.mobile.contract.ProofMethod as DtoProofMethod
import com.effyshopping.driver.mobile.contract.ProofPresignRequest
import com.effyshopping.driver.mobile.contract.ProofPresignResponse
import com.effyshopping.driver.mobile.contract.StopStatus
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.http.effyJson
import com.effyshopping.driver.mobile.core.http.ensureSuccess
import com.effyshopping.driver.mobile.core.offline.LastCopies
import com.effyshopping.driver.mobile.core.offline.OfflineQueue
import com.effyshopping.driver.mobile.core.offline.PendingAction
import com.effyshopping.driver.mobile.core.offline.PendingProof
import com.effyshopping.driver.mobile.core.offline.ProofOutbox
import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.offline.withReplay
import com.effyshopping.driver.mobile.core.platform.imageContentType
import com.effyshopping.driver.mobile.core.platform.uploadBytes
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.core.scan.ReadLog
import com.effyshopping.driver.mobile.core.scan.toWire
import com.effyshopping.driver.mobile.features.route.domain.BagState
import com.effyshopping.driver.mobile.features.route.domain.DropAddress
import com.effyshopping.driver.mobile.features.route.domain.DropBag
import com.effyshopping.driver.mobile.features.route.domain.DropOutcome
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.Handover
import com.effyshopping.driver.mobile.features.route.domain.HistoryDay
import com.effyshopping.driver.mobile.features.route.domain.HistoryPage
import com.effyshopping.driver.mobile.features.route.domain.HistoryStop
import com.effyshopping.driver.mobile.features.route.domain.LocationFix
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.PickupBag
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteHistory
import com.effyshopping.driver.mobile.features.route.domain.RouteRepository
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.RouteSummary
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.util.network.UnresolvedAddressException
import kotlinx.coroutines.CancellationException
import kotlinx.io.IOException
import kotlinx.serialization.json.Json

/**
 * The route over `edge-api/driver` (135). The wire never leaves this file (Principle VI). Every step goes through the
 * offline queue: with no signal it is saved, sent later under the same changeId, and the stop reads as done here meanwhile.
 */
class HttpRouteRepository(
    private val api: HttpClient,
    private val offline: OfflineQueue,
    private val proofs: ProofOutbox,
    /** Where the phone is, for each step's record; null when it doesn't know. */
    private val location: suspend () -> LocationFix? = { null },
    private val lastCopies: LastCopies? = null,
    private val json: Json = Json { encodeDefaults = true },
    /** Told when a picture did not reach storage, with a bounded reason - never the picture. */
    private val onProofUploadFailed: (reason: String) -> Unit = {},
) : RouteRepository {

    override suspend fun today(): RouteToday {
        val read = try {
            fetchToday()
        } catch (e: AppException) {
            if (e.error != AppError.Network) throw e
            lastCopies?.get(LastCopies.TODAY)
                ?.let { raw -> runCatching { effyJson.decodeFromString(DriverRouteTodayDTO.serializer(), raw) }.getOrNull() }
                ?.toDomain()?.copy(stale = true)
                ?: throw e
        }
        return read.copy(current = read.current?.let(::withSaved))
    }

    private suspend fun fetchToday(): RouteToday = request {
        val dto = api.get("driver/v1/route").ensureSuccess().body<DriverRouteTodayDTO>()
        lastCopies?.put(LastCopies.TODAY, effyJson.encodeToString(DriverRouteTodayDTO.serializer(), dto))
        dto.toDomain()
    }

    /** A step saved on the phone and not sent yet is done as far as the driver is concerned. */
    private fun withSaved(route: Route): Route {
        val queued = offline.mine().map { it.path }
        return route.copy(
            stops = route.stops.map { s ->
                val proof = proofs.pending.value.firstOrNull { it.stopId == s.stopId }
                when {
                    s.settled -> s
                    proof != null -> s.copy(state = if (proof.kind == "fail") StopState.FAILED else StopState.DONE)
                    queued.any { it == stepPath(s.stopId, "pickup") || it == stepPath(s.stopId, "deliver") } -> s.copy(state = StopState.DONE)
                    queued.any { it == stepPath(s.stopId, "fail") } -> s.copy(state = StopState.FAILED)
                    queued.any { it == stepPath(s.stopId, "arrive") } -> s.copy(state = StopState.ARRIVED)
                    else -> s
                }
            },
        )
    }

    override suspend fun arrive(stopId: String, changeId: String): WriteOutcome {
        val path = stepPath(stopId, "arrive")
        val body = ArriveRequest(changeID = changeId, location = location()?.toWire())
        return send(path, json.encodeToString(ArriveRequest.serializer(), body), changeId, "Arrived at a stop") {
            api.post(path) { setBody(body) }.ensureSuccess()
        }
    }

    override suspend fun pickup(stopId: String, changeId: String, missing: List<MissingPickup>): WriteOutcome {
        val path = stepPath(stopId, "pickup")
        val body = PickupRequest(
            changeID = changeId,
            reads = ReadLog.drain().orEmpty(),
            missing = missing.map { PickupMissingDTO(parcelID = it.parcelId, reason = PickupMissingReason.entries.first { r -> r.value == it.reason.wire }) },
            location = location()?.toWire(),
        )
        return send(path, json.encodeToString(PickupRequest.serializer(), body), changeId, "Pick up at a warehouse") {
            api.post(path) { setBody(body) }.ensureSuccess()
        }
    }

    /**
     * Presign → upload → deliver. With no signal the proof is kept, not lost: the image waits on the phone and is sent by
     * [flushProofs] under the same changeId, and the drop reads as delivered here meanwhile.
     */
    override suspend fun deliver(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>): WriteOutcome =
        try {
            sendDelivery(stopId, method, bytes, note, changeId, handed)
            WriteOutcome.SENT
        } catch (e: AppException) {
            if (e.error != AppError.Network) throw e
            proofs.add(PendingProof(changeId, stopId, KIND_DELIVER, method.name.lowercase(), note, handed = handed), bytes)
            WriteOutcome.QUEUED
        }

    /** A failed drop: the photo of the door (required unless "other"), the reason, and a note. Kept like a proof with no signal. */
    override suspend fun fail(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?): WriteOutcome {
        if (photo == null) {
            val path = stepPath(stopId, "fail")
            val body = FailRequest(changeID = changeId, reason = reason.toWire(), note = note, location = location()?.toWire())
            return send(path, json.encodeToString(FailRequest.serializer(), body), changeId, "Record a drop not delivered") {
                api.post(path) { setBody(body) }.ensureSuccess()
            }
        }
        return try {
            sendFailure(stopId, reason, photo, note, changeId)
            WriteOutcome.SENT
        } catch (e: AppException) {
            if (e.error != AppError.Network) throw e
            proofs.add(PendingProof(changeId, stopId, KIND_FAIL, reason.toWire().value, note), photo)
            WriteOutcome.QUEUED
        }
    }

    /**
     * Send every picture waiting on the phone, oldest first. Stops at the first sign the connection is still down; one the
     * platform refuses is dropped and shown in the "Not recorded" banner.
     */
    suspend fun flushProofs() {
        for (p in proofs.mine()) {
            val bytes = proofs.bytes(p.changeId)
            if (bytes == null) {
                refuse(p)
                continue
            }
            try {
                if (p.kind == KIND_FAIL) {
                    val reason = DeliveryFailureReason.entries.firstOrNull { it.value == p.method }?.toDomain()
                    if (reason == null) { refuse(p); continue }
                    sendFailure(p.stopId, reason, bytes, p.note, p.changeId)
                } else {
                    val method = ProofMethod.entries.firstOrNull { it.name.equals(p.method, ignoreCase = true) }
                    if (method == null) { refuse(p); continue }
                    sendDelivery(p.stopId, method, bytes, p.note, p.changeId, p.handed)
                }
                proofs.remove(p.changeId)
            } catch (e: AppException) {
                when (e.error) {
                    AppError.Network, AppError.Unavailable, AppError.Unauthenticated, is AppError.RateLimited -> return
                    AppError.Unexpected -> {
                        proofs.bumpAttempts(p.changeId)
                        if (p.attempts + 1 < MAX_PROOF_ATTEMPTS) return
                        refuse(p)
                    }
                    // Already recorded: the first send landed and its answer was lost.
                    AppError.Conflict -> proofs.remove(p.changeId)
                    else -> refuse(p)
                }
            }
        }
    }

    private fun refuse(p: PendingProof) {
        proofs.remove(p.changeId)
        offline.recordRefused(PendingAction(p.changeId, stepPath(p.stopId, p.kind), "", if (p.kind == KIND_FAIL) FAIL_LABEL else PROOF_LABEL))
    }

    /** Presign and upload; the key of what landed. A failed upload is treated as no signal: the picture waits. */
    private suspend fun upload(stopId: String, changeId: String, bytes: ByteArray): String {
        val contentType = imageContentType(bytes)
        val presign = request {
            api.post("driver/v1/stops/$stopId/proof/presign") {
                setBody(ProofPresignRequest(changeID = changeId, contentType = contentType, fileSize = bytes.size.toLong()))
            }.ensureSuccess().body<ProofPresignResponse>()
        }
        if (!uploadBytes(presign.uploadURL, bytes, contentType)) {
            onProofUploadFailed("upload_rejected")
            throw AppException(AppError.Network)
        }
        return presign.mediaKey
    }

    private suspend fun sendDelivery(stopId: String, method: ProofMethod, bytes: ByteArray, note: String?, changeId: String, handed: List<HandedOver>) {
        val key = upload(stopId, changeId, bytes)
        // Exhaustive, so a new method is a compile error rather than silently recorded as another.
        val wire = when (method) {
            ProofMethod.PHOTO -> DtoProofMethod.Photo
            ProofMethod.SIGNATURE -> DtoProofMethod.Signature
            ProofMethod.CONTACTLESS -> DtoProofMethod.Contactless
        }
        val body = DeliverRequest(
            changeID = changeId,
            proof = DeliverProofDTO(method = wire, mediaKey = key, note = note),
            parcels = handed.toWire(),
            location = location()?.toWire(),
        )
        request { api.post(stepPath(stopId, "deliver")) { setBody(body) }.ensureSuccess() }
    }

    private suspend fun sendFailure(stopId: String, reason: FailureReason, photo: ByteArray, note: String?, changeId: String) {
        val key = upload(stopId, changeId, photo)
        val body = FailRequest(changeID = changeId, reason = reason.toWire(), note = note, photoKey = key, location = location()?.toWire())
        request { api.post(stepPath(stopId, "fail")) { setBody(body) }.ensureSuccess() }
    }

    override suspend fun history(before: String?): HistoryPage = request {
        val dto = api.get("driver/v1/history" + (before?.let { "?before=$it" } ?: "")).ensureSuccess().body<DriverHistoryDTO>()
        HistoryPage(dto.days.map { d -> HistoryDay(d.date, d.routes.map { it.toDomain() }) }, dto.nextBefore)
    }

    override suspend fun historyRoute(routeId: String): RouteHistory = request {
        val dto = api.get("driver/v1/history/$routeId").ensureSuccess().body<DriverRouteHistoryDTO>()
        RouteHistory(dto.route.toDomain(), dto.stops.map { it.toDomain() })
    }

    private suspend inline fun send(path: String, bodyJson: String, changeId: String, label: String, crossinline post: suspend () -> Unit): WriteOutcome =
        request {
            offline.withReplay(path, bodyJson, changeId, label, queued = { WriteOutcome.QUEUED }) {
                post()
                WriteOutcome.SENT
            }
        }

    private suspend inline fun <T> request(block: () -> T): T =
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: AppException) {
            throw e
        } catch (e: IOException) {
            throw AppException(AppError.Network)
        } catch (e: UnresolvedAddressException) {
            throw AppException(AppError.Network)
        } catch (e: Throwable) {
            throw AppException(AppError.Unexpected)
        }
}

private const val KIND_DELIVER = "deliver"
private const val KIND_FAIL = "fail"
private const val PROOF_LABEL = "Proof of delivery"
private const val FAIL_LABEL = "A drop not delivered"
private const val MAX_PROOF_ATTEMPTS = 5

internal fun stepPath(stopId: String, step: String) = "driver/v1/stops/$stopId/$step"

private fun LocationFix.toWire() = DriverLocationDTO(accuracyM = accuracyM, at = atIso, lat = lat, lng = lng)

internal fun DriverRouteTodayDTO.toDomain() = RouteToday(
    dateIso = date,
    onDuty = onDuty,
    nextRunTime = next?.runTime,
    current = current?.toDomain(),
    finished = finished.map { it.toDomain() },
    locationWanted = locationWanted,
)

internal fun DriverRouteDTO.toDomain() = Route(
    routeId = routeID,
    number = number.toInt(),
    runTime = runTime,
    status = when (status) {
        "started" -> RouteStatus.STARTED
        "finished" -> RouteStatus.FINISHED
        "ended" -> RouteStatus.ENDED
        else -> RouteStatus.PLANNED
    },
    vanRegistration = van.registration,
    vanChilled = van.chilled,
    vanFrozen = van.frozen,
    lengthKm = lengthKM,
    minutes = minutes.toInt(),
    drops = drops.toInt(),
    stops = stops.mapNotNull { it.toDomain() },
)

/** A stop of a kind this build does not know is left out, never guessed at. */
internal fun DriverStopDTO.toDomain(): Stop? {
    val kind = when (kind) {
        "pickup" -> StopKind.PICKUP
        "drop" -> StopKind.DROP
        "return" -> StopKind.RETURN
        else -> return null
    }
    return Stop(
        stopId = stopID,
        seq = seq.toInt(),
        kind = kind,
        state = status.toDomain(),
        warehouseName = warehouse?.name,
        warehouseAddress = warehouse?.address?.takeIf { it.isNotBlank() },
        orderNumber = orderNumber,
        address = address?.let { DropAddress(it.customerName, it.full, it.suburb, it.postcode, it.phone?.takeIf { p -> p.isNotBlank() }) },
        // Exhaustive on purpose: a third preference on the wire must fail to compile here.
        handover = when (instructions?.handover) {
            HandoverPreference.LeaveAtDoor -> Handover.LeaveAtDoor
            HandoverPreference.MeetAtDoor -> Handover.MeetAtDoor
            null -> null
        },
        instructionNote = instructions?.note?.trim()?.takeIf { it.isNotEmpty() },
        proofLead = proofLead?.toDomain(),
        dropBags = dropBags.map { DropBag(it.parcelID, it.code, it.storage.toDomain()) },
        outcome = outcome?.toDomain(),
        pickupBags = pickupBags.map {
            PickupBag(
                it.parcelID, it.code, it.orderNumber, it.storage.toDomain(),
                when (it.state) {
                    "with_driver" -> BagState.WITH_DRIVER
                    "missing" -> BagState.MISSING
                    else -> BagState.TO_PICK_UP
                },
            )
        },
        bagsExpected = bagsExpected.toInt(),
        bagsIn = bagsIn.toInt(),
    )
}

internal fun DriverRouteSummaryDTO.toDomain() = RouteSummary(
    routeId = routeID, dateIso = date, runTime = runTime, status = status, delivered = delivered.toInt(), failed = failed.toInt(),
    removed = removed.toInt(), lengthKm = lengthKM, minutes = minutes.toInt(),
)

private fun DriverHistoryStopDTO.toDomain() = HistoryStop(
    stopId = stopID,
    seq = seq.toInt(),
    kind = when (kind) {
        "pickup" -> StopKind.PICKUP
        "return" -> StopKind.RETURN
        else -> StopKind.DROP
    },
    state = status.toDomain(),
    place = place,
    orderNumber = orderNumber,
    outcome = outcome?.toDomain(),
    arrivedAtIso = arrivedAt,
    finishedAtIso = finishedAt,
)

private fun StopStatus.toDomain() = when (this) {
    StopStatus.Pending -> StopState.PENDING
    StopStatus.Arrived -> StopState.ARRIVED
    StopStatus.Done -> StopState.DONE
    StopStatus.Failed -> StopState.FAILED
    StopStatus.Removed -> StopState.REMOVED
}

private fun ParcelZone.toDomain() = when (this) {
    ParcelZone.Frozen -> Storage.FROZEN
    ParcelZone.Chilled -> Storage.CHILLED
    ParcelZone.Ambient -> Storage.AMBIENT
}

private fun DropOutcomeDTO.toDomain(): DropOutcome =
    if (kind == "failed") DropOutcome.Failed(reason?.toDomain(), at) else DropOutcome.Delivered(method?.toDomain(), at)

/** A code proof is the customer's word; it reads as no driver method. */
internal fun DtoProofMethod.toDomain(): ProofMethod? = when (this) {
    DtoProofMethod.Photo -> ProofMethod.PHOTO
    DtoProofMethod.Signature -> ProofMethod.SIGNATURE
    DtoProofMethod.Contactless -> ProofMethod.CONTACTLESS
    DtoProofMethod.Code -> null
}

internal fun DeliveryFailureReason.toDomain(): FailureReason = when (this) {
    DeliveryFailureReason.NobodyHome -> FailureReason.NOBODY_HOME
    DeliveryFailureReason.WrongAddress -> FailureReason.WRONG_ADDRESS
    DeliveryFailureReason.CustomerRefused -> FailureReason.CUSTOMER_REFUSED
    DeliveryFailureReason.AccessBlocked -> FailureReason.ACCESS_BLOCKED
    DeliveryFailureReason.Other -> FailureReason.OTHER
}

internal fun FailureReason.toWire(): DeliveryFailureReason = when (this) {
    FailureReason.NOBODY_HOME -> DeliveryFailureReason.NobodyHome
    FailureReason.WRONG_ADDRESS -> DeliveryFailureReason.WrongAddress
    FailureReason.CUSTOMER_REFUSED -> DeliveryFailureReason.CustomerRefused
    FailureReason.ACCESS_BLOCKED -> DeliveryFailureReason.AccessBlocked
    FailureReason.OTHER -> DeliveryFailureReason.Other
}
