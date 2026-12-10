package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.platform.platformTag
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.sin

internal const val STILL_WORKING = "Still working. Your signal may be weak."

/** Quick work shows the mark and nothing else: it starts to move only once it has been a moment. */
private const val MOVES_AFTER_MS = 300f
private const val MOVES_IN_MS = 700f
internal const val SLOW_AFTER_MS = 8_000L

// The road, in wordmark units: dashes going by under DRIVER, no wider than the word, fading towards both ends.
private const val ROAD_TOP = 92f
private const val ROAD_HALF = 100f
private const val DASH_WIDE = 20f
private const val DASH_TALL = 3.8f
private const val DASH_EVERY = 37f
private const val ROAD_SPEED = 0.112f

/**
 * The whole app waiting on something: the mark exactly where the splash has it, its wheel steering, a road going by
 * beneath. Says so after a while. With reduced motion the wheel is still and the road only breathes.
 */
@Composable
fun DriverWorking(modifier: Modifier = Modifier) {
    val still = LocalReducedMotion.current
    val scheme = MaterialTheme.colorScheme
    val ios = remember { platformTag() == "ios" }
    val letters = remember { MarkLetters() }
    val whole = remember { floatArrayOf(1f, 1f, 1f) }
    val measurer = rememberTextMeasurer()
    // Read only as it is drawn: a frame draws again without composing again.
    var clock by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        val from = withFrameMillis { it }
        while (true) withFrameMillis { clock = (it - from).toFloat() }
    }
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(SLOW_AFTER_MS); slow = true }
    val words by animateFloatAsState(if (slow) 1f else 0f, tween(400), label = "slow")

    BoxWithConstraints(
        // iOS centres its launch image in the safe area, Android in the window; so does the intro.
        modifier.fillMaxSize().then(if (ios) Modifier.windowInsetsPadding(WindowInsets.safeDrawing) else Modifier).clearAndSetSemantics {
            contentDescription = if (slow) STILL_WORKING else "Loading"
            liveRegion = LiveRegionMode.Polite
        },
        contentAlignment = Alignment.Center,
    ) {
        val unitDp = wordUnit(ios, maxWidth)
        val label = rememberMarkLabel(measurer, unitDp)
        Canvas(Modifier.fillMaxSize().graphicsLayer { alpha = (clock / 180f).coerceIn(0f, 1f) }) {
            val unit = unitDp.dp.toPx()
            val t = clock
            val moving = IosEase.transform(((t - MOVES_AFTER_MS) / MOVES_IN_MS).coerceIn(0f, 1f))
            val s = (t - MOVES_AFTER_MS).coerceAtLeast(0f) / 1000f
            // Two slow waves together, so it never looks like a pendulum.
            val wheel = if (still) 0f else moving * (30f * sin(s * 1.5f) + 10f * sin(s * 3.7f))
            letters.draw(this, whole, false, unit, scheme.onSurface, scheme.primary, wheel)
            val spacing = label.layoutInput.style.letterSpacing.toPx()
            drawText(label, scheme.onSurface, Offset((size.width - label.size.width + spacing) / 2f, size.height / 2f + MARK_LABEL_TOP * unit))

            val breath = if (still) 0.55f + 0.45f * sin(s * PI.toFloat() * 0.8f) else 1f
            val shift = if (still) 0f else (s * 1000f * ROAD_SPEED) % DASH_EVERY
            val first = -(floor(ROAD_HALF / DASH_EVERY).toInt() + 1)
            for (i in first..-first) {
                val x = i * DASH_EVERY - shift
                val far = abs(x) / ROAD_HALF
                if (far >= 1f) continue
                drawRoundRect(
                    scheme.onSurfaceVariant,
                    Offset(size.width / 2f + (x - DASH_WIDE / 2f) * unit, size.height / 2f + ROAD_TOP * unit), Size(DASH_WIDE * unit, DASH_TALL * unit),
                    CornerRadius(DASH_TALL * unit / 2f), alpha = 0.5f * (1f - far * far) * moving * breath,
                )
            }
        }
        Text(
            STILL_WORKING, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant, textAlign = TextAlign.Center,
            modifier = Modifier.offset(y = (ROAD_TOP * unitDp + 44).dp).widthIn(max = 300.dp).graphicsLayer { alpha = words },
        )
    }
}
