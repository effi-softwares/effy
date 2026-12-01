package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.sin
import kotlinx.coroutines.delay

/**
 * On a shift: a full dot, live, that sends out a ring. Off: a hollow one, asleep, that slowly dims and comes back. The dot fills
 * as a shift starts and empties as it ends. Its shape says it too, so nothing depends on the movement.
 *
 * It is on a screen that is open all day, so it draws nothing between one beat and the next.
 */
@Composable
fun ShiftDot(on: Boolean, ink: Color, modifier: Modifier = Modifier, size: Dp = 10.dp) {
    val still = LocalReducedMotion.current
    val full by animateFloatAsState(if (on) 1f else 0f, if (still) snap() else spring(dampingRatio = 0.7f, stiffness = 260f), label = "shift")
    val beat = remember { Animatable(0f) }
    LaunchedEffect(on, still) {
        beat.snapTo(0f)
        if (still) return@LaunchedEffect
        while (true) {
            delay(if (on) 1_500L else 1_800L)
            if (on) beat.animateTo(1f, tween(1_500, easing = LinearOutSlowInEasing)) else beat.animateTo(1f, tween(2_200, easing = LinearEasing))
            beat.snapTo(0f)
        }
    }
    Canvas(modifier.size(size).clearAndSetSemantics {}) {
        val r = this.size.minDimension / 2f
        val b = beat.value
        if (on && b > 0f) drawCircle(ink.copy(alpha = ink.alpha * 0.7f * (1f - b)), r * (1f + 1.3f * b))
        val line = 2.dp.toPx() + (r - 2.dp.toPx()) * full.coerceIn(0f, 1f)
        val awake = if (on) 1f else 1f - 0.6f * sin(PI.toFloat() * b)
        drawCircle(ink.copy(alpha = ink.alpha * awake), r - line / 2f, style = Stroke(line))
    }
}
