package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp

/** The OS "reduce motion" setting, provided once by the app (App.kt) so every screen can honour it. */
val LocalReducedMotion = staticCompositionLocalOf { false }

/** Quick off the mark, soft at the end: the one curve things arrive on. */
val DriverArrive = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)

/**
 * Arrives once: a short rise and a fade, each [order] a moment after the last. Nothing with reduced motion, or when
 * [play] is false (a list the driver has already seen this visit).
 */
@Composable
fun Modifier.driverEnter(order: Int = 0, play: Boolean = true): Modifier {
    val still = LocalReducedMotion.current || !play
    val shown = remember { Animatable(if (still) 1f else 0f) }
    LaunchedEffect(Unit) { if (!still) shown.animateTo(1f, tween(360, delayMillis = 45 * order.coerceAtMost(8), easing = DriverArrive)) }
    return graphicsLayer {
        alpha = shown.value
        translationY = (1f - shown.value) * 14.dp.toPx()
    }
}

/** One screen gives way to the next: a short slide in the direction of travel, or only a fade with reduced motion. */
fun <S> AnimatedContentTransitionScope<S>.driverStep(forward: Boolean, still: Boolean): ContentTransform {
    val move: (Int) -> Int = { (it / 8) * if (forward) 1 else -1 }
    val enter = fadeIn(tween(220, delayMillis = 60))
    val exit = fadeOut(tween(120))
    return (if (still) enter togetherWith exit
    else (enter + slideInHorizontally(tween(320, easing = DriverArrive), move)) togetherWith (exit + slideOutHorizontally(tween(220), { -move(it) })))
        .using(SizeTransform(clip = false))
}
