package com.effyshopping.customer.mobile.core.nav

import androidx.navigation3.ui.LocalNavAnimatedContentScope
import com.effyshopping.customer.mobile.core.presentation.LocalEffyNavAnimatedScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.NavKey

/**
 * How the screen currently rendering goes back, or `null` when it is the bottom of its stack.
 *
 * `EffyAppBar` reads this as the default for its `onBack`, so a screen gets a back arrow - or
 * correctly doesn't - **without being told**. Nothing to pass down, nothing to remember.
 */
val LocalNavBack = staticCompositionLocalOf<(() -> Unit)?> { null }

/**
 * Supplies [LocalNavBack] to every destination from its position in the stack, so no screen decides its own
 * back arrow (several once forgot it and stranded the shopper):
 *
 *  bottom of a stack → no back arrow (a tab's own page also has the tab bar - [CustomerNavState.showBottomBar])
 *  anywhere above it → back arrow, no tab bar
 *
 * A decorator, evaluated per entry, so a screen sliding off during a pop keeps its arrow all the way out.
 * The order confirmation replaces the stack, so it is the bottom and has no arrow - and, being no tab's own page, no
 * tab bar either: its way on is its own two buttons.
 */
@Composable
fun rememberBackAffordanceDecorator(navState: CustomerNavState): NavEntryDecorator<NavKey> =
    remember(navState) {
        NavEntryDecorator { entry ->
            val isStackRoot = navState.isStackRoot(entry.contentKey)
            // `pop`'s Boolean says whether it had anywhere to go; a back arrow that exists only
            // because we are above the root always does, so the result is deliberately discarded.
            val back: (() -> Unit)? = if (isStackRoot) null else ({ navState.pop() })
            CompositionLocalProvider(
                LocalNavBack provides back,
                // The navigator's animated scope for this entry, so a picture marked with
                // `effySharedElement` can travel between pages (tile → product).
                LocalEffyNavAnimatedScope provides LocalNavAnimatedContentScope.current,
            ) {
                entry.Content()
            }
        }
    }
