// The room around a bottom sheet's content, written once for every sheet in both apps.
package com.effyshopping.mobile.kit.ui

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.add
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.tappableElement
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

object SheetSpace {
    /** From the grab handle to the first thing in the sheet. */
    val top = 20.dp

    /** From the last thing to the bottom of the screen, where nothing is drawn there. */
    val bottom = 24.dp

    /** From the last thing to the keyboard. */
    val aboveKeyboard = 12.dp
}

/**
 * The bottom of a sheet. A home indicator or a gesture bar is a line on empty ground: its room IS the sheet's margin, and adding
 * another one under the last button left a gap twice the one at the top. Only a bar with buttons on it
 * (`tappableElement`: Android's three-button navigation) is something to stay clear of, with the margin above it. With the
 * keyboard up the sheet already stands on it and these are consumed.
 *
 * iPhone: 34, the home indicator's own. iPhone with a button, Android gestures: 24. Android buttons: 48 + 24.
 */
@Composable
fun Modifier.sheetBottomPadding(): Modifier {
    val clear = WindowInsets.navigationBars.union(WindowInsets.tappableElement.add(WindowInsets(bottom = SheetSpace.bottom)))
    return windowInsetsPadding(clear.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal).exclude(WindowInsets(bottom = SheetSpace.aboveKeyboard))).padding(bottom = SheetSpace.aboveKeyboard)
}
