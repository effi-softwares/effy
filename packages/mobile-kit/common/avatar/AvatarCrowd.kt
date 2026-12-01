package com.effyshopping.mobile.kit.avatar

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.calculateTargetValue
import androidx.compose.animation.core.exponentialDecay
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableIntState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.IntSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

/**
 * Which of [OFFERED_AVATARS] is in the middle: [opensOn] if it is offered, else anyone (someone who does not mind is done in
 * one tap). Kept across a configuration change and process death.
 */
@Composable
fun rememberChosenAvatar(opensOn: String?): MutableIntState = rememberSaveable(saver = ChosenSaver) {
    mutableIntStateOf(OFFERED_AVATARS.indexOfFirst { it.id == opensOn }.takeIf { it >= 0 } ?: Random.nextInt(OFFERED_AVATARS.size))
}

/** Saved as the index; a restored one past the end of a shorter list is pulled back onto it. */
private val ChosenSaver = Saver<MutableIntState, Int>(
    save = { it.intValue },
    restore = { mutableIntStateOf(it.coerceIn(OFFERED_AVATARS.indices)) },
)

/** The drawn size of the stage the crowd was designed on; everything scales from it. */
private const val STAGE_WIDE = 346f
private const val STAGE_TALL = 490f

/**
 * The crowd of [OFFERED_AVATARS] (125): dragged about under one thumb, thrown, or tapped; whoever settles in the middle is
 * [chosen], and each one arriving there is felt and told ([onChosen]). [small] is the app's 256-pixel picture of an avatar and
 * [large] its 800-pixel one (null until read): the pictures are the app's own resources. [still] is reduced motion: everything
 * jumps instead of gliding. A screen reader gets one adjustable control ("Avatar: Koala in an orange hi-vis vest. 12 of 90"),
 * with next and previous.
 */
@Composable
fun AvatarCrowd(
    chosen: Int,
    enabled: Boolean,
    still: Boolean,
    small: @Composable (String) -> ImageBitmap,
    large: @Composable (String) -> ImageBitmap?,
    onChosen: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val people = OFFERED_AVATARS
    val crowd = remember(people.size) { Crowd(people.size) }
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val at = remember { Animatable(crowd.home(chosen).offset(), Offset.VectorConverter) }
    val middle by remember { derivedStateOf { crowd.who(crowd.nearest(at.value.spot())) } }
    val told by rememberUpdatedState(onChosen)
    // Each one that comes to the middle is felt, and is the choice from then on.
    LaunchedEffect(Unit) {
        snapshotFlow { middle }.distinctUntilChanged().drop(1).collect {
            haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
            told(it)
        }
    }
    val pictures = people.map { small(it.id) }
    // The large picture once the middle has held still for a moment, so a throw does not read every one it passes.
    var rested by remember { mutableStateOf(people[chosen].id) }
    LaunchedEffect(Unit) { snapshotFlow { middle }.collectLatest { delay(90); rested = people[it].id } }
    val big = large(rested)

    fun goTo(target: Offset, velocity: Offset = Offset.Zero) {
        scope.launch {
            if (still) at.snapTo(target) else at.animateTo(target, spring(dampingRatio = 0.92f, stiffness = 95f, visibilityThreshold = Offset(0.0005f, 0.0005f)), velocity)
        }
    }
    fun step(by: Int): Boolean {
        val cell = crowd.nearest(at.value.spot())
        goTo(at.value + crowd.from(at.value.spot(), (cell + by).mod(crowd.cells)).offset())
        return true
    }
    fun toPerson(index: Int): Boolean {
        goTo(at.value + crowd.from(at.value.spot(), index.coerceIn(people.indices)).offset())
        return true
    }

    val ground = MaterialTheme.colorScheme.surfaceVariant
    Canvas(
        // Not clipped: the outermost have faded by the edge, and nobody is cut in half there.
        modifier
            .clearAndSetSemantics {
                contentDescription = "Avatar"
                stateDescription = "${people[chosen].description}. ${chosen + 1} of ${people.size}"
                progressBarRangeInfo = ProgressBarRangeInfo(chosen.toFloat(), 0f..(people.size - 1).toFloat(), people.size - 2)
                setProgress { toPerson(it.roundToInt()) }
                customActions = listOf(CustomAccessibilityAction("Next avatar") { step(1) }, CustomAccessibilityAction("Previous avatar") { step(-1) })
            }
            .pointerInput(enabled) {
                if (!enabled) return@pointerInput
                awaitEachGesture {
                    val down = awaitFirstDown()
                    val unit = unitOf(size.width.toFloat(), size.height.toFloat())
                    val perStep = Crowd.TRAVEL / (unit * Crowd.STEP)
                    val speed = VelocityTracker().apply { addPosition(down.uptimeMillis, down.position) }
                    scope.launch { at.stop() }
                    var moved = Offset.Zero
                    var place = at.value
                    var dragging = false
                    drag(down.id) { change ->
                        val by = change.positionChange()
                        moved += by
                        speed.addPosition(change.uptimeMillis, change.position)
                        if (!dragging && moved.getDistance() > viewConfiguration.touchSlop) { dragging = true; place = at.value }
                        if (dragging) {
                            place -= by * perStep
                            change.consume()
                            scope.launch { at.snapTo(place) }
                        }
                    }
                    if (dragging) {
                        val v = speed.calculateVelocity()
                        val thrown = Offset(-v.x, -v.y) * perStep
                        // Where the throw would end, and then whoever is nearest there: one movement, not a throw and a correction.
                        val end = if (still) place else exponentialDecay<Offset>(frictionMultiplier = 1.5f).calculateTargetValue(Offset.VectorConverter, place, thrown)
                        val cell = crowd.nearest(end.spot())
                        goTo(end + crowd.from(end.spot(), cell).offset(), thrown)
                    } else {
                        val tap = Spot((down.position.x - size.width / 2f) / unit, (down.position.y - size.height / 2f) / unit)
                        val here = at.value.spot()
                        val cell = crowd.hit(here, tap) ?: crowd.nearest(here)
                        goTo(at.value + crowd.from(here, cell).offset())
                    }
                }
            },
    ) {
        val unit = unitOf(size.width, size.height)
        val here = at.value.spot()
        val drawn = (0 until crowd.cells).map { it to crowd.from(here, it) }.sortedByDescending { it.second.length }
        // How settled it is: the circle behind the chosen one draws in while the crowd moves.
        val off = min(1f, drawn.last().second.length * 1.6f)
        drawCircle(ground, Crowd.CIRCLE * unit * (1f - 0.22f * off), center + Offset(0f, Crowd.CIRCLE_DROP * unit), alpha = 1f - 0.6f * off)
        for ((cell, d) in drawn) {
            val n = d.length
            val p = Crowd.drawnAt(d)
            val c = center + Offset(p.x, p.y) * unit
            val side = Crowd.PICTURE * Crowd.size(n) * unit * (CROWD_SCALE[people[crowd.who(cell)].id] ?: 1f)
            if (c.x < -side || c.x > size.width + side || c.y < -side || c.y > size.height + side) continue
            // Nobody is cut off at the top or the bottom: they have faded by then.
            val edge = max(0f, min(1f, min(c.y - side * 0.1f, size.height - c.y - side * 0.1f) / (46f * unit)))
            val who = crowd.who(cell)
            val picture = if (n < 0.5f && people[who].id == rested) big ?: pictures[who] else pictures[who]
            picture(picture, c, side, Crowd.strength(n) * edge)
        }
    }
}

private fun DrawScope.picture(image: ImageBitmap, centre: Offset, side: Float, alpha: Float) {
    if (alpha <= 0.01f || image.width < 2) return
    val px = side.roundToInt().coerceAtLeast(1)
    // Placed by moving the ground, not by whole pixels: a slow drag must not shiver.
    withTransform({ translate(centre.x - side / 2, centre.y - side / 2) }) {
        drawImage(image, dstSize = IntSize(px, px), alpha = alpha, filterQuality = FilterQuality.Medium)
    }
}

private fun unitOf(width: Float, height: Float): Float = min(width / STAGE_WIDE, height / STAGE_TALL)

private fun Spot.offset() = Offset(x, y)
private fun Offset.spot() = Spot(x, y)
