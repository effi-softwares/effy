package com.effyshopping.driver.mobile.features.route

import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.features.route.domain.ArriveAtStop
import com.effyshopping.driver.mobile.features.route.domain.DeliverDrop
import com.effyshopping.driver.mobile.features.route.domain.FailDrop
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.GetRouteToday
import com.effyshopping.driver.mobile.features.route.domain.HistoryPage
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.MissingReason
import com.effyshopping.driver.mobile.features.route.domain.PickUpAtStop
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.RouteHistory
import com.effyshopping.driver.mobile.features.route.domain.RouteRepository
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.presentation.RouteViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The route's steps (135): one changeId per action, done shown, saved with no signal, refusals in words. */
class RouteViewModelTest {
    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private class Repo : RouteRepository {
        var outcome = WriteOutcome.SENT
        var refuse: AppError? = null
        val ids = mutableListOf<String>()
        var missing: List<MissingPickup> = emptyList()
        var reads = 0
        private fun step(id: String): WriteOutcome {
            ids += id
            refuse?.let { throw AppException(it) }
            return outcome
        }
        override suspend fun today(): RouteToday { reads++; return RouteToday("2026-12-19", true, null, null, emptyList(), true) }
        override suspend fun arrive(stopId: String, changeId: String) = step(changeId)
        override suspend fun pickup(stopId: String, changeId: String, missing: List<MissingPickup>): WriteOutcome { this.missing = missing; return step(changeId) }
        override suspend fun deliver(stopId: String, changeId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>) = step(changeId)
        override suspend fun fail(stopId: String, changeId: String, reason: FailureReason, note: String?, photo: ByteArray?) = step(changeId)
        override suspend fun history(before: String?): HistoryPage = error("not read")
        override suspend fun historyRoute(routeId: String): RouteHistory = error("not read")
    }

    private var n = 0
    private fun vm(repo: Repo) = RouteViewModel(
        GetRouteToday(repo), ArriveAtStop(repo), PickUpAtStop(repo), DeliverDrop(repo), FailDrop(repo),
        newChangeId = { "id${++n}" }, now = { 1_000L },
    )

    @Test fun a_delivery_shows_delivered_and_reads_the_route_again() {
        val repo = Repo()
        val vm = vm(repo)
        vm.deliver("s1", ProofMethod.PHOTO, ByteArray(1), null, emptyList())
        val done = assertNotNull(vm.state.value.done)
        assertEquals(StopKind.DROP, done.kind)
        assertEquals(ProofMethod.PHOTO, done.method)
        assertFalse(done.queued)
        assertEquals(1, repo.reads)
    }

    @Test fun with_no_signal_it_is_saved_and_said_so() {
        val repo = Repo().apply { outcome = WriteOutcome.QUEUED }
        val vm = vm(repo)
        vm.fail("s1", FailureReason.NOBODY_HOME, null, ByteArray(1))
        assertTrue(vm.state.value.done!!.queued)
        assertEquals(FailureReason.NOBODY_HOME, vm.state.value.done!!.reason)
    }

    @Test fun a_pickup_sends_the_bags_not_there() {
        val repo = Repo()
        val vm = vm(repo)
        vm.pickup("s1", listOf(MissingPickup("p2", MissingReason.DAMAGED)))
        assertEquals(listOf(MissingPickup("p2", MissingReason.DAMAGED)), repo.missing)
        assertEquals(StopKind.PICKUP, vm.state.value.done!!.kind)
    }

    @Test fun arriving_shows_no_done_view() {
        val vm = vm(Repo())
        vm.arrive("s1")
        assertNull(vm.state.value.done)
    }

    @Test fun a_refusal_is_said_in_words_and_a_retry_after_a_blip_keeps_its_change_id() {
        val repo = Repo().apply { refuse = AppError.Unavailable }
        val vm = vm(repo)
        vm.deliver("s1", ProofMethod.SIGNATURE, ByteArray(1), null, emptyList())
        assertNotNull(vm.state.value.message)
        repo.refuse = null
        vm.deliver("s1", ProofMethod.SIGNATURE, ByteArray(1), null, emptyList())
        assertEquals(listOf("id1", "id1"), repo.ids)
    }

    @Test fun a_final_refusal_lets_a_new_attempt_be_a_new_write() {
        val repo = Repo().apply { refuse = AppError.OutOfTurn("Finish your pickups first") }
        val vm = vm(repo)
        vm.deliver("s2", ProofMethod.PHOTO, ByteArray(1), null, emptyList())
        assertEquals("Finish your pickups first", vm.state.value.message)
        repo.refuse = null
        vm.deliver("s2", ProofMethod.PHOTO, ByteArray(1), null, emptyList())
        assertEquals(listOf("id1", "id2"), repo.ids)
    }
}
