package com.effyshopping.driver.mobile.core.live

import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.HistoryPage
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.RouteHistory
import com.effyshopping.driver.mobile.features.route.domain.RouteRepository
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DriverRepository
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * Rev 2 - the reported defect: a driver finished stop one, came back, and Today still said
 * "Next · stop 1 of 2". The server never announces a driver's own change back to them, so the app says
 * it to itself - once the platform has the change, never for a write saved with no signal.
 */
class WorkChangesTest {
    private class Steps(var outcome: WriteOutcome = WriteOutcome.SENT, var fail: Boolean = false) : RouteRepository {
        private fun answer(): WriteOutcome = if (fail) throw AppException(AppError.Unexpected) else outcome
        override suspend fun today(): RouteToday = error("not read")
        override suspend fun arrive(stopId: String, changeId: String) = answer()
        override suspend fun pickup(stopId: String, changeId: String, missing: List<MissingPickup>) = answer()
        override suspend fun deliver(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>) = answer()
        override suspend fun fail(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?) = answer()
        override suspend fun history(before: String?): HistoryPage = error("not read")
        override suspend fun historyRoute(routeId: String): RouteHistory = error("not read")
    }

    private class Drivers : DriverRepository {
        override suspend fun me() = Driver("d1", "Ada", "ada@effyshopping.com", Vehicle(null, null), DutyStatus.ON_DUTY)
        override suspend fun startShift(changeId: String) = me()
    }

    @Test fun a_pickup_that_lands_tells_every_screen() = runTest(UnconfinedTestDispatcher()) {
        val work = WorkChanges(emptyFlow())
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        SignallingRouteRepository(Steps(), work).pickup("s1", "c1", emptyList())
        assertEquals(1, heard)
        job.cancel()
    }

    @Test fun a_step_saved_with_no_signal_says_nothing_yet() = runTest(UnconfinedTestDispatcher()) {
        val work = WorkChanges(emptyFlow())
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        SignallingRouteRepository(Steps(outcome = WriteOutcome.QUEUED), work).deliver("s1", "c1", ProofMethod.PHOTO, ByteArray(1), null, emptyList())
        // Re-reading now would fetch the copy without it; the sync coordinator speaks once it is sent.
        assertEquals(0, heard)
        job.cancel()
    }

    @Test fun a_refused_write_says_nothing() = runTest(UnconfinedTestDispatcher()) {
        val work = WorkChanges(emptyFlow())
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        assertFailsWith<AppException> { SignallingRouteRepository(Steps(fail = true), work).fail("s1", "c1", FailureReason.NOBODY_HOME, null, null) }
        assertEquals(0, heard)
        job.cancel()
    }

    @Test fun arriving_speaks_only_when_the_platform_answered() = runTest(UnconfinedTestDispatcher()) {
        val work = WorkChanges(emptyFlow())
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        val repo = Steps()
        SignallingRouteRepository(repo, work).arrive("s1", "c1")
        repo.outcome = WriteOutcome.QUEUED
        SignallingRouteRepository(repo, work).arrive("s2", "c2")
        assertEquals(1, heard)
        job.cancel()
    }

    @Test fun going_on_duty_speaks() = runTest(UnconfinedTestDispatcher()) {
        val work = WorkChanges(emptyFlow())
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        SignallingDriverRepository(Drivers(), work).startShift("c1")
        assertEquals(1, heard)
        job.cancel()
    }

    @Test fun the_live_channel_still_speaks_through_it() = runTest(UnconfinedTestDispatcher()) {
        val server = MutableSharedFlow<Unit>()
        val work = WorkChanges(server)
        var heard = 0
        val job = launch { work.changes.collect { heard++ } }
        server.emit(Unit)
        assertEquals(1, heard)
        job.cancel()
    }
}
