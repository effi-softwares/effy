package com.effyshopping.driver.mobile.core.live

import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.RouteRepository
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DriverRepository
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.merge

/**
 * Rev 2 - "THE DRIVER'S WORK CHANGED: READ NOW", from one place.
 *
 * Every screen that shows work (Today, the route, a stop, History) re-reads when this speaks. It
 * speaks for two reasons:
 *  • **the server said so** - the live channel: a run planned a route, operations moved a drop or ended
 *  a route, or the channel (re)connected;
 *  • **the driver did something** - a write of theirs reached the platform. The server never announces
 *  a driver's own change back to them (it tells the shops, the customer and dispatch), so until this
 *  existed Today kept saying "Next · stop 1" after stop 1 was done.
 *
 * It speaks only once the platform has the change: a write that was sent, or a queued one the sync
 * coordinator has just delivered ([changed] is called from there too). A write saved with no signal is
 * not announced - re-reading then would fetch the copy without it.
 *
 * Screens also re-read when they are shown again (`shown`) - kept as the fallback.
 */
class WorkChanges(private val server: Flow<Unit>) {
    private val written = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    /** Only the driver's own writes: for the session, which listens to more of the live channel than work. */
    val own: Flow<Unit> get() = written

    /** A write of the driver's reached the platform. Never suspends; a burst is one re-read. */
    fun changed() {
        written.tryEmit(Unit)
    }

    /** The one stream every work-showing ViewModel collects. */
    val changes: Flow<Unit> get() = merge(server, written)
}

private fun WriteOutcome.reached() = this == WriteOutcome.SENT

/** The route's steps: one that reached the platform re-reads every screen showing work (a queued one waits for its send). */
class SignallingRouteRepository(
    private val inner: RouteRepository,
    private val work: WorkChanges,
) : RouteRepository by inner {
    override suspend fun arrive(stopId: String, changeId: String): WriteOutcome =
        inner.arrive(stopId, changeId).also { if (it.reached()) work.changed() }

    override suspend fun pickup(stopId: String, changeId: String, missing: List<MissingPickup>): WriteOutcome =
        inner.pickup(stopId, changeId, missing).also { if (it.reached()) work.changed() }

    override suspend fun deliver(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>): WriteOutcome =
        inner.deliver(stopId, changeId, method, bytes, note, handed).also { if (it.reached()) work.changed() }

    override suspend fun fail(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?): WriteOutcome =
        inner.fail(stopId, changeId, reason, note, photo).also { if (it.reached()) work.changed() }
}

class SignallingDriverRepository(
    private val inner: DriverRepository,
    private val work: WorkChanges,
) : DriverRepository by inner {
    override suspend fun startShift(changeId: String): Driver = inner.startShift(changeId).also { work.changed() }

    override suspend fun endShift(changeId: String) = inner.endShift(changeId).also { work.changed() }

    // A check answered changes whether work can come.
    override suspend fun submitVehicleCheck(
        changeId: String, answers: List<com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckAnswer>,
    ): com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus =
        inner.submitVehicleCheck(changeId, answers).also { work.changed() }
}
