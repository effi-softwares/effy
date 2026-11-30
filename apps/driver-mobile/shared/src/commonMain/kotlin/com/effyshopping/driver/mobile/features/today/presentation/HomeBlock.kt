package com.effyshopping.driver.mobile.features.today.presentation

import com.effyshopping.driver.mobile.features.delivery.domain.Handover
import com.effyshopping.driver.mobile.features.delivery.domain.WindowState
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.history.domain.HistoryDay
import com.effyshopping.driver.mobile.features.today.domain.Phase
import com.effyshopping.driver.mobile.features.today.domain.Today
import com.effyshopping.driver.mobile.features.today.domain.TodayItem
import com.effyshopping.driver.mobile.features.today.domain.UpcomingRound

/** What the block's colour says before a word is read. */
enum class HomeTone {
    /** No shift, or nothing to say yet. */
    Off,
    /** On a shift and waiting, or finished. */
    Ready,
    /** Work to do now. */
    Run,
    /** The drop's window is open. */
    Due,
    /** The drop's window has closed. */
    Late,
}

/** The one thing to do now. Each is one button; there is never a second as big. */
sealed interface HomeAction {
    data object StartShift : HomeAction
    data object EndShift : HomeAction
    data object Retry : HomeAction
    data class LookThrough(val runId: String, val phase: Phase) : HomeAction
    data class Load(val runId: String) : HomeAction
    data class Scan(val item: TodayItem) : HomeAction
    data class CheckIn(val item: TodayItem) : HomeAction
    data class Return(val runId: String, val scan: Boolean) : HomeAction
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
    /** What a tap on the words opens. */
    val opens: TodayItem? = null,
)

private fun count(n: Int, one: String, many: String = "${one}s") = if (n == 1) "1 $one" else "$n $many"

private fun runName(phase: Phase) = if (phase == Phase.COLLECTION) "Collection run" else "Delivery run"

/**
 * @param open the current round is open now (the clock's word, see `rememberIsOpen`)
 * @param minutes until the round that is waited for opens
 * @param window where the next drop's window stands now
 * @param hubTo where Navigate goes for the hub
 */
fun homeBlock(
    driver: Driver, state: TodayUiState, date: String, open: Boolean, minutes: Int?, window: WindowState?, hubTo: String?,
): HomeBlock {
    val today = state.today
    return when {
        state.dutyStatus != DutyStatus.ON_DUTY ->
            HomeBlock("off", HomeTone.Off, "Start your shift", date, listOf("Your runs show here once you start."), HomeAction.StartShift)

        state.vehicleCheck == VehicleCheckStatus.DUE ->
            HomeBlock("check", HomeTone.Run, "Check your vehicle", null, listOfNotNull(state.vehicleLabel, "Once a day, before you take work."))

        today == null && state.loadFailed ->
            HomeBlock("failed", HomeTone.Off, "We couldn't load your run", null, listOf("This is on us, not you. Try again, or call dispatch if it keeps happening."), HomeAction.Retry)

        today == null -> HomeBlock("loading", HomeTone.Off, "")

        else -> {
            val runId = today.activeRunId
            val active = today.active
            val load = today.loadStep
            val back = today.toReturn
            when {
                runId != null && active != null && !open -> opens(runName(today.phase), runId, today.phase, today.opening?.label, minutes, today.dueLabel)
                runId != null && active != null -> working(today, active, driver, window, hubTo)
                load != null && !open -> opens("Delivery run", load.runId, Phase.DELIVERY, today.opening?.label, minutes, today.dueLabel)
                load != null -> HomeBlock(
                    "load-${load.runId}", HomeTone.Run, "Load the van", "Delivery run · first step",
                    listOf("${count(load.packageCount, "package")} for ${count(load.dropCount, "drop")}.", "Load the last drops first, so drop 1 ends up nearest the door."),
                    HomeAction.Load(load.runId),
                )
                back != null -> {
                    val first = back.parcels.firstOrNull()
                    HomeBlock(
                        "return-${back.runId}", HomeTone.Run, "Return ${count(back.count, "parcel")} to the hub", "Last step",
                        listOfNotNull(
                            first?.place?.let { "Not delivered at $it" + (first.reason?.let { r -> " - ${reasonWords(r)}" } ?: "") + "." },
                            "Check ${if (back.count == 1) "it" else "them"} back in and the run is done.",
                            driver.hubAddress?.let { "The hub is at $it." },
                        ),
                        HomeAction.Return(back.runId, back.bagCodes.isNotEmpty()), navigateTo = hubTo,
                    )
                }
                today.upcoming.isNotEmpty() -> {
                    val next = today.upcoming.first()
                    opens(runName(next.phase), next.runId, next.phase, next.opening?.label?.takeIf { minutes != null }, minutes, next.dueLabel)
                }
                else -> finished(state.doneToday) ?: HomeBlock(
                    "none", HomeTone.Ready, "No work yet", date, listOf("When a run is assigned you'll get a notification, and it appears here by itself."),
                )
            }
        }
    }
}

/** The drawing that goes with it. */
internal val HomeBlock.art: HomeArt?
    get() = when {
        key == "loading" || key == "failed" -> null
        key == "off" -> HomeArt.Power
        key == "check" -> HomeArt.Wrench
        tone == HomeTone.Due || tone == HomeTone.Late || key.startsWith("opens-") -> HomeArt.Clock
        key.startsWith("done-") -> HomeArt.Tick
        key == "none" -> HomeArt.Truck
        key.startsWith("load-") || key.startsWith("return-") -> HomeArt.Package
        action is HomeAction.CheckIn -> HomeArt.Hub
        key.startsWith("stop-") -> HomeArt.Shop
        else -> HomeArt.Way
    }

/** The round the countdown is for, when the block is waiting on one. */
fun waitedFor(today: Today?): com.effyshopping.driver.mobile.core.opening.Opening? = when {
    today == null -> null
    today.activeRunId != null || today.loadStep != null || today.toReturn != null -> today.opening
    else -> today.upcoming.firstOrNull()?.opening
}

private fun opens(name: String, runId: String, phase: Phase, label: String?, minutes: Int?, due: String?) = HomeBlock(
    "opens-$runId", HomeTone.Ready, if (label != null) "Opens $label" else name, name.takeIf { label != null },
    listOf(listOfNotNull(minutes?.let { inMinutes(it) }, due?.let { "finish by $it" }).joinToString(" · ").replaceFirstChar { it.uppercase() }).filter { it.isNotEmpty() },
    HomeAction.LookThrough(runId, phase),
)

private fun inMinutes(m: Int): String = when {
    m < 60 -> "in ${count(m, "minute")}"
    m % 60 == 0 -> "in ${count(m / 60, "hour")}"
    else -> "in ${m / 60} h ${m % 60} min"
}

private fun working(today: Today, active: TodayItem, driver: Driver, window: WindowState?, hubTo: String?): HomeBlock {
    val collection = today.phase == Phase.COLLECTION
    val total = today.progress?.total ?: 0
    val position = (today.progress?.done ?: 0) + 1
    val packages = active.packageCount.takeIf { it > 0 }?.let { count(it, "package") }
    if (active.kind == TodayItem.Kind.HUB_CHECKIN) {
        return HomeBlock(
            "stop-${active.id}", HomeTone.Run, driver.hub?.takeIf { it.isNotBlank() } ?: "Hub check-in", "Last stop",
            listOf("Hand over every package · ends the run"), HomeAction.CheckIn(active), hubTo, active,
        )
    }
    val place = if (total > 0) (if (collection) "Stop" else "Drop") + " $position of $total" else "Next"
    if (collection) {
        return HomeBlock(
            "stop-${active.id}", HomeTone.Run, active.title, place,
            listOfNotNull(active.place, listOfNotNull(packages, active.coldCount.takeIf { it > 0 }?.let { "$it cold" }).joinToString(" · ").ifEmpty { null }),
            HomeAction.Scan(active), active.place, active,
        )
    }
    return HomeBlock(
        "drop-${active.id}",
        when (window) {
            WindowState.Due -> HomeTone.Due
            WindowState.Late -> HomeTone.Late
            else -> HomeTone.Run
        },
        active.street ?: active.title,
        place + (window?.word?.takeIf { it.isNotEmpty() }?.let { " · ${it.lowercase()}" } ?: ""),
        listOfNotNull(
            listOfNotNull(active.place, active.window?.label).joinToString(" · ").ifEmpty { null },
            listOfNotNull(
                when (active.handover) {
                    Handover.LeaveAtDoor -> "Leave at the door"
                    Handover.MeetAtDoor -> "Hand it over"
                    null -> null
                },
                packages, "cold".takeIf { active.coldCount > 0 },
            ).joinToString(" · ").ifEmpty { null },
        ),
        HomeAction.Scan(active), listOfNotNull(active.street, active.place).joinToString(", ").ifBlank { null }, active,
    )
}

/** The day's finished work, from History - never guessed from work that has gone from the screen. */
private fun finished(day: HistoryDay?): HomeBlock? {
    val last = day?.runs?.maxByOrNull { it.completedAt ?: "" } ?: return null
    val collection = last.type == "collection"
    val words = if (collection) {
        listOfNotNull(count(last.stopCount, "shop"), last.packageCount.takeIf { it > 0 }?.let { count(it, "package") }).joinToString(" · ")
    } else {
        doneDrops(day)
    }
    return HomeBlock(
        "done-${last.runId}", HomeTone.Ready, (if (collection) "Collection run" else "Delivery run") + " done", "Nothing else for now",
        listOf(words).filter { it.isNotEmpty() }, HomeAction.EndShift,
    )
}

internal fun doneDrops(day: HistoryDay): String {
    val back = day.drops.count { it.failureReason != null }
    return listOfNotNull("${day.drops.size - back} delivered".takeIf { day.drops.size > back }, "$back returned to the hub".takeIf { back > 0 }).joinToString(" · ")
}

/** "3 of 7 delivered · 1 not delivered · finish by 6 pm". */
internal fun progressWords(today: Today): String? {
    val p = today.progress ?: return null
    if (p.total <= 0) return null
    return if (today.phase == Phase.COLLECTION) {
        listOfNotNull("${p.done} of ${p.total} shops collected", "${count(p.packagesInVan, "package")} in the van", today.dueLabel?.let { "finish by $it" })
    } else {
        listOfNotNull("${p.delivered} of ${p.total} delivered", p.notDelivered.takeIf { it > 0 }?.let { "$it not delivered" }, today.dueLabel?.let { "finish by $it" })
    }.joinToString(" · ")
}

internal fun laterWords(r: UpcomingRound): String {
    val collection = r.phase == Phase.COLLECTION
    return listOfNotNull(r.opening?.sentence, "finish by ${r.dueLabel}", count(r.stopCount, if (collection) "shop" else "drop")).joinToString(" · ").replaceFirstChar { it.uppercase() }
}
