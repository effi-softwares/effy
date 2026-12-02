package com.effyshopping.customer.mobile.features.catalog.presentation

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import com.effyshopping.customer.mobile.core.presentation.ProductImage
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

/** The poster's height below the status bar. */
private val PosterBody = 390.dp

/** The header row on the poster: the address (or effy.) and the bell. */
private val PosterHeader = 64.dp

/** The search's height; half of it sits on the poster. */
internal val PosterSearchHeight = 60.dp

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
    pager: PagerState,
    address: SavedAddress?,
    scroll: () -> Int,
    onSlide: (HomeHeroSlide) -> Unit,
    onAddress: () -> Unit,
) {
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val dragged by pager.interactionSource.collectIsDraggedAsState()
    // It turns by itself - never while a finger is on it, not at all under reduced motion; a swipe restarts the wait.
    if (slides.size > 1 && effyMotionFull() && !dragged) {
        LaunchedEffect(pager.settledPage) {
            delay(PosterTurnMillis)
            pager.animateScrollToPage((pager.settledPage + 1) % slides.size)
        }
    }
    val current = slides.getOrNull(pager.currentPage)
    val ink = if (current?.darkInk == true) InkDark else Color.White

    Box(
        Modifier.fillMaxWidth()
            .height(statusTop + if (slides.isEmpty()) PosterHeader + PosterSearchHeight / 2 else PosterBody)
            .clipToBounds()
            .background(current?.groundColor ?: EffyRoles.promoBlue),
    ) {
        Box(Modifier.fillMaxSize().graphicsLayer { translationY = scroll() * 0.45f }) {
            if (slides.isNotEmpty()) {
                HorizontalPager(
                    state = pager,
                    modifier = Modifier.fillMaxSize().semantics {
                        isTraversalGroup = true
                        contentDescription = "Featured, ${slides.size} ${if (slides.size == 1) "slide" else "slides"}"
                    },
                ) { page -> PosterPage(slides[page], top = statusTop + PosterHeader, onSlide = onSlide) }
            }
            PosterHeaderRow(address, ink, onAddress, Modifier.padding(top = statusTop))
            if (slides.size > 1) {
                PosterDots(
                    slides.size, pager.currentPage, ink,
                    Modifier.align(Alignment.BottomEnd).padding(end = EffySpacing.xl, bottom = PosterSearchHeight / 2 + EffySpacing.xl),
                )
            }
        }
    }
}

/** One slide: its colour edge to edge, its picture large on the right, and its words at the foot on the left. */
@Composable
private fun PosterPage(slide: HomeHeroSlide, top: Dp, onSlide: (HomeHeroSlide) -> Unit) {
    val ground = slide.groundColor
    val ink = if (slide.darkInk) InkDark else Color.White
    val opens = slide.target != null
    Box(
        Modifier.fillMaxSize().background(ground)
            .then(if (opens) Modifier.clickable(role = Role.Button, onClickLabel = slide.button ?: slide.headline) { onSlide(slide) } else Modifier),
    ) {
        // The slide's picture (a clear background, so it is fitted, never cropped) or its glyph, never under the words.
        Box(
            Modifier.align(Alignment.CenterEnd).padding(top = top).padding(end = EffySpacing.s).size(140.dp),
            contentAlignment = Alignment.Center,
        ) {
            val picture = slide.pictureUrl
            if (picture != null) {
                ProductImage(picture, "", Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
            } else {
                Box(Modifier.size(124.dp).clip(CircleShape).background(ink.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
                    Icon(painterResource(categoryIcon(slide.glyph)), contentDescription = null, tint = ink, modifier = Modifier.size(64.dp))
                }
            }
        }
        Column(
            Modifier.align(Alignment.BottomStart)
                .padding(start = EffySpacing.xl, end = 128.dp, bottom = PosterSearchHeight / 2 + EffySpacing.xl),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
        ) {
            slide.eyebrow?.let {
                Text(it.uppercase(), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.12.em), color = ink.copy(alpha = 0.9f), maxLines = 1)
            }
            Text(
                slide.headline,
                style = MaterialTheme.typography.displaySmall.copy(fontSize = 32.sp, lineHeight = 34.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.03).em),
                color = ink,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(min = 180.dp).semantics { heading() },
            )
            slide.supporting?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = ink.copy(alpha = 0.9f), maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            slide.button?.let { words ->
                Row(
                    Modifier.padding(top = EffySpacing.xs).heightIn(min = 44.dp).clip(CircleShape).background(ink).padding(horizontal = 18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(words, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold), color = ground)
                    Icon(painterResource(Res.drawable.lucide_arrow_right), contentDescription = null, tint = ground, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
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
                Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClickLabel = "Change the delivery address", onClick = onAddress),
            ) {
                Text("Delivering to", style = MaterialTheme.typography.bodySmall, color = ink.copy(alpha = 0.8f))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        posterAddressLine(address),
                        style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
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
                    style = MaterialTheme.typography.displayMedium.copy(fontSize = 26.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.05).em),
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
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(count) { index ->
            val on = index == current
            val width by animateDpAsState(if (on) 18.dp else 6.dp, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "posterDot")
            Box(Modifier.height(6.dp).width(width).clip(CircleShape).background(ink.copy(alpha = if (on) 1f else 0.4f)))
        }
    }
}

/**
 * The search on the poster's bottom edge: half on the poster, half on the page - pulled up by half its height so it straddles the
 * line. White, a hairline edge, the faintest shadow. A tap opens the Search tab with the keyboard up.
 */
@Composable
internal fun PosterSearch(onSearch: () -> Unit) {
    Row(
        Modifier
            .pullUp(PosterSearchHeight / 2)
            .padding(horizontal = EffySpacing.lg)
            .fillMaxWidth()
            .height(PosterSearchHeight)
            .dropShadow(SearchShape, SearchShadow)
            .clip(SearchShape)
            .background(MaterialTheme.colorScheme.background)
            .effyFrame(SearchShape)
            .clickable(role = Role.Button, onClickLabel = "Search", onClick = onSearch)
            .padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Icon(painterResource(Res.drawable.lucide_search), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(22.dp))
        Text(
            "Search groceries and more",
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private val SearchShape = RoundedCornerShape(18.dp)
private val SearchShadow = Shadow(radius = 6.dp, color = Color.Black, offset = DpOffset(0.dp, 2.dp), alpha = 0.05f)

/**
 * The bar left at the top once the poster has scrolled away (2026-12-02, the operator's "A"): it belongs to the page, not the
 * offer - the page's own ground, a hairline and the faintest shadow under it, a 52-tall grey search field and a round bell beside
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
            Row(
                Modifier.weight(1f).height(BarControl).clip(RoundedCornerShape(16.dp)).background(EffySurface.tint)
                    .clickable(enabled = shown, role = Role.Button, onClickLabel = "Search", onClick = onSearch)
                    .padding(horizontal = EffySpacing.lg),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
            ) {
                Icon(painterResource(Res.drawable.lucide_search), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
                Text("Search groceries and more", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            PageBell()
        }
        EffyHairline(inset = false)
    }
}

/** The bar's controls are this tall: a comfortable, Search-tab-sized target. */
private val BarControl = 52.dp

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
