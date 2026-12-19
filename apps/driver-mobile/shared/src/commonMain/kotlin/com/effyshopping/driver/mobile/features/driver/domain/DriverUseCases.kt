package com.effyshopping.driver.mobile.features.driver.domain

import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.error.AppError
/**
 * Driver identity + duty use cases. Over the [DriverRepository] boundary - SessionManager and the
 * ViewModels depend on these, not the repository directly (Principle VI).
 */

/** Read the driver's platform record (identity + vehicle + duty). Throws on refusal. */
class GetDriverIdentity(private val repository: DriverRepository) {
    suspend operator fun invoke(): Driver = repository.me()

    /** The last record read, for opening the app with no signal (backlog C3). */
    fun lastKnown(): Driver? = repository.lastKnown()
}

/** The shift begins: work can come from now. It ends only by being ended ([EndShift]). */
class StartShift(private val repository: DriverRepository) {
    suspend operator fun invoke(changeId: String): Driver = repository.startShift(changeId)
}

/** The avatar the driver is shown as (125). */
class ChooseAvatar(private val repository: DriverRepository) {
    suspend operator fun invoke(avatar: String): Driver = repository.chooseAvatar(avatar)
}

/** How ending a shift was answered. */
sealed interface ShiftEnd {
    data object Ended : ShiftEnd
    /** Bags are still on board (135): the route is finished first. [message] says so. */
    data class RouteUnfinished(val message: String) : ShiftEnd
    data object Offline : ShiftEnd
    data object Failed : ShiftEnd
}

/** The shift ends - or does not, and says why. Never assumed: a shift left open keeps being given work. */
class EndShift(private val repository: DriverRepository) {
    suspend operator fun invoke(changeId: String): ShiftEnd = try {
        repository.endShift(changeId)
        ShiftEnd.Ended
    } catch (e: AppException) {
        when (val error = e.error) {
            is AppError.RouteUnfinished -> ShiftEnd.RouteUnfinished(error.message)
            AppError.Network -> ShiftEnd.Offline
            else -> ShiftEnd.Failed
        }
    }
}