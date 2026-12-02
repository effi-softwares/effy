package com.effyshopping.customer.mobile.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.State
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.NavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavState
import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom

/**
 * Who keeps a page clear of the bottom of the phone. The shell leaves the bottom inset alone (`ShellInset`). A tab's own page
 * ([CustomerNavState.isTabPage] - never a page that replaced it, like the order confirmation),
 * while the floating tab bar is over it ([barShown]), runs to the bottom of the phone under the bar and is told how much room
 * to leave at the end of its scroll ([LocalBarRoom]) - the driver app's way. Every other page - anything opened on top, a tab's
 * page while the bar is away (the keyboard is up), or beside the rail on a wide window - is held clear of the home indicator
 * here, once: the same rule as the back arrow (bottom of a stack → the bar's; above it → the page's).
 *
 * The padding consumes the inset, so a screen that also asks for it (`navigationBarsPadding`) gets nothing twice.
 */
@Composable
internal fun rememberBottomInsetDecorator(navState: CustomerNavState, barShown: State<Boolean>): NavEntryDecorator<NavKey> =
    remember(navState, barShown) {
        NavEntryDecorator { entry ->
            if (navState.isTabPage(entry.contentKey) && barShown.value) {
                CompositionLocalProvider(LocalBarRoom provides customerTabBarHeight()) {
                    Box(Modifier.fillMaxSize()) { entry.Content() }
                }
            } else {
                Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))) { entry.Content() }
            }
        }
    }
