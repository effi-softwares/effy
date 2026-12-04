package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.layout.Spacer
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.unit.sp
import com.effyshopping.customer.mobile.core.nav.LocalNavBack
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_bell
import com.effyshopping.customer.mobile.resources.lucide_chevron_left
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.sheetBottomPadding
import org.jetbrains.compose.resources.painterResource

/**
 * The app's frame: no dark ribbon above the header (the status-bar area is the page's white), no border
 * under any header, and a header holds only the title or wordmark, Back, the notifications bell and - on a pushed
 * page - at most two of the page's own icons (`actions`; 123). The cart is in the tab bar.
 */

/** Opens Notifications from any header. Provided once by the shell, so screens never wire it. */
val LocalOpenNotifications = androidx.compose.runtime.compositionLocalOf<(() -> Unit)?> { null }

/**
 * The room the floating tab bar takes at the bottom of a tab's own page (the driver app's `LocalBarRoom`); none on a page
 * opened on top, or while the bar is away. A tab's page runs under the bar to the bottom of the phone and ends its scroll with
 * this much, so its last line can be brought clear of the bar. The kit's page parts ([EffyPageContent], [EffyPinnedBar],
 * [EffyEmptyState]) leave it by themselves; a page with its own list adds it to the list's bottom padding.
 */
val LocalBarRoom = androidx.compose.runtime.compositionLocalOf { 0.dp }

/** How many notifications the shopper has not seen (110): the number on the bell. Provided once by the shell. */
val LocalInboxCount = androidx.compose.runtime.compositionLocalOf { 0 }

/** The bell, with the unseen count on it when there is one ("Notifications, 3 new" to a screen reader). */
@Composable
private fun EffyBell(onBell: () -> Unit, modifier: Modifier = Modifier, iconSize: androidx.compose.ui.unit.Dp = 22.dp) {
    val count = LocalInboxCount.current
    Box(modifier) {
        EffyIconButton(
            Res.drawable.lucide_bell,
            contentDescription = if (count > 0) "Notifications, $count new" else "Notifications",
            onClick = onBell,
            iconSize = iconSize,
        )
        EffyBadge(count, modifier = Modifier.align(Alignment.TopEnd).padding(top = 4.dp, end = 2.dp))
    }
}

/** Is this an iOS build? Provided by the shell (iOS says "‹ Back"; Android shows the arrow only). */
val LocalIsIos = androidx.compose.runtime.staticCompositionLocalOf { false }

/**
 * Drives the large title's collapse from the page's scroll - connect [connection] with
 * `Modifier.nestedScroll(...)` on the scrolling content. 0 = expanded, 1 = collapsed, over 52dp.
 */
@Stable
class EffyCollapseState internal constructor(private val rangePx: Float) {
    private var offsetPx by mutableFloatStateOf(0f)

    /** 0 expanded … 1 collapsed. */
    val fraction: Float get() = if (rangePx <= 0f) 0f else (-offsetPx / rangePx).coerceIn(0f, 1f)

    val connection: NestedScrollConnection = object : NestedScrollConnection {
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            offsetPx = (offsetPx + consumed.y).coerceIn(-rangePx, 0f)
            // Pulled past the top: the page is at its start, so the title is fully large again.
            if (available.y > 0f) offsetPx = 0f
            return Offset.Zero
        }
    }
}

/** A collapse state for one page. */
@Composable
fun rememberEffyCollapse(): EffyCollapseState {
    val range = with(LocalDensity.current) { 52.dp.toPx() }
    return remember(range) { EffyCollapseState(range) }
}

/**
 * A tab root's header - the large bold title (or the "effy." wordmark on Home) on the left, the bell
 * on the right, and an optional search field below (App bar board, back=false). As the page scrolls it
 * collapses into a compact centred 17sp title, the way an iOS large title does; the search field stays.
 */
@Composable
fun EffyLargeTitleBar(
    title: String,
    modifier: Modifier = Modifier,
    wordmark: Boolean = false,
    collapse: EffyCollapseState? = null,
    showBell: Boolean = true,
    search: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val f = collapse?.fraction ?: 0f
    val onBell = LocalOpenNotifications.current
    Column(modifier = modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(lerp(EffySize.largeTitleBar, EffySize.pushedBar, f))
                .padding(start = EffySpacing.lg, end = EffySpacing.s),
        ) {
            // The large title (fades and shrinks away as the page scrolls).
            Box(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(end = 56.dp)
                    .graphicsLayer {
                        alpha = 1f - f
                        val s = 1f - 0.25f * f
                        scaleX = s; scaleY = s
                        transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0f, 0.5f)
                    },
            ) {
                if (wordmark) EffyWordmark(size = 34.sp)
                else Text(
                    title,
                    style = MaterialTheme.typography.displayMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
            }
            // The compact title (appears as the large one goes).
            if (f > 0.01f) {
                Text(
                    if (wordmark) "Effy" else title,
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.align(Alignment.Center).graphicsLayer { alpha = f },
                )
            }
            if (showBell && onBell != null) {
                EffyBell(onBell, iconSize = 26.dp, modifier = Modifier.align(Alignment.CenterEnd))
            }
        }
        if (search != null) {
            Column(modifier = Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.md, bottom = EffySpacing.xs)) { search() }
        }
    }
}

/**
 * A pushed page's header - "‹ Back" in blue on the left (the arrow alone on Android), the title centred
 * in 17sp, the bell optional on the right (App bar board, back=true). No border.
 *
 * [onBack] defaults to the navigator ([LocalNavBack]): present on a pushed page, absent at a tab root.
 */
@Composable
fun EffyAppBar(
    title: String,
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = LocalNavBack.current,
    showBell: Boolean = false,
    /** The page's own icons, at the end: at most two, so a centred title keeps its room. */
    actions: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null,
    /** A page with a coloured top (Effy points) gives the bar its ground and the colour of its words. */
    ground: Color = MaterialTheme.colorScheme.background,
    ink: Color? = null,
) {
    val onBell = LocalOpenNotifications.current
    Box(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = EffySize.pushedBar)
            .background(ground)
            .padding(horizontal = EffySpacing.xs),
    ) {
        Box(modifier = Modifier.align(Alignment.CenterStart)) { EffyBackArrow(onBack = onBack, tint = ink ?: MaterialTheme.colorScheme.primary) }
        Text(
            title,
            modifier = Modifier.align(Alignment.Center).padding(horizontal = 96.dp).semantics { heading() },
            style = MaterialTheme.typography.titleMedium,
            color = ink ?: Color.Unspecified,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (showBell && onBell != null) {
            EffyBell(onBell, modifier = Modifier.align(Alignment.CenterEnd))
        } else if (actions != null) {
            Row(modifier = Modifier.align(Alignment.CenterEnd), content = actions)
        }
    }
}

/**
 * Back on its own - "‹ Back" in blue on iOS, the chevron alone on Android - in a 48dp target. The box
 * keeps its width even when there is nothing to go back to, so a centred title never shifts.
 */
@Composable
fun EffyBackArrow(
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = LocalNavBack.current,
    tint: Color = MaterialTheme.colorScheme.primary,
) {
    val ios = LocalIsIos.current
    val interactions = remember { MutableInteractionSource() }
    Box(modifier = modifier.heightIn(min = EffySize.target).widthIn(min = EffySize.target), contentAlignment = Alignment.CenterStart) {
        if (onBack != null) {
            Row(
                modifier = Modifier
                    .heightIn(min = EffySize.target)
                    .effyPress(interactions, 0.95f)
                    .clip(MaterialTheme.shapes.small)
                    .clickable(interactionSource = interactions, indication = null, role = Role.Button, onClickLabel = "Back", onClick = onBack)
                    .padding(end = if (ios) EffySpacing.s else 0.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    painterResource(Res.drawable.lucide_chevron_left),
                    contentDescription = "Back",
                    tint = tint,
                    modifier = Modifier.size(if (ios) 30.dp else 26.dp).padding(start = if (ios) 0.dp else 4.dp),
                )
                if (ios) {
                    Text("Back", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Normal), color = tint)
                }
            }
        }
    }
}

/**
 * The pinned action bar: the primary action stays on screen while the page scrolls. A floating layer (top
 * hairline, soft shadow, white, 16dp gutter) that slides up on first appearance (instant under reduced
 * motion).
 *
 * Its ground runs to the bottom of the phone and its buttons sit where a sheet's do (`sheetBottomPadding`): just clear of the
 * home indicator or gesture line, above any system buttons, 12dp above the keyboard. On a page the shell already holds clear of
 * the bottom that inset is spent, and the same rule leaves the plain 12dp. On a tab's own page the floating tab bar lies over the
 * bottom of this bar instead: its ground runs on under the tab bar, its actions stay above it ([LocalBarRoom]).
 */
@Composable
fun EffyPinnedBar(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    var shown by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(Unit) { shown = true }
    val full = effyMotionFull()
    AnimatedVisibility(
        visible = shown || !full,
        enter = slideInVertically(tween(EffyStorefrontMotion.StandardMillis)) { it } + fadeIn(tween(EffyStorefrontMotion.StandardMillis)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .shadow(8.dp, ambientColor = androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.06f), spotColor = androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.06f))
                .background(MaterialTheme.colorScheme.background),
        ) {
            EffyHairline(inset = false)
            val barRoom = LocalBarRoom.current
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .then(if (barRoom > 0.dp) Modifier.padding(bottom = EffySpacing.md) else Modifier.sheetBottomPadding())
                    .padding(start = EffySize.gutter, end = EffySize.gutter, top = EffySpacing.md),
                verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
                content = content,
            )
            Spacer(Modifier.height(barRoom))
        }
    }
}

/**
 * The wordmark - "effy" in Geist Bold with its full stop in Effy green (the web's `BrandMark`). Type,
 * not an image, so it scales with the text around it. On a coloured ground (the sign-in welcome's blue) the word takes
 * that ground's ink and the stop a green that reads on it.
 */
@Composable
fun EffyWordmark(
    modifier: Modifier = Modifier,
    size: TextUnit = 26.sp,
    color: Color = MaterialTheme.colorScheme.onSurface,
    dotColor: Color = EffyRoles.brand,
) {
    Text(
        buildAnnotatedString {
            append("effy")
            withStyle(SpanStyle(color = dotColor)) { append(".") }
        },
        modifier = modifier.semantics { heading() },
        style = MaterialTheme.typography.displayMedium.copy(fontSize = size, lineHeight = size * 1.15f, fontWeight = FontWeight.Bold, letterSpacing = (-0.05).em),
        color = color,
    )
}

/** A spacer the width of a 48dp target, for symmetric rows. */
@Composable
fun EffyTargetSpacer() {
    Box(Modifier.width(EffySize.target))
}

/**
 * The right header for a screen that can be both a tab root and a pushed page (Search / Results,
 * Orders from Account): the large title at a root, "‹ Back" + centred title when pushed. Decided by
 * the navigator ([LocalNavBack]), never by the screen.
 */
@Composable
fun EffyScreenHeader(
    title: String,
    modifier: Modifier = Modifier,
    collapse: EffyCollapseState? = null,
    search: (@Composable ColumnScope.() -> Unit)? = null,
) {
    if (LocalNavBack.current == null) {
        EffyLargeTitleBar(title, modifier = modifier, collapse = collapse, search = search)
    } else {
        if (search == null) {
            EffyAppBar(title, modifier = modifier)
        } else {
            // Pushed with a search field (2026-12-02): the back arrow and the field share one bar, and the field's placeholder
            // says where the shopper is ("Search in Dairy & eggs") - no second row for a title, so the list starts higher.
            Row(
                modifier = modifier.fillMaxWidth().heightIn(min = EffySize.pushedBar).padding(start = EffySpacing.xs, end = EffySpacing.lg, top = EffySpacing.xs, bottom = EffySpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                EffyBackArrow()
                Column(Modifier.weight(1f)) { search() }
            }
        }
    }
}
