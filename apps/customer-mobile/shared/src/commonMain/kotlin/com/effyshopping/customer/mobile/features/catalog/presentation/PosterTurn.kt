package com.effyshopping.customer.mobile.features.catalog.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.clearAndSetSemantics
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Which slide of the Home poster is showing, and how far it has turned (operator, 2026-12-03: the poster goes round - after the last
 * slide comes the first, onward, and before the first the last).
 *
 * ⚠ A true circle, not a pager: [position] is one number, in slides, that may go up or down for ever; the slide at a position is
 * that position modulo the count ([posterSlide]). There is no page count and no end. When a turn finishes the position is brought
 * back into `0 until count`, which shows the same slide in the same place, so nothing on screen moves and the number never grows.
 */
@Stable
internal class PosterTurnState(initial: Int) {
    internal val position = Animatable(initial.toFloat())

    /**
     * How many slides there are, set by [rememberPosterTurn] as it composes - a plain value, not state: it changes only with the
     * slides, whose change recomposes every reader anyway, and it is right from the first frame.
     */
    internal var count = 0

    /** True while a finger is turning it: it never turns by itself then. */
    var dragging by mutableStateOf(false)
        internal set

    private var restingAt by mutableIntStateOf(initial)

    /** The slide most on screen - it changes half-way through a turn (the dots, the status-bar icons, the poster's ground). */
    val current: Int get() = posterSlide(position.value.roundToInt(), count)

    /** The slide the poster last came to rest on - it changes once a turn is finished (analytics, the next automatic turn). */
    val settled: Int get() = posterSlide(restingAt, count)

    /** Turns to the next slide (or, with -1, the previous), round from the end. */
    suspend fun turn(by: Int = 1) = settle(position.targetValue.roundToInt() + by)

    internal suspend fun settle(at: Int, velocity: Float = 0f) {
        position.animateTo(at.toFloat(), spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMediumLow), velocity)
        if (count > 0) {
            val slide = posterSlide(at, count)
            position.snapTo(slide.toFloat())
            restingAt = slide
        }
    }

    companion object {
        val Saver: Saver<PosterTurnState, Int> = Saver(save = { it.settled }, restore = { PosterTurnState(it) })
    }
}

/** Which slide a position shows: round the circle, either way. */
internal fun posterSlide(position: Int, count: Int): Int = if (count > 0) position.mod(count) else 0

/** The slide a finished drag comes to rest on: one on in the direction of a fling, else the nearest - never more than one away. */
internal fun posterRestAfterDrag(from: Int, position: Float, velocitySlidesPerSecond: Float): Int {
    val target = when {
        velocitySlidesPerSecond <= -PosterFlingSlidesPerSecond -> floor(position).toInt() + 1
        velocitySlidesPerSecond >= PosterFlingSlidesPerSecond -> floor(position).toInt()
        else -> position.roundToInt()
    }
    return target.coerceIn(from - 1, from + 1)
}

/** A flick this fast (in slide widths a second) turns the slide however little it has moved. */
private const val PosterFlingSlidesPerSecond = 0.6f

/** The poster's turning state, kept across leaving Home and coming back. */
@Composable
internal fun rememberPosterTurn(count: Int): PosterTurnState {
    val state = rememberSaveable(saver = PosterTurnState.Saver) { PosterTurnState(0) }
    state.count = count
    return state
}

/**
 * The slides, turned by a finger or by [state]. Only the slide on screen and the one coming in are composed; a drag moves them by
 * their drawing layer alone (no measuring or recomposing while a finger moves). A vertical scroll passes through: a drag is only
 * claimed once it has gone sideways.
 */
@Composable
internal fun PosterTurn(state: PosterTurnState, count: Int, modifier: Modifier = Modifier, slide: @Composable (Int) -> Unit) {
    val scope = rememberCoroutineScope()
    var width by remember { mutableIntStateOf(1) }
    // Read through derived states so composition changes only when a whole slide is crossed - never once a frame.
    val base by remember(state) { derivedStateOf { floor(state.position.value).toInt() } }
    val nearest by remember(state) { derivedStateOf { state.position.value.roundToInt() } }
    Box(
        modifier.clipToBounds().onSizeChanged { width = it.width.coerceAtLeast(1) }.then(
            if (count < 2) Modifier else Modifier.pointerInput(state) {
                val tracker = VelocityTracker()
                var from = 0
                detectHorizontalDragGestures(
                    onDragStart = {
                        tracker.resetTracking()
                        from = state.position.value.roundToInt()
                        state.dragging = true
                        scope.launch { state.position.stop() }
                    },
                    onHorizontalDrag = { change, amount ->
                        change.consume()
                        tracker.addPosition(change.uptimeMillis, change.position)
                        scope.launch { state.position.snapTo(state.position.value - amount / width) }
                    },
                    onDragEnd = {
                        val slidesPerSecond = tracker.calculateVelocity().x / width
                        state.dragging = false
                        val at = posterRestAfterDrag(from, state.position.value, slidesPerSecond)
                        scope.launch { state.settle(at, -slidesPerSecond) }
                    },
                    onDragCancel = {
                        state.dragging = false
                        scope.launch { state.settle(state.position.value.roundToInt()) }
                    },
                )
            },
        ),
    ) {
        if (count == 1) {
            slide(0)
        } else if (count > 1) {
            // The slide at `base` and the one after it: between them they cover the screen at any point of a turn.
            for (at in base..base + 1) {
                val index = posterSlide(at, count)
                // Keyed by the slide, not the position: bringing the position back round keeps each slide as it was.
                key(index) {
                    Box(
                        Modifier.fillMaxSize().graphicsLayer { translationX = (at - state.position.value) * width }
                            .then(if (at == nearest) Modifier else Modifier.clearAndSetSemantics { }),
                    ) { slide(index) }
                }
            }
        }
    }
}
