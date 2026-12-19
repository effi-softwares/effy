package com.effyshopping.driver.mobile.core.location

import com.effyshopping.driver.mobile.features.route.domain.LocationFix
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Where the phone is (135, research R6). Asked only while the driver is on duty: a later route starts from where they are
 * rather than their last stop, and each step records where it was taken. Null when there is no permission or no fix -
 * nothing waits on it. Android reads the location manager; iOS asks Core Location for "while using the app" only.
 */
interface LocationProvider {
    /** True once the driver has allowed location. */
    fun allowed(): Boolean

    /** The freshest fix the phone has, or null. Never throws. */
    suspend fun current(): LocationFix?
}

object NoLocation : LocationProvider {
    override fun allowed(): Boolean = false
    override suspend fun current(): LocationFix? = null
}

/**
 * Sends where the driver is, at most every [everyMillis] (2 minutes), and only while [LocationReporter.report] is told
 * it is wanted (on duty). A send that fails is forgotten: the next one replaces it.
 */
class LocationReporter(
    private val provider: LocationProvider,
    private val send: suspend (LocationFix) -> Unit,
    private val now: () -> Long,
    private val everyMillis: Long = 120_000,
) {
    private val lock = Mutex()
    private var lastSentAt: Long? = null

    /** A fix for a step's record (no rate limit: it rides the step). */
    suspend fun fix(): LocationFix? = safely { provider.current() }

    /** Report now if wanted and the last report is old enough. */
    suspend fun report(wanted: Boolean) {
        if (!wanted || !provider.allowed()) return
        lock.withLock {
            val t = now()
            val last = lastSentAt
            if (last != null && t - last < everyMillis) return
            val fix = safely { provider.current() } ?: return
            safely { send(fix) }
            lastSentAt = t
        }
    }

    /** Signed out or off duty: the next report goes at once. */
    fun reset() {
        lastSentAt = null
    }

    private suspend fun <T> safely(block: suspend () -> T): T? =
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            null
        }
}
