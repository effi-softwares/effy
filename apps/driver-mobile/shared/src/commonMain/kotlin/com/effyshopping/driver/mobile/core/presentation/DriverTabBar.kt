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

/**
 * The tab bar - mobile-kit's [FloatingTabBar], over the page and not beside it ([LocalBarRoom]), shown on tab roots only. The
 * capsule says where you are and nothing else.
 */
@Composable
fun DriverTabBar(selected: DriverTab, onSelect: (DriverTab) -> Unit, modifier: Modifier = Modifier) {
    val tabs = DriverTab.entries
    FloatingTabBar(
        count = tabs.size,
        selected = tabs.indexOf(selected),
        onSelect = { onSelect(tabs[it]) },
        label = { tabs[it].label },
        still = LocalReducedMotion.current,
        modifier = modifier,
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
    )
}

/** The whole bar's height: what a tab's page leaves room for, and what something laid over the tabs (a snackbar) stays above. */
@Composable
fun driverTabBarHeight(): Dp = floatingTabBarHeight()
