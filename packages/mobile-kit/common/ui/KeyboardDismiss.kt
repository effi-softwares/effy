package com.effyshopping.mobile.kit.ui

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import kotlin.math.abs

/**
 * Puts the keyboard away, as native apps do, on a tap beside the fields (a field, button or link takes its own tap) or a
 * finger dragging the page. The drag is watched on the finger, never on a scroll: a page also scrolls by itself to show a
 * field the keyboard covers, and that must not close it. Put once on an app's root.
 */
@Composable
fun Modifier.dismissKeyboardOnTapOrDrag(): Modifier {
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val dismiss = remember(focus, keyboard) {
        {
            focus.clearFocus()
            keyboard?.hide()
            // The iPhone one-time-code field is a native `UITextField`, which Compose focus never reaches.
            resignNativeKeyboard()
        }
    }
    return pointerInput(dismiss) { detectTapGestures(onTap = { dismiss() }) }
        .pointerInput(dismiss) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                var dismissed = false
                while (true) {
                    val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
                    if (!dismissed && abs(change.position.y - down.position.y) > viewConfiguration.touchSlop) {
                        dismissed = true
                        dismiss()
                    }
                    if (!change.pressed) break
                }
            }
        }
}

/** iPhone: whichever native view holds the keyboard gives it up. Android has none of its own. */
internal expect fun resignNativeKeyboard()
