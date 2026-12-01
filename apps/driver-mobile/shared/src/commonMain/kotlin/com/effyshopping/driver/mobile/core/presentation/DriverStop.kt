package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.ui.graphics.Color
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import org.jetbrains.compose.resources.DrawableResource

/** Something said in passing - a wrong PIN, no signal. Words and a glyph on the page, never in a box. */
data class DriverSaid(val text: String, val detail: String? = null, val icon: DrawableResource = Res.drawable.lucide_circle_alert, val problem: Boolean = true)

/** Says [said], arriving and leaving softly; takes no room when there is nothing to say. */
@Composable
fun DriverMessage(said: DriverSaid?, modifier: Modifier = Modifier, centred: Boolean = true) {
    val still = LocalReducedMotion.current
    AnimatedContent(
        said, modifier,
        transitionSpec = {
            val enter = fadeIn(tween(200))
            ((if (still) enter else enter + slideInVertically(tween(260, easing = DriverArrive)) { -it / 4 }) togetherWith fadeOut(tween(90))).using(SizeTransform(clip = false))
        },
        contentAlignment = if (centred) Alignment.TopCenter else Alignment.TopStart, label = "said",
    ) { s ->
        if (s == null) return@AnimatedContent
        val scheme = MaterialTheme.colorScheme
        Column(
            Modifier.then(if (centred) Modifier.fillMaxWidth() else Modifier)
                .semantics(mergeDescendants = true) { liveRegion = if (s.problem) LiveRegionMode.Assertive else LiveRegionMode.Polite },
            horizontalAlignment = if (centred) Alignment.CenterHorizontally else Alignment.Start,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                DriverIcon(s.icon, size = 18.dp, tint = if (s.problem) EffyRoles.problem else scheme.onSurfaceVariant)
                Text(
                    s.text, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = if (s.problem) FontWeight.SemiBold else FontWeight.Normal),
                    color = if (s.problem) EffyRoles.problem else scheme.onSurfaceVariant, modifier = Modifier.weight(1f, fill = false),
                )
            }
            s.detail?.let {
                Text(
                    it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant,
                    textAlign = if (centred) TextAlign.Center else TextAlign.Start, modifier = Modifier.widthIn(max = 320.dp),
                )
            }
        }
    }
}

enum class DriverHeroTone { Quiet, Info, Done, Problem }

/** The one picture on a screen that stops the driver: a glyph in a soft circle that arrives with a little spring. */
@Composable
fun DriverHero(icon: DrawableResource, tone: DriverHeroTone = DriverHeroTone.Quiet, size: Dp = 96.dp, waiting: Boolean = false) =
    HeroCircle(tone, size, waiting) { ink -> DriverIcon(icon, size = size * 0.4f, tint = ink) }

/** The same, with a glyph that does what it means. */
@Composable
fun DriverHero(glyph: DriverGlyph, tone: DriverHeroTone = DriverHeroTone.Quiet, size: Dp = 96.dp) =
    HeroCircle(tone, size, waiting = false) { ink -> DriverMovingIcon(glyph, size = size * 0.4f, tint = ink, waitMillis = 450) }

@Composable
private fun HeroCircle(tone: DriverHeroTone, size: Dp, waiting: Boolean, picture: @Composable (Color) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val (ground, ink) = when (tone) {
        DriverHeroTone.Quiet -> scheme.surfaceVariant to scheme.onBackground
        DriverHeroTone.Info -> EffyRoles.primaryMuted to EffyRoles.link
        DriverHeroTone.Done -> EffyRoles.brandFill to EffyRoles.brandForeground
        DriverHeroTone.Problem -> EffyRoles.problemMuted to EffyRoles.problem
    }
    val still = LocalReducedMotion.current
    val pop = remember { Animatable(if (still) 1f else 0.7f) }
    LaunchedEffect(Unit) { if (!still) pop.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessMediumLow)) }
    Box(Modifier.size(size + 32.dp).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        // Waiting on something outside the app: a ring that spreads and fades.
        if (waiting && !still) {
            val spread by rememberInfiniteTransition(label = "waiting").animateFloat(0f, 1f, infiniteRepeatable(tween(1800), RepeatMode.Restart), label = "spread")
            Box(
                Modifier.size(size).graphicsLayer {
                    val s = 1f + spread * 0.32f
                    scaleX = s; scaleY = s; alpha = (1f - spread) * 0.6f
                }.clip(CircleShape).background(ground),
            )
        }
        Box(
            Modifier.size(size).graphicsLayer { scaleX = pop.value; scaleY = pop.value }.clip(CircleShape).background(ground),
            contentAlignment = Alignment.Center,
        ) { picture(ink) }
    }
}

/** Done: the green circle springs in and its tick is drawn. */
@Composable
fun DriverDoneHero(size: Dp = 96.dp) {
    val still = LocalReducedMotion.current
    val pop = remember { Animatable(if (still) 1f else 0f) }
    val drawn = remember { Animatable(if (still) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (still) return@LaunchedEffect
        pop.animateTo(1f, spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow))
    }
    LaunchedEffect(Unit) { if (!still) drawn.animateTo(1f, tween(380, delayMillis = 220, easing = DriverArrive)) }
    val ink = EffyRoles.brandForeground
    Box(
        Modifier.size(size).graphicsLayer { scaleX = pop.value; scaleY = pop.value }.clip(CircleShape).background(EffyRoles.brandFill).clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(size * 0.46f)) {
            val tick = Path().apply {
                moveTo(this@Canvas.size.width * 0.08f, this@Canvas.size.height * 0.54f)
                lineTo(this@Canvas.size.width * 0.38f, this@Canvas.size.height * 0.82f)
                lineTo(this@Canvas.size.width * 0.94f, this@Canvas.size.height * 0.2f)
            }
            val measure = PathMeasure().apply { setPath(tick, false) }
            val part = Path()
            measure.getSegment(0f, measure.length * drawn.value, part, true)
            drawPath(part, ink, style = Stroke(5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

/** How much is left, as a ring around [content]. [left] is 1 (all of it) to 0. */
@Composable
fun DriverCountdownRing(left: Float, size: Dp = 112.dp, content: @Composable () -> Unit) {
    val track = MaterialTheme.colorScheme.surfaceVariant
    val ink = EffyRoles.link
    Box(Modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val w = 5.dp.toPx()
            val inset = Offset(w / 2, w / 2)
            val box = androidx.compose.ui.geometry.Size(this.size.width - w, this.size.height - w)
            drawArc(track, 0f, 360f, false, inset, box, style = Stroke(w))
            drawArc(ink, -90f, 360f * left.coerceIn(0f, 1f), false, inset, box, style = Stroke(w, cap = StrokeCap.Round))
        }
        content()
    }
}

/**
 * A screen that stops the driver and says why: one picture, a title, a sentence, and the ways on at the thumb. Centred
 * in what room there is; scrolls with large text. [top] is the bar's content.
 */
@Composable
fun DriverStop(
    title: String,
    text: String?,
    modifier: Modifier = Modifier,
    /** Inside a screen that has its own bar and insets. */
    bare: Boolean = false,
    top: (@Composable () -> Unit)? = null,
    hero: @Composable () -> Unit,
    more: (@Composable ColumnScope.() -> Unit)? = null,
    actions: @Composable ColumnScope.() -> Unit,
) {
    Column(if (bare) modifier.fillMaxWidth() else modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        if (!bare) Box(Modifier.fillMaxWidth().heightIn(min = 56.dp)) { top?.invoke() }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = maxHeight).padding(horizontal = 28.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
            ) {
                hero()
                Text(
                    title, fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.4).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 12.dp).driverEnter(1).semantics { heading() },
                )
                text?.let {
                    Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 360.dp).driverEnter(2))
                }
                more?.let { Column(Modifier.fillMaxWidth().padding(top = 12.dp).driverEnter(3), content = it) }
            }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp), content = actions)
    }
}

/** A line in a plain list: a glyph and what it is, a hairline beneath all but the last. */
@Composable
fun DriverPlainLine(text: String, icon: DrawableResource, last: Boolean, problem: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        DriverIcon(icon, size = 20.dp, tint = if (problem) EffyRoles.problem else MaterialTheme.colorScheme.onSurfaceVariant)
        Text(text, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
    }
    if (!last) HorizontalDivider(Modifier.padding(start = 34.dp), color = MaterialTheme.colorScheme.outlineVariant)
}
