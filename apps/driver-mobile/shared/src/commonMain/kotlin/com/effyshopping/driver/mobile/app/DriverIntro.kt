package com.effyshopping.driver.mobile.app

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import com.effyshopping.driver.mobile.core.platform.platformTag
import com.effyshopping.driver.mobile.core.presentation.IosEase
import com.effyshopping.driver.mobile.core.presentation.MARK_LABEL_TOP
import com.effyshopping.driver.mobile.core.presentation.MarkLetters
import com.effyshopping.driver.mobile.core.presentation.rememberMarkLabel
import com.effyshopping.driver.mobile.core.presentation.splashUnit
import com.effyshopping.driver.mobile.core.presentation.wordUnit
import androidx.compose.runtime.derivedStateOf
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import kotlinx.coroutines.flow.first

/**
 * The launch intro, the customer app's adapted. The first frame is the native splash pixel for pixel: the
 * driver mark (packages/brand `logo-driver.svg`), an "e." whose full stop is a small blue steering wheel
 * (wider than the dot, so the letters are a little smaller: [SPLASH_CANVAS_UNITS]), drawn from Geist Bold
 * outlines at the splash's size and place (iOS `LaunchLogo` at 192pt, Android's splash icon at 288dp).
 *
 * The wheel then leads e. → ef. → eff. → effy., dragging each letter out from behind the previous one, on
 * the iOS curve, the word staying centred. Once complete, "DRIVER" fades in beneath it. After a short hold,
 * and only once the session is known, the ground turns to the app's colours and the intro fades away. The
 * status bar is set through [onDarkGround]; under reduced motion the letters fade in place.
 *
 * Five paths parsed once and one clock read only in the draw phase, so frames redraw without recomposing.
 */
@Composable
internal fun DriverIntro(ready: Boolean, darkTheme: Boolean, reducedMotion: Boolean, onDarkGround: (Boolean) -> Unit, onFinished: () -> Unit) {
    val clock = remember { Animatable(0f) }
    val readyState = rememberUpdatedState(ready)
    val finished = rememberUpdatedState(onFinished)
    val letters = remember { MarkLetters() }
    val measurer = rememberTextMeasurer()

    LaunchedEffect(Unit) {
        clock.animateTo(REVEALED_MS, tween(REVEALED_MS.toInt(), easing = LinearEasing))
        // Hold the finished word until the session is known.
        snapshotFlow { readyState.value }.first { it }
        clock.animateTo(END_MS, tween((END_MS - REVEALED_MS).toInt(), easing = LinearEasing))
        finished.value()
    }

    // Light status-bar icons while the ground is dark; dark again once it has turned white (halfway
    // through the colour change). `derivedStateOf`, so this recomposes twice, not every frame.
    val darkTheme by rememberUpdatedState(darkTheme)
    val darkGround by remember { derivedStateOf { darkTheme || clock.value < HOLD_END_MS + COLOUR_MS / 2f } }
    val ground = rememberUpdatedState(onDarkGround)
    LaunchedEffect(darkGround) { ground.value(darkGround) }

    val ios = remember { platformTag() == "ios" }
    // From the splash's fixed colours to the app's: white ground + black word on the light theme; on the
    // dark theme the ground stays near-black and the word white.
    val dark = EffyRoles.splashGround // #09090B - the splash ground (packages/brand SPLASH_GROUND)
    val light = MaterialTheme.colorScheme.background
    val splashInk = EffyRoles.splashInk
    val appInk = MaterialTheme.colorScheme.onSurface
    val splashDot = EffyRoles.splashDot
    val appDot = MaterialTheme.colorScheme.primary

    Box(Modifier.fillMaxSize().clearAndSetSemantics {}) {
        Canvas(Modifier.fillMaxSize()) {
            val t = clock.value
            val handover = ease(phase(t, HOLD_END_MS, COLOUR_MS))
            val fade = phase(t, HOLD_END_MS + COLOUR_MS, FADE_MS)
            drawRect(lerp(dark, light, handover).copy(alpha = 1f - fade))
        }
        BoxWithConstraints(
            // iOS centres its launch image in the safe area; Android centres the splash in the window.
            Modifier.fillMaxSize().then(if (ios) Modifier.windowInsetsPadding(WindowInsets.safeDrawing) else Modifier),
        ) {
            val unitDp = splashUnit(ios)
            // A phone too narrow for the full word at splash size eases down to fit as the word grows.
            val fitDp = wordUnit(ios, maxWidth)
            val label = rememberMarkLabel(measurer, fitDp)
            Canvas(Modifier.fillMaxSize()) {
                val t = clock.value
                val reduced = reducedMotion
                val p = FloatArray(3) { i -> phase(t, LETTER_START_MS + i * STEP_MS, STEP_MS) }
                val grow = ease(phase(t, LETTER_START_MS, LETTERS_END_MS - LETTER_START_MS))
                val unit = (unitDp + (fitDp - unitDp) * grow).dp.toPx()
                val handover = ease(phase(t, HOLD_END_MS, COLOUR_MS))
                val fade = phase(t, HOLD_END_MS + COLOUR_MS, FADE_MS)
                val ink = lerp(splashInk, appInk, handover).copy(alpha = 1f - fade)
                val dot = lerp(splashDot, appDot, handover).copy(alpha = 1f - fade)
                letters.draw(this, p, reduced, unit, ink, dot)

                // "DRIVER", centred under the word - below the y's descender - fading in once the word
                // is whole. Laid out once at the word's final size, so nothing re-measures per frame.
                val shown = ease(phase(t, LABEL_START_MS, LABEL_MS)) * (1f - fade)
                if (shown > 0f) {
                    val spacing = label.layoutInput.style.letterSpacing.toPx()
                    drawText(
                        label,
                        color = ink.copy(alpha = 1f),
                        topLeft = Offset(
                            (size.width - label.size.width + spacing) / 2f,
                            size.height / 2f + MARK_LABEL_TOP * fitDp.dp.toPx(),
                        ),
                        alpha = shown,
                    )
                }
            }
        }
    }
}

private const val LETTER_START_MS = 150f
/** One step of the dot: e. → ef. → eff. → effy. - three steps, one after another. */
private const val STEP_MS = 230f
/** The word is whole (and has finished growing) - the customer app's reveal, hold included. */
private const val LETTERS_END_MS = LETTER_START_MS + 3 * STEP_MS + 250f
/** "DRIVER" fades in as the word settles, then is held long enough to read. */
private const val LABEL_START_MS = LETTERS_END_MS - 120f
private const val LABEL_MS = 380f
private const val REVEALED_MS = LABEL_START_MS + LABEL_MS + 350f
private const val HOLD_END_MS = REVEALED_MS
private const val COLOUR_MS = 260f
private const val FADE_MS = 220f
private const val END_MS = HOLD_END_MS + COLOUR_MS + FADE_MS

/** 0 → 1 across [start, start + length]. */
private fun phase(t: Float, start: Float, length: Float) = ((t - start) / length).coerceIn(0f, 1f)
private fun ease(x: Float) = IosEase.transform(x)
