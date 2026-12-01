package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlinx.coroutines.delay

/** Where one part of a glyph is, on Lucide's 24-unit grid. [drawn] is how much of its line there is. */
data class GlyphPose(val dx: Float = 0f, val dy: Float = 0f, val turn: Float = 0f, val pivot: Offset = Offset(12f, 12f), val drawn: Float = 1f) {
    /** The icon exactly as Lucide drew it. */
    val atRest: Boolean get() = abs(dx) < 0.01f && abs(dy) < 0.01f && abs(turn) < 0.01f && drawn > 0.99f
}

internal class GlyphPart(lines: List<String>, val pose: (Float) -> GlyphPose) {
    val path: Path by lazy { Path().apply { lines.forEach { addPath(PathParser().parsePathString(it).toPath()) } } }
    val measure: PathMeasure by lazy { PathMeasure().apply { setPath(path, false) } }
}

private fun part(vararg lines: String, pose: (Float) -> GlyphPose = { GlyphPose() }) = GlyphPart(lines.toList(), pose)

private fun span(t: Float, from: Float, to: Float) = ((t - from) / (to - from)).coerceIn(0f, 1f)

/** Side to side, dying away: nothing at the start, nothing at the end. */
private fun sway(t: Float, by: Float, times: Float) = by * sin(2 * PI.toFloat() * times * t) * (1f - t)

private fun arrive(u: Float) = 1f - (1f - u) * (1f - u) * (1f - u)

/**
 * The icons that do what they mean: a truck drives off and is back, an arrow pushes out of its door, a bell rings. Lucide's own
 * lines, each part moved in code, so an icon costs no file and takes the theme's colour. Each ends exactly where Lucide drew it.
 * Every one can be played twice except [Check], which begins undrawn.
 */
enum class DriverGlyph(internal val millis: Int, internal vararg val parts: GlyphPart) {
    Truck(
        1200,
        part(
            "M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2", "M15 18H9",
            "M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14",
            "M15,18a2,2 0 1,0 4,0a2,2 0 1,0 -4,0", "M5,18a2,2 0 1,0 4,0a2,2 0 1,0 -4,0",
        ) { t ->
            val off = span(t, 0f, 0.36f)
            val back = span(t, 0.36f, 1f)
            // Far enough to be gone from the circle it is in, either way.
            if (t < 0.36f) GlyphPose(dx = 44f * off * off) else GlyphPose(dx = -44f * (1f - arrive(back)), dy = -0.8f * abs(sin(3 * PI.toFloat() * back)) * (1f - back))
        },
    ),
    Leave(
        1000,
        part("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"),
        part("M16,17L21,12L16,7", "M21,12L9,12") { t -> sin(2 * PI.toFloat() * t).let { GlyphPose(dx = 3f * it * it) } },
    ),
    Package(
        900,
        part(
            "M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z",
            "M12 22V12", "m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7", "m7.5 4.27 9 5.15",
        ) { t -> GlyphPose(turn = sway(t, 10f, 2.5f), pivot = Offset(12f, 22f)) },
    ),
    /** The same box, lifted and put down: handed over. */
    PutDown(
        1000,
        part(
            "M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z",
            "M12 22V12", "m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7", "m7.5 4.27 9 5.15",
        ) { t ->
            val up = arrive(span(t, 0f, 0.4f))
            val fall = span(t, 0.4f, 0.62f)
            val hop = span(t, 0.62f, 1f)
            GlyphPose(dy = -5f * up * (1f - fall * fall) - 1.2f * sin(PI.toFloat() * hop))
        },
    ),
    Scan(
        1300,
        part("M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2"),
        part("M7 12h10") { t -> GlyphPose(dy = -5f * sin(2 * PI.toFloat() * t)) },
    ),
    Alert(
        800,
        part("M2,12a10,10 0 1,0 20,0a10,10 0 1,0 -20,0"),
        part("M12,8L12,12", "M12,16L12.01,16") { t -> GlyphPose(turn = sway(t, 18f, 2.5f)) },
    ),
    Bell(
        1100,
        part("M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326") { t ->
            GlyphPose(turn = sway(t, 14f, 3f), pivot = Offset(12f, 3f))
        },
        part("M10.268 21a2 2 0 0 0 3.464 0") { t -> GlyphPose(turn = sway(t, 14f, 3f), dx = sway(t, 1.8f, 3f), pivot = Offset(12f, 3f)) },
    ),
    /** Drawn once: what it says is done. */
    Check(
        420,
        part("M2,12a10,10 0 1,0 20,0a10,10 0 1,0 -20,0"),
        part("m9 12 2 2 4-4") { t -> GlyphPose(drawn = arrive(t)) },
    ),
}

/** How long between one playing and the next. Two, with this between, are over inside five seconds (WCAG 2.2.2). */
private const val REST_MILLIS = 1_800L

/**
 * A glyph that plays when it comes up and then is still. [play] is which time it is being asked: another number plays it
 * again, and 0 is not asked. With reduced motion it is simply the icon.
 */
@Composable
fun DriverMovingIcon(
    glyph: DriverGlyph, modifier: Modifier = Modifier, size: Dp = 24.dp, tint: Color = LocalContentColor.current, play: Int = 1, times: Int = 2, waitMillis: Long = 320,
) {
    val still = LocalReducedMotion.current
    val t = remember(glyph) { Animatable(if (still || play == 0) 1f else 0f) }
    LaunchedEffect(glyph, play, still) {
        if (still) t.snapTo(1f)
        if (still || play == 0) return@LaunchedEffect
        delay(waitMillis)
        repeat(if (glyph == DriverGlyph.Check) 1 else times) { time ->
            if (time > 0) delay(REST_MILLIS)
            t.snapTo(0f)
            t.animateTo(1f, tween(glyph.millis, easing = LinearEasing))
        }
    }
    DriverGlyphAt(glyph, { t.value }, modifier, size, tint)
}

/** One moment of it. [at] is read while drawing: nothing is recomposed as it moves. */
@Composable
fun DriverGlyphAt(glyph: DriverGlyph, at: () -> Float, modifier: Modifier = Modifier, size: Dp = 24.dp, tint: Color = LocalContentColor.current) {
    Canvas(modifier.size(size).clearAndSetSemantics {}) {
        val t = at()
        scale(this.size.width / 24f, pivot = Offset.Zero) {
            glyph.parts.forEach { p ->
                val pose = p.pose(t)
                val line = if (pose.drawn >= 1f) p.path else Path().also { p.measure.getSegment(0f, p.measure.length * pose.drawn, it, true) }
                withTransform({
                    translate(pose.dx, pose.dy)
                    rotate(pose.turn, pose.pivot)
                }) { drawPath(line, tint, style = Stroke(2f, cap = StrokeCap.Round, join = StrokeJoin.Round)) }
            }
        }
    }
}
