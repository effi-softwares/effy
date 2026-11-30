package com.effyshopping.driver.mobile.features.today.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverArrive
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.theme.EffyRoles

/** The large faint drawing in the top of Today's block: the state again, for whoever only glances. Lucide's own lines, thinner. */
enum class HomeArt(internal val lines: List<String>) {
    Truck(listOf("M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2", "M15 18H9", "M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14", "M15,18a2,2 0 1,0 4,0a2,2 0 1,0 -4,0", "M5,18a2,2 0 1,0 4,0a2,2 0 1,0 -4,0")),
    Power(listOf("M12 2v10", "M18.4 6.6a9 9 0 1 1-12.77.04")),
    Way(listOf("M3,11L22,2L13,21L11,13L3,11z")),
    Clock(listOf("M2,12a10,10 0 1,0 20,0a10,10 0 1,0 -20,0", "M12,6L12,12L16,14")),
    Tick(listOf("M2,12a10,10 0 1,0 20,0a10,10 0 1,0 -20,0", "m9 12 2 2 4-4")),
    Shop(listOf("m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7", "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8", "M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4", "M2 7h20", "M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7")),
    Hub(listOf("M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z", "M6 18h12", "M6 14h12", "M6,10h12v12h-12z")),
    Package(listOf("M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z", "M12 22V12", "m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7", "m7.5 4.27 9 5.15")),
    Wrench(listOf("M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z")),
    ;

    internal val path: Path by lazy { Path().apply { lines.forEach { addPath(PathParser().parsePathString(it).toPath()) } } }
}

/**
 * Comes in when the state changes and stays still: this screen is open all day, and something always moving on it would be
 * paid for in battery. Not when the screen itself arrives - then the screen is what moves.
 */
@Composable
internal fun HomeArtView(art: HomeArt, modifier: Modifier = Modifier) {
    val still = LocalReducedMotion.current
    val first = remember { art }
    val shown = remember(art) { Animatable(if (still || art == first) 1f else 0f) }
    LaunchedEffect(art) { shown.animateTo(1f, tween(900, easing = DriverArrive)) }
    val ink = EffyRoles.blockInk
    Canvas(
        modifier.clearAndSetSemantics {}.graphicsLayer {
            alpha = 0.14f * shown.value
            translationX = (1f - shown.value) * 48.dp.toPx()
        },
    ) {
        scale(this.size.width / 24f, pivot = androidx.compose.ui.geometry.Offset.Zero) {
            drawPath(art.path, ink, style = Stroke(1f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}
