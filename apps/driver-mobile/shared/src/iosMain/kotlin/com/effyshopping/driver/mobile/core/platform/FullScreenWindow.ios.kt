package com.effyshopping.driver.mobile.core.platform

import androidx.compose.runtime.Composable
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.window.DialogProperties

@OptIn(ExperimentalComposeUiApi::class)
internal actual fun fullScreenWindow(dismissOnBack: Boolean): DialogProperties = DialogProperties(
    dismissOnBackPress = dismissOnBack, dismissOnClickOutside = false, usePlatformDefaultWidth = false,
    usePlatformInsets = false, scrimColor = Color.Transparent,
)

/** iOS draws its status bar for the whole app (`PlatformUiController`). */
@Composable
internal actual fun WindowBars(dark: Boolean) = Unit
