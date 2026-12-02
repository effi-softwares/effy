package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.resources.lucide_truck
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.core.presentation.EffyOfferCard
import com.effyshopping.customer.mobile.core.presentation.EffyHeroBanner
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.ui.input.nestedscroll.nestedScroll
import com.effyshopping.customer.mobile.resources.lucide_shopping_basket
import com.effyshopping.customer.mobile.features.cart.presentation.rememberTileCart
import com.effyshopping.customer.mobile.features.cart.presentation.TileCart
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.EffyCollapseState
import com.effyshopping.customer.mobile.core.presentation.rememberEffyCollapse
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffySearchField
import com.effyshopping.customer.mobile.core.presentation.EffyLargeTitleBar
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import com.effyshopping.customer.mobile.core.presentation.EffySize
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.DisplaySize
import com.effyshopping.customer.mobile.core.presentation.EffyCategoryShortcut
import com.effyshopping.customer.mobile.core.presentation.EffyDisplay
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyHomeSkeleton
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffyPromoBanner
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.customer.mobile.core.presentation.EffyRailTile
import com.effyshopping.customer.mobile.core.presentation.EffySectionHeader
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.HomeSectionGap
import com.effyshopping.customer.mobile.core.presentation.RailItemGap
import com.effyshopping.customer.mobile.core.presentation.railTileWidthFraction
import com.effyshopping.customer.mobile.features.catalog.domain.Banner
import com.effyshopping.customer.mobile.features.catalog.domain.PromoSkinRules
import com.effyshopping.customer.mobile.features.catalog.domain.Rail
import com.effyshopping.customer.mobile.features.saved.presentation.SavedTileMessages
import com.effyshopping.customer.mobile.features.saved.presentation.SavedTiles
import com.effyshopping.customer.mobile.features.saved.presentation.TileSaveControl
import com.effyshopping.customer.mobile.features.saved.presentation.rememberSavedTiles
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.design.EffyRadius
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.WindowWidth
import com.effyshopping.mobile.kit.ui.widthClassFor
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * The Home tab: a merchandised, sectioned storefront. Header · delivery bar · search entry, then a
 * [LazyColumn] of blocks from [composeHome] (category shortcuts, then sections with banners between them).
 * It must show a real product without scrolling and the last section within four swipes. Not a
 * `LazyVerticalGrid` with spans: a `LazyRow` in a lazy grid item is measured against infinite width.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    container: AppContainer,
    onProductClick: (String) -> Unit,
    onSearch: () -> Unit = {},
    onNotifications: () -> Unit = {},
    onSaved: () -> Unit = {},
    onCart: () -> Unit = {},
    onSeeAll: (Rail) -> Unit = {},
    onCategoryClick: (CategoryShortcut) -> Unit = {},
    onBannerClick: (Banner) -> Unit = {},
    /** Where the list chooser sends a guest who wants a named list. */
    onRequireSignIn: (() -> Unit)? = null,
    /** 087 (Main board): "All products" beside "Shop by aisle". */
    onAllProducts: () -> Unit = {},
    /** The "Your Effy" shortcuts - the order in progress and the points balance. */
) {
    val vm = viewModel { HomeViewModel(container.getHome, container.getCategories) }
    val state by vm.state.collectAsState()
    // 033 FR-007/FR-020: One membership read for the whole screen, however many rails it renders, and
    // one mirror every heart on it reads - so two rails carrying the same product cannot disagree.
    val savedTiles = rememberSavedTiles(container, onRequireSignIn)
    val tileCart = rememberTileCart(container)
    // The large title collapses as the page scrolls (App bar board, back=false).
    val collapse = rememberEffyCollapse()

    Column(modifier = Modifier.fillMaxSize().background(EffySurface.page)) {
        // 087 (Main board): the wordmark and the bell, the light-blue search entry under them, no
        // border. The cart is a tab now and Saved is on Account, so the header carries nothing else.
        EffyLargeTitleBar(
            title = "Home",
            wordmark = true,
            collapse = collapse,
            search = {
                // An affordance, not an input: one tap opens the Search tab with the keyboard up (028
                // FR-008). A second live field here would be the one without filters, sort or paging.
                EffySearchField(value = "", placeholder = "Search the store…", onEntryClick = onSearch)
            },
        )
        // Without this a refusal - the guest cap most of all - is silent, and a heart that flips
        // itself back looks like a bug rather than a limit.
        SavedTileMessages(savedTiles)

        when (val s = state) {
            HomeUiState.Loading -> EffyHomeSkeleton(Modifier.padding(top = EffySpacing.md))

            HomeUiState.Error -> EffyErrorState(
                title = "We couldn’t load the store",
                body = "Please try again in a moment.",
                onRetry = vm::load,
            )

            is HomeUiState.Ready -> {
                val blocks = remember(s.home, s.categories) { composeHome(s.home, s.categories) }

                if (blocks.isEmpty()) {
                    // Exactly one empty state. Never a stack of empty section headings.
                    EffyEmptyState(
                        title = "Nothing here yet",
                        body = "Our catalogue is on its way. Check back soon.",
                        icon = Res.drawable.lucide_shopping_basket,
                    )
                } else {
                    // Pull-to-refresh - a store whose stock and prices move needs a way
                    // to say "show me that again" that is not "kill the app".
                    //
                    // Fixed two things here that must not regress: `isRefreshing` was
                    // hard-coded `false`, so the indicator never appeared and the gesture looked
                    // like nothing had happened; and it called `load`, which blanks the screen to
                    // a spinner - the shopper asked for a newer version of what they were looking
                    // at and got it taken away. The shared wrapper owns the flag, and `refresh`
                    // leaves the content in place.
                    EffyPullToRefresh(
                        onRefresh = vm::refresh,
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        HomeBlockList(
                            blocks, savedTiles, tileCart, collapse, onProductClick, onSeeAll, onCategoryClick, onBannerClick,
                            onAllProducts = onAllProducts,
                        )
                    }
                }
            }
        }
    }
}

/** Home's vertical sequence. The gap between blocks is set once, by `verticalArrangement`, so every gap is identical. */
@Composable
private fun HomeBlockList(
    blocks: List<HomeBlock>,
    savedTiles: SavedTiles,
    tileCart: TileCart,
    collapse: EffyCollapseState,
    onProductClick: (String) -> Unit,
    onSeeAll: (Rail) -> Unit,
    onCategoryClick: (CategoryShortcut) -> Unit,
    onBannerClick: (Banner) -> Unit,
    onAllProducts: () -> Unit,
) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val widthClass = widthClassFor(maxWidth)
        // Resolved to a concrete Dp here, where the constraints are real. A LazyRow measures its
        // children with an unbounded main axis, so a fraction computed inside a rail item multiplies
        // infinity and bounds nothing (see EffyRailTile).
        val tileWidth = maxWidth * railTileWidthFraction(widthClass)

        LazyColumn(
            state = rememberLazyListState(),
            modifier = Modifier.fillMaxSize().nestedScroll(collapse.connection),
            verticalArrangement = Arrangement.spacedBy(HomeSectionGap),
            // The page runs under the floating tab bar; its end is brought clear of it.
            contentPadding = PaddingValues(top = EffySpacing.s, bottom = EffySpacing.xxxl + LocalBarRoom.current),
        ) {
            items(blocks, key = { it.blockKey() }) { block ->
                when (block) {
                    is HomeBlock.Categories -> CategoryRow(block.items, onCategoryClick, onAllProducts)
                    is HomeBlock.Promo -> PromoBlock(block.banner, onBannerClick)
                    is HomeBlock.Offers -> OffersSection(block.banners, onBannerClick)
                    is HomeBlock.Section -> SectionBlock(
                        rail = block.rail,
                        tileWidth = tileWidth,
                        savedTiles = savedTiles,
                        tileCart = tileCart,
                        onProductClick = onProductClick,
                        onSeeAll = { onSeeAll(block.rail) },
                    )
                }
            }
        }
    }
}

/**
 * The hero, right under the search field (2026-12-02): the store's current offers, a full-width [BannerPager] that turns by
 * itself every few seconds and by hand. A banner in a skin staff chose draws in it; none (or Classic) keeps the drawn hero band.
 */
@Composable
private fun OffersSection(banners: List<Banner>, onBannerClick: (Banner) -> Unit) {
    BannerPager(banners, description = "Offers") { page, banner ->
        val look = banner.look?.takeIf { it.settings != null }
        if (look != null) {
            PromoSkinView(
                look = look,
                headline = banner.title,
                supportingLine = banner.subtitle,
                code = banner.code,
                onOpen = if (banner.target != null) ({ onBannerClick(banner) }) else null,
                banner = banner.skinWords(),
            )
        } else {
            EffyHeroBanner(
                eyebrow = if (page == 0) "This week's offer" else "Offer",
                title = banner.title,
                body = listOfNotNull(banner.subtitle, banner.code?.let { "Use code $it." }).joinToString(" ").ifBlank { null },
                icon = bannerIcon(banner),
                onClick = if (banner.target != null) ({ onBannerClick(banner) }) else null,
            )
        }
    }
}

/**
 * One promotion between sections (2026-12-02): full width, never a list - the hero is Home's one thing that scrolls sideways.
 * Headed "Offers", or "From Effy" for an information banner (108), which offers nothing - as on the website.
 */
@Composable
private fun PromoBlock(banner: Banner, onBannerClick: (Banner) -> Unit) {
    val heading = if (banner.information) "From Effy" else "Offers"
    Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md), modifier = Modifier.semantics { isTraversalGroup = true }) {
        EffySectionHeader(heading)
        Box(Modifier.padding(horizontal = EffySpacing.lg)) {
            val look = banner.look?.takeIf { it.settings != null }
            if (look != null) {
                PromoSkinView(
                    look = look,
                    headline = banner.title,
                    supportingLine = banner.subtitle,
                    code = banner.code,
                    onOpen = if (banner.target != null) ({ onBannerClick(banner) }) else null,
                    banner = banner.skinWords(),
                )
            } else {
                EffyOfferCard(
                    title = banner.title,
                    code = banner.code,
                    icon = bannerIcon(banner),
                    onClick = if (banner.target != null) ({ onBannerClick(banner) }) else null,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

/**
 * The hero's pager: banners the full width of the page, one per page, in the gutter. With several, the next one peeks in at the
 * edge so it is plain there are more, and the position dots sit under it. It moves on by itself every few seconds - never while
 * a finger is on it, not at all under reduced motion, and a swipe restarts the wait, so the shopper is never pulled off a banner
 * they just chose to look at. The loop lives only while the pager is on screen. A bounded, named group for a screen reader.
 */
@Composable
private fun BannerPager(
    banners: List<Banner>,
    description: String,
    page: @Composable (index: Int, banner: Banner) -> Unit,
) {
    if (banners.isEmpty()) return
    val pagerState = rememberPagerState(pageCount = { banners.size })
    val many = banners.size > 1
    val dragged by pagerState.interactionSource.collectIsDraggedAsState()
    if (many && effyMotionFull() && !dragged) {
        LaunchedEffect(pagerState.settledPage) {
            delay(HeroTurnMillis)
            pagerState.animateScrollToPage((pagerState.settledPage + 1) % banners.size)
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
        HorizontalPager(
            state = pagerState,
            contentPadding = PaddingValues(start = EffySpacing.lg, end = if (many) EffySpacing.lg + HeroPeek else EffySpacing.lg),
            pageSpacing = EffySpacing.s,
            verticalAlignment = Alignment.Top,
            modifier = Modifier.semantics {
                isTraversalGroup = true
                contentDescription = "$description, ${banners.size} available"
            },
        ) { index -> Box { page(index, banners[index]) } }
        if (many) HeroDots(banners.size, pagerState.currentPage, Modifier.align(Alignment.CenterHorizontally))
    }
}

/** How long each offer stays before the hero turns to the next. */
private const val HeroTurnMillis = 5_000L

/** How much of the next banner shows at a pager's edge. */
private val HeroPeek = 24.dp

/** A pager's position dots, under it: the current one widens into a bar. */
@Composable
private fun HeroDots(count: Int, current: Int, modifier: Modifier = Modifier) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier.semantics { contentDescription = "${current + 1} of $count" },
    ) {
        repeat(count) { index ->
            val selected = index == current
            val width by animateDpAsState(if (selected) 16.dp else 6.dp, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "pagerDot")
            Box(
                Modifier
                    .height(6.dp)
                    .width(width)
                    .clip(CircleShape)
                    .background(if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline),
            )
        }
    }
}

/** An offer's glyph: from its words (fruit → apple, dairy → milk), else a gift. */
private fun bannerIcon(banner: Banner) = offerIcon("${banner.title} ${banner.subtitle.orEmpty()}")

/**
 * "Shop by aisle" (2026-12-02): every qualifying category, in server order (what shows first is a merchandising decision, not a
 * client reshuffle), in two rows that scroll sideways together - twice as many before a swipe. Not lazy: a home page's aisles are
 * a handful of small pictures, and a lazy grid would need a fixed height that a larger text size would clip.
 */
@Composable
private fun CategoryRow(items: List<CategoryShortcut>, onCategoryClick: (CategoryShortcut) -> Unit, onAllProducts: () -> Unit) {
    Column {
        EffySectionHeader("Shop by aisle", onSeeAll = onAllProducts, seeAllLabel = "All products")
        val rows = if (items.size > AislesOneRow) 2 else 1
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = EffySpacing.lg)
                .padding(top = EffySpacing.s)
                // One bounded, named group (see SectionBlock for why isTraversalGroup is the load-bearing half of this).
                .semantics {
                    isTraversalGroup = true
                    contentDescription = "Categories, ${items.size} available"
                },
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs),
        ) {
            // Column by column, so reading order runs down each pair and then on.
            items.chunked(rows).forEach { column ->
                Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                    column.forEach { shortcut ->
                        EffyCategoryShortcut(
                            label = shortcut.label,
                            icon = categoryIcon(shortcut.icon),
                            imageUrl = shortcut.imageUrl,
                            onClick = { onCategoryClick(shortcut) },
                        )
                    }
                }
            }
        }
    }
}

/** Up to this many aisles fit one row; past it, two rows. */
private const val AislesOneRow = 5

/** A stable identity per block, so a refresh reuses composition instead of rebuilding the screen. */
private fun HomeBlock.blockKey(): String = when (this) {
    is HomeBlock.Categories -> "categories"
    is HomeBlock.Section -> "section:${rail.key}"
    is HomeBlock.Promo -> "promo:${banner.key}"
    is HomeBlock.Offers -> "offers:${banners.joinToString(",") { it.key }}"
}

/**
 * One merchandising section: a title with "see all" above a `LazyRow` (a plain Row would compose and load
 * every image at once). The trailing peek falls out of tile width, so only a row with more than fits shows
 * a sliver.
 */
@Composable
private fun SectionBlock(
    rail: Rail,
    tileWidth: Dp,
    savedTiles: SavedTiles,
    tileCart: TileCart,
    onProductClick: (String) -> Unit,
    onSeeAll: () -> Unit,
) {
    Column(
        // A bounded, named group a screen-reader user can step past: `isTraversalGroup` bounds it; a
        // `contentDescription` alone would only name it.
        modifier = Modifier.semantics {
            isTraversalGroup = true
            contentDescription = "${rail.title}, ${rail.products.size} products"
        },
    ) {
        EffySectionHeader(rail.title, onSeeAll = onSeeAll)

        LazyRow(
            modifier = Modifier.fillMaxWidth().padding(top = EffySpacing.md),
            horizontalArrangement = Arrangement.spacedBy(RailItemGap),
            contentPadding = PaddingValues(horizontal = EffySpacing.lg),
        ) {
            items(rail.products, key = { it.id }) { product ->
                // The heart on a rail tile. Its own `toggleable` consumes the tap, so it
                // does not also fire the tile's navigation - a shopper saving from a rail must not be
                // thrown onto the product page for their trouble.
                EffyRailTile(
                    product,
                    onProductClick,
                    width = tileWidth,
                    imageOverlay = { TileSaveControl(product, savedTiles) },
                    cartQuantity = tileCart.quantityOf(product.variantId),
                    onCartQuantityChange = { tileCart.change(product, it) },
                )
            }
        }
    }
}

/** An information banner's words for its skin (108); null for an offer, which keeps "Offer" / "View offer". */
private fun Banner.skinWords(): PromoSkinRules.BannerWords? =
    if (information) PromoSkinRules.BannerWords(label = label, target = target?.kindName) else null
