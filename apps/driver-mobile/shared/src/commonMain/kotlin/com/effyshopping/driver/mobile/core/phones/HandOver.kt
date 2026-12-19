package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.offline.PendingAction
import com.effyshopping.driver.mobile.features.driver.domain.ShiftEnd
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

enum class HandOverReason(val wire: String) {
    END_SHIFT("end_shift"), SWITCH_DRIVER("switch_driver"), OVERNIGHT("overnight"), PIN_TRIES("pin_tries");

    /** Asked for by a driver, who may change their mind. Overnight and spent tries are not. */
    val canWait: Boolean get() = this == END_SHIFT || this == SWITCH_DRIVER
}

sealed interface HandOverResult {
    /** The phone is ready for the next driver. */
    data object Done : HandOverResult
    /** Work is still to be sent, so nobody else may sign in. 0: there is none, but Effy could not be reached. */
    data class Waiting(val count: Int, val labels: List<String>) : HandOverResult
    /** The platform refused something: the driver must see it before the phone is handed on. */
    data class Refused(val actions: List<PendingAction>) : HandOverResult
    /** Bags are still on board (135): the route is finished first. There is no "anyway". */
    data class RouteUnfinished(val message: String) : HandOverResult
    /** The shift could not be ended; the driver is still on it, and still signed in. */
    data object NotEnded : HandOverResult
}

/**
 * The only way a driver leaves an Effy phone (124, research R8): their work is sent first and credited to them, then their
 * shift is ended if they are ending it, then the phone stops hearing for them, then the sign-in ends, then nothing of theirs is left. On a personal phone only [endShiftHere].
 */
class HandOver(
    private val flush: suspend () -> Unit,
    private val waiting: () -> List<String>,
    private val refused: () -> List<PendingAction>,
    private val clearRefused: () -> Unit,
    private val endShift: suspend () -> ShiftEnd,
    private val pushToken: suspend () -> String?,
    private val unregisterPush: suspend (String) -> Unit,
    private val endSession: suspend (reason: String, fcmToken: String?) -> PhoneAnswer<Unit>,
    private val signOut: suspend () -> Unit,
    /** Work on a removed phone is refused by the platform, so it is not kept; how much there was. */
    private val dropWork: () -> Int,
    private val isRemoved: () -> Boolean,
    private val capture: (AnalyticsEvent) -> Unit = {},
) {
    private val lock = Mutex()

    /**
     * [endsShift]: the driver is on a shift and is ending it. It is ended BEFORE they are signed out, and if it cannot be they
     * stay: a shift nobody can see ending goes on being given work. [seenRefused]: they have been shown it.
     */
    suspend fun run(reason: HandOverReason, endsShift: Boolean = false, seenRefused: Boolean = false): HandOverResult = lock.withLock {
        settle(endsShift, seenRefused)?.let { return it }
        val token = runCatching { pushToken() }.getOrNull()
        val ended = endSession(reason.wire, token)
        // Ending it is how the platform knows; without a connection the driver stays, as with unsent work.
        if (ended is PhoneAnswer.Offline) return HandOverResult.Waiting(0, emptyList())
        // Bags on board: the phone is not handed on until the route is finished (135).
        if (ended is PhoneAnswer.RouteUnfinished) return HandOverResult.RouteUnfinished(ended.message)
        token?.let { runCatching { unregisterPush(it) } }
        clearRefused()
        val dropped = if (isRemoved()) dropWork() else 0
        signOut()
        capture(AnalyticsEvent.PhoneHandedOver(if (isRemoved()) "phone_removed" else reason.wire, dropped))
        HandOverResult.Done
    }

    /** A personal phone's end of shift: the same steps, and the driver stays signed in on it. */
    suspend fun endShiftHere(seenRefused: Boolean = false): HandOverResult = lock.withLock {
        settle(endsShift = true, seenRefused)?.let { return it }
        clearRefused()
        HandOverResult.Done
    }

    /** Everything the driver did is sent and answered, and their shift is ended if it is to be. Null: it is. */
    private suspend fun settle(endsShift: Boolean, seenRefused: Boolean): HandOverResult? {
        runCatching { flush() }
        val left = waiting()
        if (left.isNotEmpty() && !isRemoved()) {
            capture(AnalyticsEvent.PhoneHandoverBlocked(left.size))
            return HandOverResult.Waiting(left.size, left)
        }
        val no = refused()
        if (no.isNotEmpty() && !seenRefused) return HandOverResult.Refused(no)
        // A removed phone's driver is already signed out by the platform; nothing may hold it.
        if (!endsShift || isRemoved()) return null
        return when (val end = endShift()) {
            ShiftEnd.Ended -> null
            is ShiftEnd.RouteUnfinished -> HandOverResult.RouteUnfinished(end.message)
            ShiftEnd.Offline -> HandOverResult.Waiting(0, emptyList())
            ShiftEnd.Failed -> HandOverResult.NotEnded
        }
    }
}
