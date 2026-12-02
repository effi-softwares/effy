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
import androidx.compose.ui.unit.dp
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.NavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavState
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom

/**
 * Who keeps a page clear of the bottom of the phone. The shell leaves the bottom inset alone (`ShellInset`), and each page is
 * one of three kinds:
 *
 * - **A tab's own page** ([CustomerNavState.isTabPage] - never a page that replaced it, like the order confirmation) while the
 *   floating tab bar is over it ([barShown]): it runs to the bottom of the phone under the bar and is told how much room to leave
 *   at the end of its scroll ([LocalBarRoom]) - the driver app's way.
 * - **A page that ends in a pinned button bar** ([PinnedBarPage], set on its entry): it runs to the bottom of the phone too, and
 *   its [EffyPinnedBar] carries its ground under the home indicator and keeps its buttons just clear of it - the same room a
 *   sheet leaves, not that room on top of the bar's own.
 * - **Every other page** - anything else opened on top, a tab's page while the bar is away (the keyboard is up), or beside the
 *   rail on a wide window - is held clear of the home indicator here, once: the same rule as the back arrow.
 *
 * The padding consumes the inset, so a screen that also asks for it (`navigationBarsPadding`, the pinned bar) gets nothing twice.
 */
@Composable
internal fun rememberBottomInsetDecorator(navState: CustomerNavState, barShown: State<Boolean>): NavEntryDecorator<NavKey> =
    remember(navState, barShown) {
        NavEntryDecorator { entry ->
            val underTabBar = navState.isTabPage(entry.contentKey) && barShown.value
            val ownsBottom = underTabBar || entry.metadata[PINNED_BAR] == true
            // ONE call site for the page, whatever the case: only the room and the padding change. A branch per case put the
            // page in a different place in the composition each time, so the keyboard opening (which takes the tab bar away)
            // threw the page away and built it again - and with it everything it remembered, such as an open promo-code sheet.
            CompositionLocalProvider(LocalBarRoom provides if (underTabBar) customerTabBarHeight() else 0.dp) {
                Box(
                    Modifier.fillMaxSize().then(
                        if (ownsBottom) Modifier else Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
                    ),
                ) { entry.Content() }
            }
        }
    }

private const val PINNED_BAR = "effy.pinnedBar"

/**
 * An entry's metadata for a page whose main state ends in an [EffyPinnedBar] (checkout, payment, the order pages, a product):
 * the bar, not the shell, keeps the bottom of the phone. Its other states - loading, a problem - are centred and never reach it.
 */
internal val PinnedBarPage: Map<String, Any> = mapOf(PINNED_BAR to true)
