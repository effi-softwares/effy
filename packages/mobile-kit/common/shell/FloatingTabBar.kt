package com.effyshopping.mobile.kit.shell

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The tab bar both apps float over their tabs' pages (the driver app's, 2026-12-01; the customer app's since): a rounded track
 * with a hairline and a soft shadow, and a capsule in the primary colour that springs to the tab tapped and opens to show its
 * name. The others are their glyphs alone; a screen reader hears every name ([description]). It is drawn OVER the page, which
 * runs to the bottom of the phone and leaves room for it at the end of its scroll ([floatingTabBarHeight]).
 *
 * Each app gives only what is its own: the [icon] of a tab in the ink it is handed, a [mark] on a tab's glyph (the driver's
 * "a drop is due" dot, the customer's cart count), and [still] - its reduced-motion setting.
 */
@Composable
fun FloatingTabBar(
    count: Int,
    selected: Int,
    onSelect: (Int) -> Unit,
    label: (Int) -> String,
    still: Boolean,
    icon: @Composable (index: Int, tint: Color, modifier: Modifier) -> Unit,
    modifier: Modifier = Modifier,
    description: (Int) -> String = label,
    mark: @Composable BoxScope.(index: Int, selected: Boolean) -> Unit = { _, _ -> },
) {
    val scheme = MaterialTheme.colorScheme
    Box(modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = FloatingTabBarSize.trackTop, bottom = floatingBarBottom()), contentAlignment = Alignment.Center) {
        BoxWithConstraints(
            Modifier.widthIn(max = 480.dp).fillMaxWidth().height(FloatingTabBarSize.track)
                .dropShadow(CircleShape, FloatingTabBarShadow)
                .clip(CircleShape).background(scheme.background).border(1.dp, scheme.outlineVariant, CircleShape).padding(7.dp),
        ) {
            // The current tab is two parts of the track, the others one each.
            val part = maxWidth / (count + 1)
            // On the narrowest phones the open capsule's name steps down a size, so the longest still fits.
            val labelSize = if (part < 60.dp) 16.sp else 18.sp
            val at by animateFloatAsState(selected.toFloat(), if (still) snap() else spring(dampingRatio = 0.78f, stiffness = 340f), label = "capsule")
            Box(Modifier.width(part * 2).fillMaxHeight().graphicsLayer { translationX = part.toPx() * at }.clip(CircleShape).background(scheme.primary))
            Row(Modifier.fillMaxSize().selectableGroup()) {
                for (index in 0 until count) {
                    val on = index == selected
                    val share by animateFloatAsState(if (on) 2f else 1f, if (still) snap() else spring(dampingRatio = 1f, stiffness = 340f), label = "share")
                    val ink by animateColorAsState(if (on) scheme.onPrimary else scheme.onSurfaceVariant, tween(if (still) 0 else 200), label = "ink")
                    // The hop: the glyph dips and springs back as its tab is chosen.
                    val hop = remember { Animatable(1f) }
                    LaunchedEffect(on) {
                        if (on && !still) {
                            hop.snapTo(0.82f)
                            hop.animateTo(1f, spring(dampingRatio = 0.42f, stiffness = 420f))
                        }
                    }
                    Row(
                        Modifier.weight(share).fillMaxHeight().clip(CircleShape)
                            .selectable(selected = on, role = Role.Tab, interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = { onSelect(index) })
                            .semantics { contentDescription = description(index) },
                        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box {
                            icon(index, ink, Modifier.graphicsLayer { scaleX = hop.value; scaleY = hop.value })
                            mark(index, on)
                        }
                        AnimatedVisibility(
                            on,
                            enter = if (still) fadeIn(snap()) else fadeIn(tween(200, delayMillis = 60)) + expandHorizontally(tween(300, easing = Arrive)),
                            exit = if (still) fadeOut(snap()) else fadeOut(tween(90)) + shrinkHorizontally(tween(260, easing = Arrive)),
                        ) {
                            Text(
                                label(index), fontSize = labelSize, fontWeight = FontWeight.SemiBold, color = ink, maxLines = 1, softWrap = false,
                                modifier = Modifier.padding(start = 10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The bar's measures. The glyph a tab draws is [icon] across. */
object FloatingTabBarSize {
    val track: Dp = 76.dp
    val trackTop: Dp = 8.dp
    val icon: Dp = 26.dp
}

/** The bar's shadow: soft, just enough to lift it off the page (raised a touch from the first, 2026-12-01). */
val FloatingTabBarShadow: Shadow = Shadow(radius = 10.dp, color = Color.Black, offset = DpOffset(0.dp, 2.dp), alpha = 0.06f)

/** The whole bar's height: the room a tab's page leaves at the end of its scroll, and what a snackbar stays above. */
@Composable
fun floatingTabBarHeight(): Dp = FloatingTabBarSize.trackTop + FloatingTabBarSize.track + floatingBarBottom()

/**
 * How far off the bottom of the phone. Over a home indicator or a gesture line it sits just clear of the line itself, not of
 * the whole area the system reserves for it; over the system's own buttons it stays above them.
 */
@Composable
private fun floatingBarBottom(): Dp {
    val inset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    return when {
        inset <= 0.dp -> 12.dp
        inset <= 36.dp -> maxOf(18.dp, inset - 16.dp)
        else -> inset + 8.dp
    }
}

/** The arrival curve: quick out, long settle. */
private val Arrive = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)
