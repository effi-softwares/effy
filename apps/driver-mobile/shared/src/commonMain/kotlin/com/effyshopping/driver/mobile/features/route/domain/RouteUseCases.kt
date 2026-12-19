package com.effyshopping.driver.mobile.features.route.domain

import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.scan.HandedOver

/** The driver's day: the next run, the current route with its stops, and the routes finished today. */
class GetRouteToday(private val repository: RouteRepository) {
    suspend operator fun invoke(): RouteToday = repository.today()
}

/** "I'm here": starts the route at its first stop, and marks the stop arrived. */
class ArriveAtStop(private val repository: RouteRepository) {
    suspend operator fun invoke(stopId: String, changeId: String): WriteOutcome = repository.arrive(stopId, changeId)
}

/** Every bag at the warehouse scanned (the reads ride the request) or declared missing. */
class PickUpAtStop(private val repository: RouteRepository) {
    suspend operator fun invoke(stopId: String, changeId: String, missing: List<MissingPickup>): WriteOutcome =
        repository.pickup(stopId, changeId, missing)
}

/** A drop delivered, with its proof and how each bag was handed over. */
class DeliverDrop(private val repository: RouteRepository) {
    suspend operator fun invoke(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>): WriteOutcome =
        repository.deliver(stopId, changeId, method, bytes, note, handed)
}

/** A drop not delivered: why, a note (required for "other") and a photo of the door (required otherwise). */
class FailDrop(private val repository: RouteRepository) {
    suspend operator fun invoke(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?): WriteOutcome =
        repository.fail(stopId, changeId, reason, note, photo)
}

class GetHistory(private val repository: RouteRepository) {
    suspend operator fun invoke(before: String? = null): HistoryPage = repository.history(before)
}

class GetHistoryRoute(private val repository: RouteRepository) {
    suspend operator fun invoke(routeId: String): RouteHistory = repository.historyRoute(routeId)
}
