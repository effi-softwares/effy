package com.effyshopping.driver.mobile.features.today

import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.route.domain.DropAddress
import com.effyshopping.driver.mobile.features.route.domain.DropBag
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.RouteSummary
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import com.effyshopping.driver.mobile.features.today.presentation.HomeAction
import com.effyshopping.driver.mobile.features.today.presentation.HomeTone
import com.effyshopping.driver.mobile.features.today.presentation.TodayUiState
import com.effyshopping.driver.mobile.features.today.presentation.homeBlock
import kotlin.test.Test
import kotlin.test.assertEquals

/** Today's block (135): off shift, the vehicle check, the next stop, the next run, done for the day. */
class HomeBlockTest {
    private fun on(today: RouteToday?) = TodayUiState(dutyStatus = DutyStatus.ON_DUTY, today = today)
    private fun day(current: Route? = null, next: String? = null, finished: List<RouteSummary> = emptyList()) =
        RouteToday("2026-12-19", true, next, current, finished, true)
    private val summary = RouteSummary("r0", "2026-12-19", "11:30", "finished", 8, 1, 0, 30.0, 120)
    private val pickup = Stop("s1", 1, StopKind.PICKUP, StopState.DONE, warehouseName = "Effy Warehouse North")
    private val drop = Stop(
        "s2", 2, StopKind.DROP, StopState.PENDING, address = DropAddress("Mia", "12 High St, Carlton VIC 3053", "Carlton", "3053", null),
        dropBags = listOf(DropBag("p1", "AAAAAA", Storage.FROZEN)),
    )
    private val route = Route("r1", 2, "13:00", RouteStatus.STARTED, "ABC123", false, true, 18.0, 90, 1, listOf(pickup, drop))

    @Test fun off_shift_asks_to_start_it() {
        val b = homeBlock(TodayUiState(), "Sat 19 Dec")
        assertEquals(HomeTone.Off, b.tone)
        assertEquals(HomeAction.StartShift, b.action)
    }

    @Test fun the_vehicle_check_comes_before_any_route() {
        assertEquals("check", homeBlock(on(day(route)).copy(vehicleCheck = VehicleCheckStatus.DUE), "").key)
    }

    @Test fun on_a_route_the_block_is_the_next_stop() {
        val b = homeBlock(on(day(route, next = "15:00")), "")
        assertEquals(HomeTone.Run, b.tone)
        assertEquals("12 High St", b.big)
        assertEquals("Route 2 · drop 1 of 1", b.kicker)
        assertEquals(HomeAction.OpenStop("s2", StopKind.DROP), b.action)
        assertEquals("12 High St, Carlton VIC 3053", b.navigateTo)
    }

    @Test fun waiting_for_a_run_says_when_it_is() {
        val b = homeBlock(on(day(next = "15:00")), "")
        assertEquals("Next run 15:00", b.big)
        assertEquals("No route yet", b.kicker)
    }

    @Test fun no_more_runs_with_work_done_offers_to_end_the_shift() {
        val b = homeBlock(on(day(finished = listOf(summary))), "")
        assertEquals("Done for today", b.big)
        assertEquals(HomeAction.EndShift, b.action)
        assertEquals(listOf("1 route done · 8 delivered · 1 not delivered"), b.lines)
    }

    @Test fun no_runs_and_nothing_done_is_no_route_yet() {
        assertEquals("No route yet", homeBlock(on(day()), "").big)
    }
}
