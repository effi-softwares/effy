package com.effyshopping.mobile.kit.nav

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.NavEntryDecorator

/**
 * Draws every page of a `NavDisplay` on the page ground, edge to edge. Pages overlap while one slides over another (a push,
 * a pop, the back swipe); a page with no ground of its own shows the one under it through. Put it before any decorator that
 * pads for insets, so the ground also fills the status bar.
 */
@Composable
fun <T : Any> rememberOpaquePageDecorator(): NavEntryDecorator<T> = remember {
    NavEntryDecorator { entry ->
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) { entry.Content() }
    }
}
