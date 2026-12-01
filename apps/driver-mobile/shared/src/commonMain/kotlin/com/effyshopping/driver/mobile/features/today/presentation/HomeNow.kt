package com.effyshopping.driver.mobile.features.today.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.effyshopping.driver.mobile.core.platform.localDateIso
import com.effyshopping.driver.mobile.core.presentation.DriverTabMark
import com.effyshopping.driver.mobile.core.presentation.dayText
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.presentation.rememberIsOpen
import com.effyshopping.driver.mobile.core.presentation.rememberMinutesUntil
import com.effyshopping.driver.mobile.core.presentation.rememberWindowState
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.features.driver.domain.Driver

/** Where the driver stands now, by the clock: Today's block, and what Today needs beside it. */
data class HomeNow(val block: HomeBlock, val open: Boolean, val hubTo: String?)

/**
 * Worked out once, above the tabs: Today's block and the tab bar's mark read the same answer from the same clock, so one
 * never says late while the other does not.
 */
@Composable
fun rememberHomeNow(driver: Driver, state: TodayUiState): HomeNow {
    val today = state.today
    val open = rememberIsOpen(today?.opening)
    val hubTo = driver.hubDestination ?: today?.map?.hub?.let { "${it.lat},${it.lng}" }
    val block = homeBlock(
        driver, state, date = dayText(localDateIso(nowEpochMillis())), open = open, minutes = rememberMinutesUntil(waitedFor(today)),
        window = rememberWindowState(today?.active?.window), hubTo = hubTo,
    )
    return HomeNow(block, open, hubTo)
}

/** The block's ground, under white type. */
internal fun HomeTone.ground(): Color = when (this) {
    HomeTone.Off -> EffyRoles.blockOff
    HomeTone.Ready -> EffyRoles.blockReady
    HomeTone.Run -> EffyRoles.blockRun
    HomeTone.Due -> EffyRoles.blockDue
    HomeTone.Late -> EffyRoles.blockLate
}

/** What the tab bar's Today says while another tab is up: that a drop is due, or late. Nothing else is worth calling a driver back for. */
fun HomeTone.mark(): DriverTabMark? = when (this) {
    HomeTone.Due -> DriverTabMark.Due
    HomeTone.Late -> DriverTabMark.Late
    HomeTone.Off, HomeTone.Ready, HomeTone.Run -> null
}
