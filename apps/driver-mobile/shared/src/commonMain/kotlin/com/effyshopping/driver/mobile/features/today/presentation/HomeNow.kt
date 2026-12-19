package com.effyshopping.driver.mobile.features.today.presentation

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.effyshopping.driver.mobile.core.platform.localDateIso
import com.effyshopping.driver.mobile.core.presentation.dayText
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.theme.EffyRoles

/** Where the driver stands now: Today's block. */
data class HomeNow(val block: HomeBlock)

/** Worked out once, above the tabs, from the day's read. */
@Composable
fun rememberHomeNow(state: TodayUiState): HomeNow = HomeNow(homeBlock(state, date = dayText(localDateIso(nowEpochMillis()))))

/** The block's ground, under white type. */
internal fun HomeTone.ground(): Color = when (this) {
    HomeTone.Off -> EffyRoles.blockOff
    HomeTone.Ready -> EffyRoles.blockReady
    HomeTone.Run -> EffyRoles.blockRun
}
