package com.effyshopping.driver.mobile.features.today

import com.effyshopping.driver.mobile.core.opening.Opening
import com.effyshopping.driver.mobile.features.delivery.domain.Handover
import com.effyshopping.driver.mobile.features.delivery.domain.WindowState
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.history.domain.HistoryDay
import com.effyshopping.driver.mobile.features.history.domain.HistoryDropRow
import com.effyshopping.driver.mobile.features.history.domain.HistoryRunRow
import com.effyshopping.driver.mobile.features.today.domain.LoadStep
import com.effyshopping.driver.mobile.features.today.domain.Phase
import com.effyshopping.driver.mobile.features.today.domain.Today
import com.effyshopping.driver.mobile.features.today.domain.TodayItem
import com.effyshopping.driver.mobile.features.today.domain.TodayProgress
import com.effyshopping.driver.mobile.features.today.domain.UpcomingRound
import com.effyshopping.driver.mobile.features.today.presentation.HomeAction
import com.effyshopping.driver.mobile.features.today.presentation.HomeBlock
import com.effyshopping.driver.mobile.features.today.presentation.HomeTone
import com.effyshopping.driver.mobile.features.today.presentation.mark
import com.effyshopping.driver.mobile.core.presentation.DriverTabMark
import com.effyshopping.driver.mobile.features.today.presentation.TodayUiState
import com.effyshopping.driver.mobile.features.today.presentation.HomeRun
import com.effyshopping.driver.mobile.features.today.presentation.homeBlock
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Every state Today's block can say: its colour, its words and its one button. */
class HomeBlockTest {
    private val driver = Driver("d1", "Ada", "ada@effyshopping.com", null, "Carlton hub", Vehicle(null, null), DutyStatus.ON_DUTY)
    private val drop = TodayItem(
        TodayItem.Kind.DELIVERY_DROP, "d4", "r", "Carlton", null, "out", street = "12 Lygon St", place = "Carlton VIC 3053", packageCount = 3, coldCount = 1, handover = Handover.LeaveAtDoor,
    )
    private val delivery = Today(Phase.DELIVERY, "r", drop, emptyList(), 4, dueLabel = "6 pm", progress = TodayProgress(3, 7, 3))
    private val idle = Today(Phase.IDLE, null, null, emptyList(), 0)

    private fun block(
        today: Today?, duty: DutyStatus = DutyStatus.ON_DUTY, open: Boolean = true, minutes: Int? = null, window: WindowState? = null,
        edit: TodayUiState.() -> TodayUiState = { this },
    ): HomeBlock = homeBlock(driver, TodayUiState(dutyStatus = duty, today = today).edit(), "Mon 30 Nov", open, minutes, window, "1,2")

    @Test fun no_shift_is_black_and_offers_one_even_over_a_run() {
        val b = block(delivery, DutyStatus.OFF_DUTY)
        assertEquals(HomeTone.Off, b.tone)
        assertEquals(HomeAction.StartShift, b.action)
        assertNull(b.navigateTo)
    }

    @Test fun the_tab_bar_calls_a_driver_back_only_for_a_drop_that_is_due_or_late() {
        assertEquals(listOf(HomeTone.Due to DriverTabMark.Due, HomeTone.Late to DriverTabMark.Late), HomeTone.entries.mapNotNull { t -> t.mark()?.let { t to it } })
    }

    @Test fun a_drop_is_blue_before_its_window_orange_in_it_and_rose_after() {
        assertEquals(HomeTone.Run, block(delivery, window = WindowState.Upcoming).tone)
        assertEquals("Drop 4 of 7", block(delivery, window = WindowState.Upcoming).kicker)
        // The way to the whole run, its deadline and its map.
        assertEquals(HomeRun(delivery.activeRunId!!, Phase.DELIVERY), block(delivery, window = WindowState.Upcoming).run)
        assertEquals(HomeTone.Due, block(delivery, window = WindowState.Due).tone)
        assertEquals("Drop 4 of 7 · due now", block(delivery, window = WindowState.Due).kicker)
        val late = block(delivery, window = WindowState.Late)
        assertEquals(HomeTone.Late, late.tone)
        assertEquals("12 Lygon St", late.big)
        assertEquals(listOf("Carlton VIC 3053", "Leave at the door · 3 packages · cold"), late.lines)
        assertEquals(HomeAction.Scan(drop), late.action)
        assertEquals("12 Lygon St, Carlton VIC 3053", late.navigateTo)
    }

    /** The colour changing with the clock is the same drop, not a new one sliding in. */
    @Test fun the_window_opening_keeps_the_key() = assertEquals(block(delivery, window = WindowState.Upcoming).key, block(delivery, window = WindowState.Due).key)

    @Test fun a_run_that_has_not_opened_is_green_and_offers_no_work() {
        val b = block(delivery.copy(opening = Opening(1, "3:15 pm")), open = false, minutes = 28)
        assertEquals(HomeTone.Ready, b.tone)
        assertEquals("Opens 3:15 pm", b.big)
        assertEquals(listOf("In 28 minutes · finish by 6 pm"), b.lines)
        assertEquals(HomeAction.LookThrough("r", Phase.DELIVERY), b.action)
        assertNull(b.navigateTo)
    }

    @Test fun the_van_is_loaded_before_any_drop() {
        val t = delivery.copy(active = null, loadStep = LoadStep("r", 12, 7))
        assertEquals(HomeAction.Load("r"), block(t).action)
        assertEquals(HomeAction.LookThrough("r", Phase.DELIVERY), block(t.copy(opening = Opening(1, "3 pm")), open = false, minutes = 5).action)
    }

    @Test fun the_hub_ends_a_collection_run() {
        val hub = TodayItem(TodayItem.Kind.HUB_CHECKIN, "h", "r", "Hub check-in", null, "pending")
        val b = block(Today(Phase.COLLECTION, "r", hub, emptyList(), 1, progress = TodayProgress(5, 5)))
        assertEquals("Carlton hub", b.big)
        assertEquals(HomeAction.CheckIn(hub), b.action)
        assertEquals("1,2", b.navigateTo)
    }

    @Test fun nothing_in_hand_waits_for_the_next_round_or_says_there_is_none() {
        val next = UpcomingRound("n", Phase.COLLECTION, Opening(1, "tomorrow 8 am"), "10 am", 4, 9)
        assertEquals("Opens tomorrow 8 am", block(idle.copy(upcoming = listOf(next)), minutes = 700).big)
        assertEquals("Collection run", block(idle.copy(upcoming = listOf(next.copy(opening = null)))).big)
        val none = block(idle)
        assertEquals("No work yet", none.big)
        assertNull(none.action)
    }

    @Test fun a_finished_day_is_said_from_the_record() {
        val day = HistoryDay(
            "2026-11-30", listOf(HistoryRunRow("a", "collection", "2026-11-30T00:48:00Z", 5, 17), HistoryRunRow("b", "delivery", "2026-11-30T06:52:00Z", 7, 12)),
            (1..7).map { HistoryDropRow("d$it", "EF", "Carlton", "", true, failureReason = if (it == 3) "nobody_home" else null) },
        )
        val b = block(idle) { copy(doneToday = day) }
        assertEquals("Delivery run done", b.big)
        assertEquals(listOf("6 delivered · 1 returned to the hub"), b.lines)
        assertEquals(HomeAction.EndShift, b.action)
        // Work that comes after is said instead.
        assertEquals("12 Lygon St", block(delivery) { copy(doneToday = day) }.big)
    }

    @Test fun the_vehicle_check_and_a_failed_read_come_before_work() {
        assertEquals("check", block(null) { copy(vehicleCheck = VehicleCheckStatus.DUE) }.key)
        assertEquals(HomeAction.Retry, block(null) { copy(loadFailed = true) }.action)
        assertEquals("loading", block(null).key)
    }
}
