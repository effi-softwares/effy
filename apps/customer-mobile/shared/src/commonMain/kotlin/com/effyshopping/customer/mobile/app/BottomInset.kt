package com.effyshopping.customer.mobile.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.NavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavState

/**
 * Who keeps a page clear of the home indicator or gesture line. The shell leaves the bottom inset alone (`ShellInset`),
 * because on a tab's own page the tab bar sits in it, just clear of the line. Every other page - anything opened on
 * top, and a tab's page when the rail is beside it instead (a wide window) - is held clear here, once, by the same
 * rule as the back arrow and the bar: bottom of a stack → the bar's; above it → the page's.
 *
 * The padding consumes the inset, so a screen that also asks for it (`navigationBarsPadding`) gets nothing twice.
 */
@Composable
internal fun rememberBottomInsetDecorator(navState: CustomerNavState, barAtBottom: State<Boolean>): NavEntryDecorator<NavKey> =
    remember(navState, barAtBottom) {
        NavEntryDecorator { entry ->
            // The same identity check as `rememberBackAffordanceDecorator`.
            val isStackRoot = entry.contentKey == navState.currentStack.firstOrNull()?.toString()
            val barBelow = isStackRoot && barAtBottom.value
            Box(
                Modifier.fillMaxSize().then(
                    if (barBelow) Modifier else Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
                ),
            ) { entry.Content() }
        }
    }
