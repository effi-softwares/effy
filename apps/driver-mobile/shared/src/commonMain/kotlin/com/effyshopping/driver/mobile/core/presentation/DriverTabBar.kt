package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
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
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_history
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_user_round

/** A drop that needs the driver back on Today. Read out, as well as coloured. */
enum class DriverTabMark(val words: String) { Due("a drop is due now"), Late("a drop is late") }

/**
 * The tab bar, over the page and not beside it ([LocalBarRoom]): a floating track with a hairline and a barely-there shadow, and a capsule that slides to the tab tapped
 * and opens to show its name. The others are their glyphs alone; a screen reader hears every name. Shown on tab roots only.
 *
 * The capsule is the primary colour and never changes: it says where you are and nothing else. [today] is the one thing said here about
 * the work, as a dot on Today's glyph while another tab is up; a dot on this bar always means "go and look at Today".
 */
@Composable
fun DriverTabBar(selected: DriverTab, onSelect: (DriverTab) -> Unit, modifier: Modifier = Modifier, today: DriverTabMark? = null) {
    val scheme = MaterialTheme.colorScheme
    val still = LocalReducedMotion.current
    val tabs = DriverTab.entries
    Box(modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = TrackTop, bottom = barBottom()), contentAlignment = Alignment.Center) {
        BoxWithConstraints(
            Modifier.widthIn(max = 480.dp).fillMaxWidth().height(TrackHeight)
                .dropShadow(CircleShape, Shadow(radius = 6.dp, color = Color.Black, offset = DpOffset(0.dp, 1.dp), alpha = 0.03f))
                .clip(CircleShape).background(scheme.background).border(1.dp, scheme.outlineVariant, CircleShape).padding(7.dp),
        ) {
            // The current tab is two parts of the track, the others one each.
            val part = maxWidth / (tabs.size + 1)
            val at by animateFloatAsState(
                tabs.indexOf(selected).toFloat(), if (still) snap() else spring(dampingRatio = 0.78f, stiffness = 340f), label = "capsule",
            )
            Box(
                Modifier.width(part * 2).fillMaxHeight().graphicsLayer { translationX = part.toPx() * at }.clip(CircleShape).background(scheme.primary),
            )
            Row(Modifier.fillMaxSize().selectableGroup()) {
                tabs.forEach { tab ->
                    val on = tab == selected
                    val mark = today.takeIf { tab == DriverTab.TODAY && !on }
                    val share by animateFloatAsState(if (on) 2f else 1f, if (still) snap() else spring(dampingRatio = 1f, stiffness = 340f), label = "share")
                    val ink by animateColorAsState(if (on) scheme.onPrimary else scheme.onSurfaceVariant, tween(200), label = "ink")
                    val hop = remember { Animatable(1f) }
                    LaunchedEffect(on) {
                        if (on && !still) {
                            hop.snapTo(0.82f)
                            hop.animateTo(1f, spring(dampingRatio = 0.42f, stiffness = 420f))
                        }
                    }
                    Row(
                        Modifier.weight(share).fillMaxHeight().clip(CircleShape)
                            .selectable(selected = on, role = Role.Tab, interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = { onSelect(tab) })
                            .semantics { contentDescription = mark?.let { "${tab.label}, ${it.words}" } ?: tab.label },
                        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box {
                            DriverIcon(
                                when (tab) {
                                    DriverTab.TODAY -> Res.drawable.lucide_truck
                                    DriverTab.HISTORY -> Res.drawable.lucide_history
                                    DriverTab.ACCOUNT -> Res.drawable.lucide_user_round
                                },
                                size = 26.dp, tint = ink, modifier = Modifier.graphicsLayer { scaleX = hop.value; scaleY = hop.value },
                            )
                            MarkDot(mark, Modifier.align(Alignment.TopEnd).offset(x = 6.dp, y = (-5).dp))
                        }
                        AnimatedVisibility(
                            on,
                            enter = if (still) fadeIn(snap()) else fadeIn(tween(200, delayMillis = 60)) + expandHorizontally(tween(300, easing = DriverArrive)),
                            exit = if (still) fadeOut(snap()) else fadeOut(tween(90)) + shrinkHorizontally(tween(260, easing = DriverArrive)),
                        ) {
                            Text(tab.label, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = ink, maxLines = 1, softWrap = false, modifier = Modifier.padding(start = 10.dp))
                        }
                    }
                }
            }
        }
    }
}

/** The dot, cut out of the glyph by a ring of the bar's own ground. It grows in, and shrinks away with the colour it had. */
@Composable
private fun MarkDot(mark: DriverTabMark?, modifier: Modifier) {
    val still = LocalReducedMotion.current
    var last by remember { mutableStateOf(mark) }
    if (mark != null) last = mark
    val size by animateFloatAsState(if (mark != null) 1f else 0f, if (still) snap() else spring(dampingRatio = 0.6f, stiffness = 420f), label = "dot")
    val colour by animateColorAsState(
        if (last == DriverTabMark.Late) EffyRoles.problemFill else EffyRoles.attention, if (still) snap() else tween(420), label = "dotColour",
    )
    if (size <= 0f) return
    Box(
        modifier.graphicsLayer { scaleX = size; scaleY = size }.size(15.dp).clip(CircleShape).background(MaterialTheme.colorScheme.background)
            .padding(2.5.dp).clip(CircleShape).background(colour),
    )
}

private val TrackHeight = 76.dp
private val TrackTop = 8.dp

/** The whole bar's height: what something laid over the tabs (a snackbar) stays above. */
@Composable
fun driverTabBarHeight(): Dp = TrackTop + TrackHeight + barBottom()

/**
 * How far off the bottom of the phone. Over a home indicator or a gesture line it sits just clear of the line itself, not
 * of the whole area the system reserves for it; over the system's own buttons it stays above them.
 */
@Composable
private fun barBottom(): Dp {
    val inset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    return when {
        inset <= 0.dp -> 12.dp
        inset <= 36.dp -> maxOf(18.dp, inset - 16.dp)
        else -> inset + 8.dp
    }
}
