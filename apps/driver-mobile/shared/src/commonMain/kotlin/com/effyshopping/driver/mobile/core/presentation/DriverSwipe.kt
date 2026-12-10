package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_arrow_right
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private const val COMMIT_FRACTION = 0.72f
/** A commit that starts no work within this (it opened a sheet) springs back. */
private const val START_WAIT_MS = 400L
private val Track = 64.dp
private val Thumb = 56.dp
private val Inset = 4.dp

/** The thumb's corner: the track's ([DriverShape.card], 18) less the inset, so the two curves stay concentric. */
private val ThumbShape = com.effyshopping.mobile.kit.ui.EffySquircleShape(14.dp)

/**
 * Swipe to confirm (canvas `SwipeConfirm`) - for the acts that commit physical facts about packages
 * (collect a stop, check in at the hub). A blue track and thumb.
 *
 * While [working], the thumb stays at the end with a spinner and the track says [workingLabel]; after a while
 * the note says the signal may be weak. When the work ends with the swipe still on screen it was refused, and the
 * thumb springs back. [enabled] is only "can this be done now", never "busy".
 *
 * Cancellable: a release before 72% springs back and nothing happens. Operable without the gesture:
 * the track carries a click action for switch and screen-reader users.
 *
 * @param note a line above the track ("4 of 4 packages ticked"); null for none.
 */
@Composable
fun DriverSwipeToConfirm(
    label: String,
    onConfirm: () -> Unit,
    working: Boolean,
    workingLabel: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    note: String? = null,
) {
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    var committed by remember { mutableStateOf(false) }
    var slow by remember { mutableStateOf(false) }
    val offset = remember { Animatable(0f) }
    val workingNow by rememberUpdatedState(working)
    val busy = working || committed
    fun reset() = scope.launch { committed = false; offset.animateTo(0f, spring()) }
    fun commit() {
        committed = true
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        onConfirm()
        scope.launch { delay(START_WAIT_MS); if (!workingNow) reset() }
    }
    LaunchedEffect(working) {
        slow = false
        if (working) { delay(SLOW_AFTER_MS); slow = true } else if (committed) reset()
    }
    val scheme = MaterialTheme.colorScheme
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val line = if (working && slow) STILL_WORKING else note
        if (line != null) {
            Text(line, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }
        BoxWithConstraints(
            Modifier
                .fillMaxWidth()
                .height(Track)
                .clip(DriverShape.card)
                .background(if (!enabled) scheme.surfaceVariant else EffyRoles.primaryMuted)
                .semantics {
                    role = Role.Button
                    liveRegion = LiveRegionMode.Polite
                    contentDescription = if (working) workingLabel else "$label. Swipe right to confirm."
                    onClick(label = label) {
                        if (enabled && !busy) commit()
                        true
                    }
                },
            contentAlignment = Alignment.CenterStart,
        ) {
            val maxPx = with(density) { (maxWidth - Thumb - Inset * 2).toPx() }
            LaunchedEffect(enabled) { if (enabled && !busy) offset.snapTo(0f) }
            // Sent from a sheet, the thumb shows it too: at the end.
            val x = if (working) maxPx else offset.value
            val progress = if (maxPx > 0f) (x / maxPx).coerceIn(0f, 1f) else 0f
            val ink = if (!enabled) scheme.onSurfaceVariant else EffyRoles.link
            Text(
                if (working) workingLabel else label,
                style = MaterialTheme.typography.titleMedium,
                color = ink,
                textAlign = TextAlign.Center,
                maxLines = 1,
                modifier = Modifier.fillMaxWidth()
                    .padding(start = if (working) 16.dp else Thumb + Inset * 2, end = if (working) Thumb + Inset * 2 else 16.dp)
                    .alpha(if (working) 1f else 1f - progress * 0.8f),
            )
            Box(
                Modifier
                    .offset { IntOffset(x.roundToInt(), 0) }
                    .padding(Inset)
                    .size(Thumb)
                    .clip(ThumbShape)
                    .background(if (!enabled) scheme.outline else scheme.primary)
                    .draggable(
                        enabled = enabled && !busy,
                        orientation = Orientation.Horizontal,
                        state = rememberDraggableState { delta -> scope.launch { offset.snapTo((offset.value + delta).coerceIn(0f, maxPx)) } },
                        onDragStopped = {
                            if (offset.value >= maxPx * COMMIT_FRACTION) {
                                commit()
                                offset.animateTo(maxPx, tween(120))
                            } else {
                                offset.animateTo(0f, spring())
                            }
                        },
                    ),
                contentAlignment = Alignment.Center,
            ) {
                if (working) {
                    CircularProgressIndicator(Modifier.size(22.dp), color = scheme.onPrimary, strokeWidth = 2.5.dp)
                } else {
                    DriverIcon(Res.drawable.lucide_arrow_right, size = 22.dp, tint = scheme.onPrimary)
                }
            }
        }
    }
}
