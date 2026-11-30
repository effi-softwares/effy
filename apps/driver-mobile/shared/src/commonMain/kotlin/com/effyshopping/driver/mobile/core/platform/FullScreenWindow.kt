package com.effyshopping.driver.mobile.core.platform

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.effyshopping.driver.mobile.core.presentation.StatusBarOn
import com.effyshopping.driver.mobile.core.theme.LocalEffyDark

/** A dialog window that reaches every edge of the screen: no strip of anything else above or below it. */
internal expect fun fullScreenWindow(dismissOnBack: Boolean): DialogProperties

/** The clock and signal on this window follow the appearance it is drawn in. */
@Composable
internal expect fun WindowBars(dark: Boolean)

/** A full-screen window over everything, any open sheet included. Not a dialog to choose in: the app itself, until it is answered. */
@Composable
fun FullScreenWindow(onBack: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Dialog(onDismissRequest = { onBack?.invoke() }, properties = fullScreenWindow(dismissOnBack = onBack != null)) {
        WindowBars(LocalEffyDark.current)
        StatusBarOn(LocalEffyDark.current)
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, contentColor = MaterialTheme.colorScheme.onBackground) { content() }
    }
}
