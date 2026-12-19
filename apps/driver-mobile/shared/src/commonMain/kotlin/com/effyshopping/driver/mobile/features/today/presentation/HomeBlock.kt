package com.effyshopping.driver.mobile.features.today.presentation

import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.presentation.bagsWord

/** What the block's colour says before a word is read. */
enum class HomeTone {
    /** No shift, or nothing to say yet. */
    Off,
    /** On a shift and waiting for a route, or finished. */
    Ready,
    /** A route to drive now. */
    Run,
}

/** The one thing to do now. Each is one button; there is never a second as big. */
sealed interface HomeAction {
    data object StartShift : HomeAction
    data object EndShift : HomeAction
    data object Retry : HomeAction
    /** Open the stop: a pickup or a drop scans its bags; a return shows what to hand back. */
    data class OpenStop(val stopId: String, val kind: StopKind) : HomeAction
}

/**
 * Today's block (the canvas's "Home B"): a colour, a few words big enough to read from the driver's seat, and one button.
 * Worked out here, with no drawing in it. [key] says when it is a different thing, and not the same one re-worded.
 */
data class HomeBlock(
    val key: String,
    val tone: HomeTone,
    val big: String,
    val kicker: String? = null,
    val lines: List<String> = emptyList(),
    val action: HomeAction? = null,
    /** Where Navigate goes; null for no Navigate. */
    val navigateTo: String? = null,
    /** A tap on [kicker] opens the whole route. */
    val opensRoute: Boolean = false,
)

private fun count(n: Int, one: String, many: String = "${one}s") = if (n == 1) "1 $one" else "$n $many"

/**
 * The block for where the driver stands (135): off shift, the vehicle check, the next stop of their route, waiting for the
 * next run ("Next run 15:00"), or done for the day.
 */
fun homeBlock(state: TodayUiState, date: String): HomeBlock {
    val today = state.today
    return when {
        state.dutyStatus != DutyStatus.ON_DUTY ->
            HomeBlock("off", HomeTone.Off, "Start your shift", date, listOf("Your routes show here once you start."), HomeAction.StartShift)

        state.vehicleCheck == VehicleCheckStatus.DUE ->
            HomeBlock("check", HomeTone.Run, "Check your vehicle", null, listOfNotNull(state.vehicleLabel, "Once a day, before you take a route."))

        today == null && state.loadFailed ->
            HomeBlock("failed", HomeTone.Off, "We couldn't load your route", null, listOf("This is on us, not you. Try again, or call dispatch if it keeps happening."), HomeAction.Retry)

        today == null -> HomeBlock("loading", HomeTone.Off, "")

        else -> {
            val route = today.current
            val next = route?.next
            when {
                route != null && next != null -> nextStop(route, next)
                today.nextRunTime != null -> HomeBlock(
                    "next-${today.nextRunTime}", HomeTone.Ready, "Next run ${today.nextRunTime}", if (today.finished.isEmpty()) "No route yet" else finishedWords(today),
                    listOf("Routes are planned at ${today.nextRunTime}. Yours shows here, and you'll get a notification."),
                )
                today.finished.isNotEmpty() -> HomeBlock(
                    "done-${today.dateIso}", HomeTone.Ready, "Done for today", "No more runs today",
                    listOf(finishedWords(today)), HomeAction.EndShift,
                )
                else -> HomeBlock(
                    "none", HomeTone.Ready, "No route yet", date, listOf("No more runs today. When a route is planned for you, it appears here by itself."),
                )
            }
        }
    }
}

private fun nextStop(route: Route, stop: Stop): HomeBlock {
    val (position, of) = route.positionOf(stop)
    val kicker = "Route ${route.number} · " + when (stop.kind) {
        StopKind.PICKUP -> "pickup $position of $of"
        StopKind.DROP -> "drop $position of $of"
        StopKind.RETURN -> "last step"
    }
    return when (stop.kind) {
        StopKind.PICKUP -> HomeBlock(
            "stop-${stop.stopId}", HomeTone.Run, stop.warehouseName ?: "Warehouse", kicker,
            listOfNotNull(stop.warehouseAddress, listOfNotNull(bagsWord(stop.bagCount), stop.coldBags.takeIf { it > 0 }?.let { "$it cold" }).joinToString(" · ")),
            HomeAction.OpenStop(stop.stopId, stop.kind), stop.destination, opensRoute = true,
        )
        StopKind.DROP -> HomeBlock(
            "stop-${stop.stopId}", HomeTone.Run, stop.address?.street ?: "Next drop", kicker,
            listOfNotNull(
                stop.address?.let { "${it.suburb} ${it.postcode}" },
                listOfNotNull(stop.handover?.driverSentence, bagsWord(stop.dropBags.size), "cold".takeIf { stop.coldBags > 0 }).joinToString(" · "),
            ),
            HomeAction.OpenStop(stop.stopId, stop.kind), stop.destination, opensRoute = true,
        )
        StopKind.RETURN -> HomeBlock(
            "stop-${stop.stopId}", HomeTone.Run, "Return to ${stop.warehouseName ?: "the warehouse"}", kicker,
            listOf("${count(stop.bagsExpected - stop.bagsIn, "bag")} to hand back. The warehouse scans them in and the route is done."),
            HomeAction.OpenStop(stop.stopId, stop.kind), stop.destination, opensRoute = true,
        )
    }
}

/** "2 routes done · 17 delivered · 1 not delivered". */
internal fun finishedWords(today: RouteToday): String {
    val delivered = today.finished.sumOf { it.delivered }
    val failed = today.finished.sumOf { it.failed }
    return listOfNotNull(
        count(today.finished.size, "route") + " done",
        "$delivered delivered".takeIf { delivered > 0 },
        "$failed not delivered".takeIf { failed > 0 },
    ).joinToString(" · ")
}

/** The drawing that goes with it. */
internal val HomeBlock.art: HomeArt?
    get() = when {
        key == "loading" || key == "failed" -> null
        key == "off" -> HomeArt.Power
        key == "check" -> HomeArt.Wrench
        key.startsWith("next-") -> HomeArt.Clock
        key.startsWith("done-") -> HomeArt.Tick
        key == "none" -> HomeArt.Truck
        (action as? HomeAction.OpenStop)?.kind == StopKind.DROP -> HomeArt.Way
        action is HomeAction.OpenStop -> HomeArt.Warehouse
        else -> HomeArt.Way
    }
