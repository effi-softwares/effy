package com.effyshopping.customer.mobile.app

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
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyBadge
import com.effyshopping.customer.mobile.core.presentation.effyBump
import com.effyshopping.customer.mobile.core.presentation.effyFrame
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_house
import com.effyshopping.customer.mobile.resources.lucide_package
import com.effyshopping.customer.mobile.resources.lucide_search
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.customer.mobile.resources.lucide_user_round
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/** One tab's glyph (Tab bar board). Orders is no longer a tab but keeps its glyph for the Account shortcut and the rail. */
internal fun tabIcon(tab: CustomerNavKey): DrawableResource = when (tab) {
    CustomerNavKey.Home -> Res.drawable.lucide_house
    CustomerNavKey.Search -> Res.drawable.lucide_search
    CustomerNavKey.Cart -> Res.drawable.lucide_shopping_cart
    CustomerNavKey.Orders -> Res.drawable.lucide_package
    CustomerNavKey.Account -> Res.drawable.lucide_user_round
    else -> error("$tab is not a tab root")
}

/**
 * The tab bar: Home · Search · Cart · Account - the driver app's bar (`DriverTabBar`), at its size. A floating track with
 * a hairline and a barely-there shadow, and a capsule that slides to the tab tapped and opens to show its name; the
 * others are their glyphs alone, and a screen reader hears every name. Four tabs, not five, so the open capsule has room
 * for "Account" on a 320dp phone: Orders lives in Account (its shortcut), and every way to an order opens it there.
 *
 * The capsule is the primary colour and says where you are. The cart carries its count, which bumps on add.
 * Hidden on pages opened on top. It sits in the navigation layout's bar slot, reaching down to just clear of the
 * phone's home indicator or gesture line ([barBottom]) - the shell leaves the bottom inset to it.
 */
@Composable
internal fun EffyTabBar(
    tabs: List<CustomerNavKey>,
    selected: CustomerNavKey,
    cartCount: Int,
    label: (CustomerNavKey) -> String,
    onSelect: (CustomerNavKey) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val full = effyMotionFull()
    // A fixed height, never "fill". The navigation layout measures the bar with the whole screen
    // as its maximum, so anything that fills (fillMaxHeight, an unbounded BoxWithConstraints)
    // becomes a full-screen tab bar with the page squeezed out - the first 087 build did exactly that.
    // Everything that fills below lives inside the fixed-height track.
    Box(
        Modifier.fillMaxWidth().background(scheme.background).padding(start = 16.dp, end = 16.dp, top = TrackTop, bottom = barBottom()),
        contentAlignment = Alignment.Center,
    ) {
        BoxWithConstraints(
            Modifier.widthIn(max = 480.dp).fillMaxWidth().height(TrackHeight)
                .dropShadow(CircleShape, Shadow(radius = 6.dp, color = Color.Black, offset = DpOffset(0.dp, 1.dp), alpha = 0.03f))
                .clip(CircleShape).background(scheme.background).effyFrame(CircleShape).padding(7.dp),
        ) {
            // The current tab is two parts of the track, the others one each.
            val part = maxWidth / (tabs.size + 1)
            // On the narrowest phones the open capsule's name steps down a size so "Account" still fits.
            val labelSize = if (part < 60.dp) 16.sp else 18.sp
            val at by animateFloatAsState(
                tabs.indexOf(selected).coerceAtLeast(0).toFloat(),
                if (full) spring(dampingRatio = 0.78f, stiffness = 340f) else snap(),
                label = "capsule",
            )
            Box(
                Modifier.width(part * 2).fillMaxHeight().graphicsLayer { translationX = part.toPx() * at }
                    .clip(CircleShape).background(scheme.primary),
            )
            Row(Modifier.fillMaxSize().selectableGroup()) {
                tabs.forEach { tab ->
                    val on = tab == selected
                    val badge = if (tab == CustomerNavKey.Cart) cartCount else 0
                    val name = label(tab)
                    val share by animateFloatAsState(if (on) 2f else 1f, if (full) spring(dampingRatio = 1f, stiffness = 340f) else snap(), label = "share")
                    val ink by animateColorAsState(if (on) scheme.onPrimary else scheme.onSurfaceVariant, tween(if (full) 200 else 0), label = "ink")
                    // The hop: the glyph dips and springs back as its tab is chosen.
                    val hop = remember { Animatable(1f) }
                    LaunchedEffect(on) {
                        if (on && full) {
                            hop.snapTo(0.82f)
                            hop.animateTo(1f, spring(dampingRatio = 0.42f, stiffness = 420f))
                        }
                    }
                    Row(
                        Modifier.weight(share).fillMaxHeight().clip(CircleShape)
                            .selectable(selected = on, role = Role.Tab, interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = { onSelect(tab) })
                            .semantics {
                                contentDescription = if (badge > 0) "$name, $badge ${if (badge == 1) "item" else "items"}" else name
                            },
                        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box {
                            Icon(
                                painterResource(tabIcon(tab)), contentDescription = null, tint = ink,
                                modifier = Modifier.size(26.dp).graphicsLayer { scaleX = hop.value; scaleY = hop.value },
                            )
                            if (badge > 0) {
                                EffyBadge(badge, Modifier.align(Alignment.TopStart).offset(x = 14.dp, y = (-8).dp).effyBump(badge))
                            }
                        }
                        AnimatedVisibility(
                            on,
                            enter = if (full) fadeIn(tween(200, delayMillis = 60)) + expandHorizontally(tween(300, easing = Arrive)) else fadeIn(snap()),
                            exit = if (full) fadeOut(tween(90)) + shrinkHorizontally(tween(260, easing = Arrive)) else fadeOut(snap()),
                        ) {
                            Text(
                                name, fontSize = labelSize, fontWeight = FontWeight.SemiBold, color = ink, maxLines = 1, softWrap = false,
                                modifier = Modifier.padding(start = 10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The driver app's arrival curve (`DriverArrive`): quick out, long settle. */
private val Arrive = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)

private val TrackHeight = 76.dp
private val TrackTop = 8.dp

/** The whole bar's height: what something laid over the tabs (a snackbar) stays above. */
@Composable
internal fun customerTabBarHeight(): Dp = TrackTop + TrackHeight + barBottom()

/**
 * How far off the bottom of the phone (the driver app's rule). Over a home indicator or a gesture line it sits just
 * clear of the line itself, not of the whole area the system reserves for it; over the system's own buttons it stays
 * above them. With the keyboard up the shell has already lifted everything above it, so the bar keeps a small gap.
 */
@Composable
private fun barBottom(): Dp {
    val density = LocalDensity.current
    if (WindowInsets.ime.getBottom(density) > 0) return 8.dp
    val inset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    return when {
        inset <= 0.dp -> 12.dp
        inset <= 36.dp -> maxOf(18.dp, inset - 16.dp)
        else -> inset + 8.dp
    }
}
