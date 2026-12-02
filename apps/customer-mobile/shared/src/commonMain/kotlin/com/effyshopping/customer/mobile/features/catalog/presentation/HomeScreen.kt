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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.animation.core.tween
import com.effyshopping.customer.mobile.resources.lucide_shopping_basket
import com.effyshopping.customer.mobile.features.cart.presentation.rememberTileCart
import com.effyshopping.customer.mobile.features.cart.presentation.TileCart
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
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
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.core.session.SessionState
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.produceState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.DisposableEffect
import androidx.compose.foundation.lazy.LazyListState
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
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
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.catalog.domain.Banner
import com.effyshopping.customer.mobile.features.catalog.domain.HeroTarget
import com.effyshopping.customer.mobile.features.catalog.domain.HomeHeroSlide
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
    /** 126: where a Home hero slide leads, with its headline (a scoped result's title). */
    onHeroTarget: (HeroTarget, String) -> Unit = { _, _ -> },
    /** Where the list chooser sends a guest who wants a named list. */
    onRequireSignIn: (() -> Unit)? = null,
    /** 087 (Main board): "All products" beside "Shop by aisle". */
    onAllProducts: () -> Unit = {},
    /** The address on the poster: where the shopper changes it. */
    onAddress: () -> Unit = {},
    /** What the poster needs of the status-bar icons (light on a dark offer), or null to follow the theme. */
    onTopIcons: (Boolean?) -> Unit = {},
    /** The "Your Effy" shortcuts - the order in progress and the points balance. */
) {
    val vm = viewModel { HomeViewModel(container.getHome, container.getCategories) }
    val state by vm.state.collectAsState()
    // 033 FR-007/FR-020: One membership read for the whole screen, however many rails it renders, and
    // one mirror every heart on it reads - so two rails carrying the same product cannot disagree.
    val savedTiles = rememberSavedTiles(container, onRequireSignIn)
    val tileCart = rememberTileCart(container)
    // Where the order goes, for the poster's header - signed-in only, the default saved address (else the first). Best-effort:
    // without one the poster says effy.
    val session by container.session.state.collectAsState()
    val signedIn = session is SessionState.Authenticated
    val address by produceState<SavedAddress?>(null, signedIn) {
        value = if (!signedIn) null else runCatching { container.listSavedAddresses().let { list -> list.firstOrNull { it.isDefault } ?: list.firstOrNull() } }.getOrNull()
    }
    val listState = rememberLazyListState()

    // The poster's slides (126): the Home hero, straight from the home answer. None: the plain blue header.
    val ready = state as? HomeUiState.Ready
    val blocks = remember(ready) { ready?.let { composeHome(it.home, it.categories) }.orEmpty() }
    val slides = ready?.home?.heroSlides.orEmpty()
    val pager = rememberPagerState(pageCount = { slides.size })
    val current = slides.getOrNull(pager.currentPage)
    // Which slide was shown - its id only, once each time it settles.
    val settled = slides.getOrNull(pager.settledPage)?.id
    LaunchedEffect(settled) { settled?.let { container.analyticsDriver.capture(AnalyticsEvent.HomeHeroViewed(it)) } }
    val openSlide: (HomeHeroSlide) -> Unit = { slide ->
        slide.target?.let { target ->
            container.analyticsDriver.capture(AnalyticsEvent.HomeHeroOpened(slide.id))
            onHeroTarget(target, slide.headline)
        }
    }

    // The slim bar takes over once what is left of the poster is no taller than it.
    val density = LocalDensity.current
    val barPx = with(density) { posterBarHeight().roundToPx() }
    val barShown by remember(listState, barPx) {
        derivedStateOf {
            listState.firstVisibleItemIndex > 0 ||
                listState.layoutInfo.visibleItemsInfo.firstOrNull()?.let { it.index == 0 && it.size - listState.firstVisibleItemScrollOffset <= barPx } == true
        }
    }
    // The status-bar icons follow the poster: light on a dark ground. Once the poster has gone the bar is the page's own ground, so
    // they follow the theme again. Given back when Home leaves the screen.
    val lightIcons = if (barShown) null else posterNeedsLightIcons(current)
    DisposableEffect(lightIcons) {
        onTopIcons(lightIcons)
        onDispose { onTopIcons(null) }
    }

    // While the list sits at its very top, the slide's colour is painted behind it, so a pull to refresh - which moves the page
    // down - opens a gap in the poster's own colour rather than the page's white. Never once the list has moved: the blocks
    // below the poster have no ground of their own.
    val atTop by remember(listState) { derivedStateOf { listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset == 0 } }

    Box(Modifier.fillMaxSize().background(EffySurface.page)) {
        if (atTop && current != null) Box(Modifier.fillMaxWidth().height(PullRoom).background(current.groundColor))
        val poster: @Composable () -> Unit = {
            HomePoster(
                slides = slides,
                pager = pager,
                address = address,
                scroll = { if (listState.firstVisibleItemIndex == 0) listState.firstVisibleItemScrollOffset else 0 },
                onSlide = openSlide,
                onAddress = onAddress,
            )
        }
        when {
            ready != null && blocks.isNotEmpty() -> {
                // Pull-to-refresh - a store whose stock and prices move needs a way to say "show me that again" that is not
                // "kill the app"; `refresh` leaves the content in place.
                EffyPullToRefresh(onRefresh = vm::refresh, modifier = Modifier.fillMaxSize()) {
                    HomeBlockList(
                        blocks = blocks,
                        listState = listState,
                        poster = poster,
                        onSearch = onSearch,
                        savedTiles = savedTiles,
                        tileCart = tileCart,
                        onProductClick = onProductClick,
                        onSeeAll = onSeeAll,
                        onCategoryClick = onCategoryClick,
                        onBannerClick = onBannerClick,
                        onAllProducts = onAllProducts,
                    )
                }
            }

            else -> Column(Modifier.fillMaxSize()) {
                poster()
                PosterSearch(onSearch)
                // Without this a refusal - the guest cap most of all - is silent.
                SavedTileMessages(savedTiles)
                when (state) {
                    HomeUiState.Loading -> EffyHomeSkeleton(Modifier.padding(top = EffySpacing.md))
                    HomeUiState.Error -> EffyErrorState(
                        title = "We couldn’t load the store",
                        body = "Please try again in a moment.",
                        onRetry = vm::load,
                    )
                    // Exactly one empty state. Never a stack of empty section headings.
                    is HomeUiState.Ready -> EffyEmptyState(
                        title = "Nothing here yet",
                        body = "Our catalogue is on its way. Check back soon.",
                        icon = Res.drawable.lucide_shopping_basket,
                    )
                }
            }
        }
        PosterBar(shown = barShown, onSearch = onSearch)
    }
}

/** More than a pull to refresh ever opens above the poster. */
private val PullRoom = 160.dp

/**
 * Home's vertical sequence: the poster and its search, then the blocks. The gap between blocks is set once, by
 * `verticalArrangement`, so every gap is identical; the poster and the search sit tight together.
 */
@Composable
private fun HomeBlockList(
    blocks: List<HomeBlock>,
    listState: LazyListState,
    poster: @Composable () -> Unit,
    onSearch: () -> Unit,
    savedTiles: SavedTiles,
    tileCart: TileCart,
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
            state = listState,
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(HomeSectionGap),
            // The page runs under the floating tab bar; its end is brought clear of it.
            contentPadding = PaddingValues(bottom = EffySpacing.xxxl + LocalBarRoom.current),
        ) {
            item(key = "poster") {
                Column {
                    poster()
                    PosterSearch(onSearch)
                    // Without this a refusal - the guest cap most of all - is silent.
                    SavedTileMessages(savedTiles)
                }
            }
            items(blocks, key = { it.blockKey() }) { block ->
                when (block) {
                    is HomeBlock.Categories -> CategoryRow(block.items, onCategoryClick, onAllProducts)
                    is HomeBlock.Promo -> PromoBlock(block.banner, onBannerClick)
                    // The offers are the poster's (only ever the first block); never a second time.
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
internal fun Banner.skinWords(): PromoSkinRules.BannerWords? =
    if (information) PromoSkinRules.BannerWords(label = label, target = target?.kindName) else null
