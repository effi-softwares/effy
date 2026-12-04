package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffyShape
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.Constraints
import coil3.compose.AsyncImage
import coil3.decode.DataSource
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import com.effyshopping.customer.mobile.core.theme.LocalEffyDark
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.effyshopping.customer.mobile.core.presentation.EffyBadge
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.LocalInboxCount
import com.effyshopping.customer.mobile.core.presentation.LocalOpenNotifications
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.core.presentation.effyFrame
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.catalog.domain.HomeHeroSlide
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_arrow_right
import com.effyshopping.customer.mobile.resources.lucide_bell
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.resources.lucide_search
import com.effyshopping.mobile.design.EffySpacing
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.painterResource

/*
 * Home's top (2026-12-02, the operator's "editorial poster"; 126 Home hero): the showing slide fills the top of the phone in its
 * own colour - up under the status bar - with big type, its picture (or glyph) large on the right, and the address (or effy.) and
 * the bell over it. Slides are staff's own content (back-office › Home hero), never promotions; the words' colour and the glyph
 * are the server's. Swipe for the next slide; it also turns by itself. The search sits on the poster's bottom edge, half on it and half on the page; as the
 * page scrolls the poster slides away more slowly than the page, so the page reads as rising over it, and a slim bar in the
 * poster's colour - search and the bell - stays at the top.
 */

/** The poster's share of the screen's height, status bar included (operator, 2026-12-02), never outside these bounds. */
private const val PosterScreenShare = 0.6f
private val PosterMin = 460.dp
private val PosterMax = 600.dp

/** The headline's column: narrow, so a short headline breaks into short lines beside the picture. */
private val HeadlineColumn = 206.dp

/** The supporting line may run a little wider; it is drawn over the picture's edge, never under it. */
private val SupportingColumn = 236.dp

/** The picture, large, its middle level with the headline's, a quarter of it past the right edge (operator, 2026-12-02). */
private val PictureSize = 250.dp
private val PictureOverflow = 62.dp

/** The glyph drawn when a slide has no picture: whole, inside the screen. */
private val GlyphSize = 180.dp

/** The headline's sizes, largest first: the first at which its longest word fits [HeadlineColumn] and it takes three lines at most. */
private val HeadlineSizes = listOf(40, 36, 32, 28)

/** The header row on the poster: the address (or effy.) and the bell. */
private val PosterHeader = 64.dp

/**
 * With no slide (none set, or still loading) the poster is a plain band: the address row, then this much room before the search,
 * so the search does not sit on the address.
 */
private val PlainBandRoom = EffySpacing.xxl

/** The search's height; half of it sits on the poster. */
internal val PosterSearchHeight = 54.dp

/** How long each offer stays before the poster turns to the next. */
private const val PosterTurnMillis = 5_000L

/** A slide's colour. */
internal val HomeHeroSlide.groundColor: Color get() = Color(ground.toInt())

private val InkDark: Color get() = EffyRoles.promoInk

/** The status-bar icons the poster needs: light on a dark ground (and on the plain blue header). */
internal fun posterNeedsLightIcons(slide: HomeHeroSlide?): Boolean = slide?.darkInk != true

/**
 * The poster, the first thing in Home's list. [scroll] is how far the list has scrolled past its top: the poster's content moves at
 * a fraction of it, so the page below reads as rising over it.
 */
@Composable
internal fun HomePoster(
    slides: List<HomeHeroSlide>,
    turn: PosterTurnState,
    address: SavedAddress?,
    scroll: () -> Int,
    onSlide: (HomeHeroSlide) -> Unit,
    onAddress: () -> Unit,
) {
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    // It turns by itself - never while a finger is on it, not at all under reduced motion; a swipe restarts the wait.
    if (slides.size > 1 && effyMotionFull() && !turn.dragging) {
        LaunchedEffect(turn.settled) {
            delay(PosterTurnMillis)
            turn.next()
        }
    }
    val current = slides.getOrNull(turn.current)
    val ink = if (current?.darkInk == true) InkDark else Color.White

    Box(
        Modifier.fillMaxWidth()
            .height(if (slides.isEmpty()) statusTop + PosterHeader + PlainBandRoom + PosterSearchHeight / 2 else posterHeight())
            .clipToBounds()
            .background(current?.groundColor ?: EffyRoles.promoBlue),
    ) {
        Box(Modifier.fillMaxSize().graphicsLayer { translationY = scroll() * 0.45f }) {
            if (slides.isNotEmpty()) {
                PosterTurn(
                    turn,
                    slides.size,
                    Modifier.fillMaxSize().semantics {
                        isTraversalGroup = true
                        contentDescription = "Featured, ${slides.size} ${if (slides.size == 1) "slide" else "slides"}"
                    },
                ) { slide -> PosterPage(slides[slide], slide, slides.size, onSlide) }
            }
            PosterHeaderRow(address, ink, onAddress, Modifier.padding(top = statusTop))
        }
    }
}

/** The poster's height, status bar included: [PosterScreenShare] of the screen, within [PosterMin]..[PosterMax]. */
@Composable
internal fun posterHeight(): Dp {
    val screen = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
    return (screen * PosterScreenShare).coerceIn(PosterMin, PosterMax)
}

private val ButtonHeight = 48.dp

/**
 * One slide: its colour edge to edge, its words on the left - centred between the header and the search - and its picture large on
 * the right with its middle level with the headline's, drawn first so the words are always over it.
 */
@Composable
private fun PosterPage(slide: HomeHeroSlide, index: Int, count: Int, onSlide: (HomeHeroSlide) -> Unit) {
    val ground = slide.groundColor
    val ink = if (slide.darkInk) InkDark else Color.White
    val opens = slide.target != null
    val density = LocalDensity.current
    // The headline's middle, from the page's top; the picture waits for it so it never lands somewhere and then jumps.
    var pageTop by remember { mutableStateOf<Float?>(null) }
    var headlineMiddle by remember { mutableStateOf<Float?>(null) }
    Box(
        Modifier.fillMaxSize().background(ground)
            .onGloballyPositioned { pageTop = it.positionInRoot().y }
            .then(if (opens) Modifier.clickable(role = Role.Button, onClickLabel = slide.button ?: slide.headline) { onSlide(slide) } else Modifier),
    ) {
        val middle = pageTop?.let { top -> headlineMiddle?.let { with(density) { (it - top).toDp() } } }
        if (middle != null) {
            val picture = slide.pictureUrl
            if (picture != null) {
                HeroPicture(
                    picture,
                    Modifier.align(Alignment.TopEnd).offset(x = PictureOverflow, y = middle - PictureSize / 2).size(PictureSize),
                )
            } else {
                Box(
                    Modifier.align(Alignment.TopEnd).offset(x = -EffySpacing.lg, y = middle - GlyphSize / 2).size(GlyphSize)
                        .clip(CircleShape).background(ink.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(painterResource(categoryIcon(slide.glyph)), contentDescription = null, tint = ink, modifier = Modifier.size(88.dp))
                }
            }
        }
        val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        Column(
            Modifier.align(Alignment.CenterStart).fillMaxWidth()
                .padding(start = EffySpacing.xl, end = EffySpacing.xl, top = statusTop + PosterHeader, bottom = PosterSearchHeight / 2),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            slide.eyebrow?.let {
                Text(it.uppercase(), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.14.em), color = ink.copy(alpha = 0.9f), maxLines = 1)
            }
            HeroHeadline(
                slide.headline,
                ink,
                Modifier.onGloballyPositioned { headlineMiddle = it.positionInRoot().y + it.size.height / 2f },
            )
            slide.supporting?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyLarge.copy(lineBreak = LineBreak.Paragraph),
                    color = ink.copy(alpha = 0.9f),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = SupportingColumn),
                )
            }
            // The button, and the position dots on the right of its row.
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                slide.button?.let { words ->
                    Row(
                        Modifier.height(ButtonHeight).clip(CircleShape).background(ink).padding(horizontal = 20.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(words, style = MaterialTheme.typography.titleSmall, color = ground, maxLines = 1)
                        Icon(painterResource(Res.drawable.lucide_arrow_right), contentDescription = null, tint = ground, modifier = Modifier.size(16.dp))
                    }
                }
                Spacer(Modifier.weight(1f))
                if (count > 1) PosterDots(count, index, ink)
            }
        }
    }
}

/**
 * The headline: large, and ⚠ never split inside a word - whatever staff write. The size is the largest of [HeadlineSizes] at which
 * its longest word (punctuation included: "Cheese," is one word) fits [HeadlineColumn] and it takes three lines at most. The lines
 * are then evened out by narrowing the column - but never below the longest word, so balancing can never cut one. Measured here,
 * not left to the platform: iOS does not balance lines.
 */
@Composable
private fun HeroHeadline(text: String, ink: Color, modifier: Modifier = Modifier) {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val base = MaterialTheme.typography.displaySmall
    val fit = remember(text, base, density) {
        val column = with(density) { HeadlineColumn.roundToPx() }
        fun style(size: Int) = base.copy(
            fontSize = size.sp, lineHeight = (size + 1).sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.035).em,
            hyphens = Hyphens.None, lineBreak = LineBreak.Heading,
        )
        fun widest(style: TextStyle) = text.split(Regex("\\s+")).filter { it.isNotEmpty() }
            .maxOfOrNull { measurer.measure(it, style, maxLines = 1, softWrap = false).size.width } ?: 0
        fun lines(style: TextStyle, width: Int) = measurer.measure(text, style, constraints = Constraints(maxWidth = width)).lineCount
        val size = HeadlineSizes.firstOrNull { widest(style(it)) <= column && lines(style(it), column) <= 3 } ?: HeadlineSizes.last()
        val chosen = style(size)
        // Never narrower than the longest word: a word wider than its line is the only way text breaks inside a word.
        val floor = minOf(column, widest(chosen) + 1)
        val count = lines(chosen, column)
        var lo = floor
        var hi = column
        if (count > 1) {
            while (lo < hi) {
                val mid = (lo + hi) / 2
                if (lines(chosen, mid) <= count) hi = mid else lo = mid + 1
            }
        }
        chosen to with(density) { (if (count > 1) hi else column).toDp() }
    }
    Text(
        text,
        style = fit.first,
        color = ink,
        maxLines = 3,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier.width(fit.second).semantics { heading() },
    )
}

/**
 * A slide's picture: nothing at all until it has arrived - never a placeholder square - then it fades in while moving 14dp from
 * the right, once. One already in memory (swiping back) is simply there; under reduced motion it appears without moving.
 */
@Composable
private fun HeroPicture(url: String, modifier: Modifier) {
    val full = effyMotionFull()
    val shown = remember(url) { Animatable(0f) }
    var arrived by remember(url) { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(arrived) {
        when (arrived) {
            true -> shown.snapTo(1f)
            false -> if (full) shown.animateTo(1f, tween(280, easing = FastOutSlowInEasing)) else shown.snapTo(1f)
            null -> Unit
        }
    }
    val shift = with(LocalDensity.current) { 14.dp.toPx() }
    AsyncImage(
        model = url,
        contentDescription = null,
        contentScale = ContentScale.Fit,
        // `true` when it came from memory: shown at once.
        onSuccess = { arrived = it.result.dataSource == DataSource.MEMORY_CACHE },
        modifier = modifier.graphicsLayer {
            alpha = shown.value
            translationX = (1f - shown.value) * shift
        },
    )
}

/**
 * The poster's header: where the order goes ("Delivering to" + "Work · 45 Toorak Rd", a tap to change it) - or **effy.** for a
 * guest or a shopper with no saved address - and the bell, in see-through white.
 */
@Composable
private fun PosterHeaderRow(address: SavedAddress?, ink: Color, onAddress: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().height(PosterHeader).padding(horizontal = EffySpacing.lg),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (address != null) {
            Column(
                Modifier.weight(1f).clip(EffyShape.compact).clickable(role = Role.Button, onClickLabel = "Change the delivery address", onClick = onAddress),
            ) {
                Text("Delivering to", style = MaterialTheme.typography.bodySmall, color = ink.copy(alpha = 0.8f))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        posterAddressLine(address),
                        style = MaterialTheme.typography.titleSmall,
                        color = ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    Icon(painterResource(Res.drawable.lucide_chevron_down), contentDescription = null, tint = ink, modifier = Modifier.size(16.dp))
                }
            }
        } else {
            Box(Modifier.weight(1f)) {
                Text(
                    "effy.",
                    style = MaterialTheme.typography.displayMedium.copy(fontSize = 26.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.05).em),  // off the ladder on purpose: the wordmark
                    color = ink,
                    modifier = Modifier.semantics { heading() },
                )
            }
        }
        GlassBell(ink)
    }
}

/** "Work · 45 Toorak Rd": the address's own name (else its suburb), then its first line. */
internal fun posterAddressLine(address: SavedAddress): String =
    listOfNotNull(address.label?.takeIf { it.isNotBlank() } ?: address.city, address.line1.takeIf { it.isNotBlank() }).joinToString(" · ")

/** The bell on the poster: see-through white, the ink's glyph, the unseen count. */
@Composable
internal fun GlassBell(ink: Color, modifier: Modifier = Modifier) {
    val onBell = LocalOpenNotifications.current ?: return
    val count = LocalInboxCount.current
    Box(modifier) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).background(Color.White.copy(alpha = if (ink == Color.White) 0.18f else 0.45f))
                .border(1.dp, ink.copy(alpha = 0.18f), CircleShape)
                .clickable(role = Role.Button, onClick = onBell)
                .semantics { contentDescription = if (count > 0) "Notifications, $count new" else "Notifications" },
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(Res.drawable.lucide_bell), contentDescription = null, tint = ink, modifier = Modifier.size(20.dp))
        }
        EffyBadge(count, modifier = Modifier.align(Alignment.TopEnd))
    }
}

/** Where the poster is among the offers: the current one a bar, in the poster's ink. */
@Composable
private fun PosterDots(count: Int, current: Int, ink: Color, modifier: Modifier = Modifier) {
    Row(
        modifier.semantics { contentDescription = "Offer ${current + 1} of $count" },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(count) { index ->
            val on = index == current
            Box(Modifier.height(6.dp).width(if (on) 18.dp else 6.dp).clip(CircleShape).background(ink.copy(alpha = if (on) 1f else 0.4f)))
        }
    }
}

/**
 * The search on the poster's bottom edge (2026-12-04, the operator's "D"): a floating capsule, half on the poster and half on the
 * page - pulled up by half its height so it straddles the line. No edge, a soft lift; the hint names a real thing to look for and
 * changes by itself ([RotatingSearchHint]); a round blue button at the end says "go". The whole capsule is one button, named
 * "Search": a tap opens the Search tab with the keyboard up. A capsule like "Shop now" and the tab bar - it is an entry, not a
 * field; the Search tab's own field keeps the field shape.
 */
@Composable
internal fun PosterSearch(onSearch: () -> Unit) {
    val dark = LocalEffyDark.current
    Row(
        Modifier
            .pullUp(PosterSearchHeight / 2)
            .padding(horizontal = EffySpacing.lg)
            .fillMaxWidth()
            .height(PosterSearchHeight)
            .dropShadow(CircleShape, SearchLift)
            .dropShadow(CircleShape, SearchContact)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.background)
            // A shadow does not show on the dark page; there the capsule takes the hairline instead.
            .then(if (dark) Modifier.effyFrame(CircleShape) else Modifier)
            .clickable(role = Role.Button, onClickLabel = "Search", onClick = onSearch)
            .clearAndSetSemantics { contentDescription = "Search"; role = Role.Button }
            .padding(start = EffySpacing.lg + EffySpacing.xs, end = SearchGoInset),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Icon(painterResource(Res.drawable.lucide_search), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        RotatingSearchHint(MaterialTheme.typography.bodyLarge, Modifier.weight(1f))
        Box(
            Modifier.size(PosterSearchHeight - SearchGoInset * 2).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(Res.drawable.lucide_arrow_right), contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(20.dp))
        }
    }
}

/** The gap round the blue button inside the capsule. */
private val SearchGoInset = 6.dp

/** Two shadows make the lift: a wide soft one below and a tight one where it meets the page. */
private val SearchLift = Shadow(radius = 18.dp, color = Color.Black, offset = DpOffset(0.dp, 6.dp), alpha = 0.10f)
private val SearchContact = Shadow(radius = 3.dp, color = Color.Black, offset = DpOffset(0.dp, 1.dp), alpha = 0.06f)

/**
 * The bar left at the top once the poster has scrolled away (2026-12-02, the operator's "A"): it belongs to the page, not the
 * offer - the page's own ground, a hairline and the faintest shadow under it, a grey search capsule and a round bell beside
 * it, like the Search tab's field. Fades in and out with [shown].
 */
@Composable
internal fun PosterBar(shown: Boolean, onSearch: () -> Unit) {
    val alpha by animateFloatAsState(if (shown) 1f else 0f, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "posterBar")
    if (alpha == 0f) return
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    Column(
        Modifier.fillMaxWidth().graphicsLayer { this.alpha = alpha }
            .dropShadow(RectangleShape, BarShadow)
            .background(MaterialTheme.colorScheme.background),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(top = statusTop).padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.xs, bottom = EffySpacing.md),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            // The poster search's capsule and hint, quieter: a grey fill, no lift, no button - the bell sits beside it.
            Row(
                Modifier.weight(1f).height(BarControl).clip(CircleShape).background(EffySurface.tint)
                    .clickable(enabled = shown, role = Role.Button, onClickLabel = "Search", onClick = onSearch)
                    .clearAndSetSemantics { contentDescription = "Search"; role = Role.Button }
                    .padding(horizontal = EffySpacing.lg + EffySpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
            ) {
                Icon(painterResource(Res.drawable.lucide_search), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
                if (shown) RotatingSearchHint(MaterialTheme.typography.bodyLarge, Modifier.weight(1f))
            }
            PageBell()
        }
        EffyHairline(inset = false)
    }
}

/** The bar's controls are this tall: the Search tab's field. */
private val BarControl = EffySize.field

private val BarShadow = Shadow(radius = 10.dp, color = Color.Black, offset = DpOffset(0.dp, 2.dp), alpha = 0.04f)

/** The bell on the page's own ground: a grey circle the field's size, the ink's glyph, the unseen count. */
@Composable
private fun PageBell() {
    val onBell = LocalOpenNotifications.current ?: return
    val count = LocalInboxCount.current
    Box {
        Box(
            Modifier.size(BarControl).clip(CircleShape).background(EffySurface.tint)
                .clickable(role = Role.Button, onClick = onBell)
                .semantics { contentDescription = if (count > 0) "Notifications, $count new" else "Notifications" },
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(Res.drawable.lucide_bell), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(22.dp))
        }
        EffyBadge(count, modifier = Modifier.align(Alignment.TopEnd))
    }
}

/** The status bar's height plus the slim bar's: how far the poster can go before the bar takes over. */
@Composable
internal fun posterBarHeight(): Dp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + BarControl + EffySpacing.xs + EffySpacing.md

/** Draws the element [by] higher than it would sit and gives that much height back, so it overlaps what is above it. */
private fun Modifier.pullUp(by: Dp): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    val px = by.roundToPx()
    layout(placeable.width, (placeable.height - px).coerceAtLeast(0)) { placeable.place(0, -px) }
}
