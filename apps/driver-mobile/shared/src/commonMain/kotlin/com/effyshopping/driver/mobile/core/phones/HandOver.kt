package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.offline.PendingAction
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
}

/**
 * The only way a driver leaves an Effy phone (124, research R8): their work is sent first and credited to them, then the
 * phone stops hearing for them, then the sign-in ends, then nothing of theirs is left. Never called on a personal phone.
 */
class HandOver(
    private val flush: suspend () -> Unit,
    private val waiting: () -> List<String>,
    private val refused: () -> List<PendingAction>,
    private val clearRefused: () -> Unit,
    private val goOffDuty: suspend () -> Unit,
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

    /** [seenRefused]: the driver has been shown what was refused and goes on. */
    suspend fun run(reason: HandOverReason, offDuty: Boolean = false, seenRefused: Boolean = false): HandOverResult = lock.withLock {
        runCatching { flush() }
        val left = waiting()
        if (left.isNotEmpty() && !isRemoved()) {
            capture(AnalyticsEvent.PhoneHandoverBlocked(left.size))
            return HandOverResult.Waiting(left.size, left)
        }
        val no = refused()
        if (no.isNotEmpty() && !seenRefused) return HandOverResult.Refused(no)

        if (offDuty) runCatching { goOffDuty() }
        val token = runCatching { pushToken() }.getOrNull()
        val ended = endSession(reason.wire, token)
        // Ending it is how the platform knows; without a connection the driver stays, as with unsent work.
        if (ended is PhoneAnswer.Offline) return HandOverResult.Waiting(0, emptyList())
        token?.let { runCatching { unregisterPush(it) } }
        clearRefused()
        val dropped = if (isRemoved()) dropWork() else 0
        signOut()
        capture(AnalyticsEvent.PhoneHandedOver(if (isRemoved()) "phone_removed" else reason.wire, dropped))
        HandOverResult.Done
    }
}
