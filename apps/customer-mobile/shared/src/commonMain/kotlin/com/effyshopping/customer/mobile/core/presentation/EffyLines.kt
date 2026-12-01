package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.dp

/**
 * The customer app's lines (operator, 2026-12-01, as the driver app's) - one way, everywhere. There are
 * TWO kinds and nothing else draws a line:
 *
 * - **A hairline** - [EffyLine.width] in `colorScheme.outlineVariant` (`--border`: zinc-200 light,
 *   zinc-800 on the charcoal ground). It separates rows ([EffyRows]), sits under or over a bar
 *   ([EffyHairline] with `inset = false`) and edges a floating layer (a snackbar, a badge over a picture)
 *   or a framed thing ([effyFrame]).
 * - **A control edge** - `colorScheme.outline` (`--input`, one step stronger), only around something the
 *   customer operates or reads as a label: a field, an outline button, a chip or badge, a stepper, a choice, a switch track, the
 *   sheet's handle.
 *
 * A list is never boxed: its rows sit on the ground, a hairline between each two (gutter to gutter),
 * none above the first or below the last; groups are told apart by space and a caption above them.
 */
object EffyLine {
    val width = 1.dp
}

/** A hairline round a floating layer or a framed thing - never round a list. */
@Composable
fun Modifier.effyFrame(shape: Shape): Modifier = border(EffyLine.width, MaterialTheme.colorScheme.outlineVariant, shape)

/**
 * The one list: its children stacked, a hairline between each two that take up room. A row that is not
 * there (an `if` or `?.let` that emits nothing) leaves no line behind, so a caller never works out which
 * row is last. [inset] keeps the hairline off both edges - the gutter for full-width rows that carry it
 * themselves ([EffySpacing.lg][com.effyshopping.mobile.design.EffySpacing.lg]); 0 for rows inside a
 * screen's padding. [bleed] widens the list past its parent's padding on both sides, so rows that carry
 * their own gutter line up with the screen's.
 */
@Composable
fun EffyRows(modifier: Modifier = Modifier, inset: Dp = 0.dp, bleed: Dp = 0.dp, content: @Composable () -> Unit) {
    val line = MaterialTheme.colorScheme.outlineVariant
    // Where the hairlines go: worked out while placing, drawn after. State, so a row that moves redraws
    // them; written only when it changes.
    var gaps by remember { mutableStateOf(IntArray(0)) }
    Layout(
        content,
        modifier
            .then(
                if (bleed == 0.dp) Modifier else Modifier.layout { measurable, constraints ->
                    val extra = (bleed * 2).roundToPx()
                    val wide = constraints.copy(
                        minWidth = constraints.maxWidth + extra,
                        maxWidth = constraints.maxWidth + extra,
                    )
                    val placeable = measurable.measure(wide)
                    layout(constraints.constrainWidth(placeable.width - extra), placeable.height) {
                        placeable.place(-bleed.roundToPx(), 0)
                    }
                },
            )
            .fillMaxWidth()
            .drawBehind {
                val x = inset.toPx()
                val h = EffyLine.width.toPx()
                for (y in gaps) drawRect(line, Offset(x, y.toFloat()), Size(size.width - 2 * x, h))
            },
    ) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minHeight = 0)) }
        val hairline = EffyLine.width.roundToPx()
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
