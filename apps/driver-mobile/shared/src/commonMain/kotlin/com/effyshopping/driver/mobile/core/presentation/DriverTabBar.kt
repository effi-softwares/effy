package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_history
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_user_round
import com.effyshopping.mobile.kit.shell.FloatingTabBar
import com.effyshopping.mobile.kit.shell.FloatingTabBarSize
import com.effyshopping.mobile.kit.shell.floatingTabBarHeight

/** A drop that needs the driver back on Today. Read out, as well as coloured. */
enum class DriverTabMark(val words: String) { Due("a drop is due now"), Late("a drop is late") }

/**
 * The tab bar - mobile-kit's [FloatingTabBar], over the page and not beside it ([LocalBarRoom]), shown on tab roots only. The
 * capsule says where you are and nothing else; [today] is the one thing said here about the work, as a dot on Today's glyph
 * while another tab is up. A dot on this bar always means "go and look at Today".
 */
@Composable
fun DriverTabBar(selected: DriverTab, onSelect: (DriverTab) -> Unit, modifier: Modifier = Modifier, today: DriverTabMark? = null) {
    val tabs = DriverTab.entries
    fun markOf(tab: DriverTab, on: Boolean) = today.takeIf { tab == DriverTab.TODAY && !on }
    FloatingTabBar(
        count = tabs.size,
        selected = tabs.indexOf(selected),
        onSelect = { onSelect(tabs[it]) },
        label = { tabs[it].label },
        still = LocalReducedMotion.current,
        modifier = modifier,
        description = { i -> markOf(tabs[i], tabs[i] == selected)?.let { "${tabs[i].label}, ${it.words}" } ?: tabs[i].label },
        icon = { i, tint, iconModifier ->
            DriverIcon(
                when (tabs[i]) {
                    DriverTab.TODAY -> Res.drawable.lucide_truck
                    DriverTab.HISTORY -> Res.drawable.lucide_history
                    DriverTab.ACCOUNT -> Res.drawable.lucide_user_round
                },
                size = FloatingTabBarSize.icon, tint = tint, modifier = iconModifier,
            )
        },
        mark = { i, on -> MarkDot(markOf(tabs[i], on), Modifier.align(Alignment.TopEnd).offset(x = 6.dp, y = (-5).dp)) },
    )
}

/** The dot, cut out of the glyph by a ring of the bar's own ground. It grows in, and shrinks away with the colour it had. */
@Composable
private fun MarkDot(mark: DriverTabMark?, modifier: Modifier) {
    val still = LocalReducedMotion.current
    var last by remember { mutableStateOf(mark) }
    if (mark != null) last = mark
    val size by animateFloatAsState(if (mark != null) 1f else 0f, if (still) snap() else spring(dampingRatio = 0.6f, stiffness = 420f), label = "dot")
    val colour by animateColorAsState(
        if (last == DriverTabMark.Late) EffyRoles.problemFill else EffyRoles.attention, if (still) snap() else tween(420), label = "dotColour",
    )
    if (size <= 0f) return
    Box(
        modifier.graphicsLayer { scaleX = size; scaleY = size }.size(15.dp).clip(CircleShape).background(MaterialTheme.colorScheme.background)
            .padding(2.5.dp).clip(CircleShape).background(colour),
    )
}

/** The whole bar's height: what a tab's page leaves room for, and what something laid over the tabs (a snackbar) stays above. */
@Composable
fun driverTabBarHeight(): Dp = floatingTabBarHeight()
