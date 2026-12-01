package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * The driver app's lines (operator, 2026-12-01) - one way, everywhere. There are TWO kinds and nothing
 * else draws a line:
 *
 * - **A hairline** - [DriverLine.width] in `colorScheme.outlineVariant` (`--border`: zinc-200 light,
 *   zinc-800 on the charcoal ground). It separates rows ([DriverRows]), sits under a bar ([DriverDivider])
 *   and edges a floating layer (the tab bar, a snackbar) or a framed thing (the map, a photo)
 *   ([driverFrame]).
 * - **A control edge** - `colorScheme.outline` (`--input`, one step stronger), only around something the
 *   driver operates: a field, an outline button, a choice, a radio or tick box, the signature pad, the
 *   sheet's handle.
 *
 * A list is never boxed: its rows sit on the ground, a hairline between each two (gutter to gutter),
 * none above the first or below the last; groups are told apart by space and a label above them.
 */
object DriverLine {
    val width = 1.dp
}

/** A hairline across the width it is given: under a bar, between two parts of a section. */
@Composable
fun DriverDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier, thickness = DriverLine.width, color = MaterialTheme.colorScheme.outlineVariant)
}

/** A hairline round a floating layer or a framed thing (a map, a photo) - never round a list. */
@Composable
fun Modifier.driverFrame(shape: Shape): Modifier = border(DriverLine.width, MaterialTheme.colorScheme.outlineVariant, shape)

/**
 * The one list: its children stacked, a hairline between each two that take up room. A row that is not
 * there (an `if` or `?.let` that emits nothing) leaves no line behind, so a caller never works out which
 * row is last. [inset] keeps the hairline off both edges - [DriverEdge] for full-width rows that carry
 * their own gutter; 0 for rows inside a screen's padding.
 */
@Composable
fun DriverRows(modifier: Modifier = Modifier, inset: Dp = 0.dp, content: @Composable () -> Unit) {
    val line = MaterialTheme.colorScheme.outlineVariant
    // Where the hairlines go: worked out while placing, drawn after. State, so a row that moves redraws them;
    // written only when it changes.
    var gaps by remember { mutableStateOf(IntArray(0)) }
    Layout(
        content,
        modifier.fillMaxWidth().drawBehind {
            val x = inset.toPx()
            val h = DriverLine.width.toPx()
            for (y in gaps) drawRect(line, Offset(x, y.toFloat()), Size(size.width - 2 * x, h))
        },
    ) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minHeight = 0)) }
        val hairline = DriverLine.width.roundToPx()
        val shown = placeables.count { it.height > 0 }
        val height = placeables.sumOf { it.height } + hairline * (shown - 1).coerceAtLeast(0)
        layout(constraints.maxWidth, height.coerceIn(constraints.minHeight, constraints.maxHeight)) {
            val at = ArrayList<Int>(shown)
            var y = 0
            var first = true
            for (p in placeables) {
                if (p.height > 0) {
                    if (!first) {
                        at += y
                        y += hairline
                    }
                    first = false
                }
                p.place(0, y)
                y += p.height
            }
            val next = at.toIntArray()
            if (!next.contentEquals(gaps)) gaps = next
        }
    }
}
