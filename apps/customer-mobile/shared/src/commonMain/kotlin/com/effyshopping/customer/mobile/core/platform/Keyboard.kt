package com.effyshopping.customer.mobile.core.platform

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController

/**
 * Puts the keyboard away: Compose's focus and keyboard, and on iPhone a native field too (the one-time-code field is a
 * `UITextField`, which Compose focus never reaches). For a tap beside the fields or a drag of the page.
 */
@Composable
fun rememberDismissKeyboard(): () -> Unit {
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    return remember(focus, keyboard) {
        {
            focus.clearFocus()
            keyboard?.hide()
            resignNativeKeyboard()
        }
    }
}

/** iPhone: whichever native view holds the keyboard gives it up. Android has none of its own. */
internal expect fun resignNativeKeyboard()
