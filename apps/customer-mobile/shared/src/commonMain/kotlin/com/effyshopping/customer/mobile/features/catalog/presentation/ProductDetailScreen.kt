package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyShape
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.delivery.Coverage
import com.effyshopping.customer.mobile.core.delivery.CoverageWords
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.core.presentation.AgeBadge
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyBackArrow
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyHaptics
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyQuantityStepper
import com.effyshopping.customer.mobile.core.presentation.EffyRailTile
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffyRows
import com.effyshopping.customer.mobile.core.presentation.EffySaleBadge
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.core.presentation.RailItemGap
import com.effyshopping.customer.mobile.core.presentation.UnitPriceText
import com.effyshopping.customer.mobile.core.presentation.VariantChips
import com.effyshopping.customer.mobile.core.presentation.discountPercent
import com.effyshopping.customer.mobile.core.presentation.effyBump
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.effySharedElement
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.core.session.SessionState
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.cart.presentation.rememberTileCart
import com.effyshopping.customer.mobile.features.catalog.domain.ProductBadge
import com.effyshopping.customer.mobile.features.catalog.domain.ProductCard
import com.effyshopping.customer.mobile.features.catalog.domain.ProductDetail
import com.effyshopping.customer.mobile.features.catalog.domain.Variant
import com.effyshopping.customer.mobile.features.catalog.domain.VariantSelection
import com.effyshopping.customer.mobile.features.checkout.presentation.addAmounts
import com.effyshopping.customer.mobile.features.legal.presentation.LegalLinksText
import com.effyshopping.customer.mobile.features.points.domain.PointsBalance
import com.effyshopping.customer.mobile.features.points.presentation.formatPoints
import com.effyshopping.customer.mobile.features.saved.domain.ToggleOutcome
import com.effyshopping.customer.mobile.features.saved.presentation.ListChooserSheet
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.ic_favorite_selected
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.resources.lucide_chevron_left
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.resources.lucide_heart
import com.effyshopping.customer.mobile.resources.lucide_info
import com.effyshopping.customer.mobile.resources.lucide_list_plus
import com.effyshopping.customer.mobile.resources.lucide_minus
import com.effyshopping.customer.mobile.resources.lucide_plus
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.customer.mobile.resources.lucide_truck
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * The product page (2026-12-02). The picture sits in the page's margins, rounded, with round back and save buttons floating on it;
 * once it scrolls away a bar with the name fades in over it. Under the picture: the brand (a way to that brand's products), the
 * name, one price line, the sizes, then plain rows - who delivers, points, "Add to a list" - the description (four lines, then
 * "Read more"), the details as label/value rows with any further sections folded, the allergen note, and "More like this".
 * The buy bar is pinned: a quantity and "Add to cart", the cart's own stepper once this size is in the cart, "Save for later"
 * when it is sold out.
 */
@Composable
fun ProductDetailScreen(
    container: AppContainer,
    productId: String,
    /** The size to open on (a filtered result's); null = the product's default. */
    variantId: String? = null,
    session: SessionState,
    onRequireSignIn: () -> Unit,
    onBack: () -> Unit,
    onProductClick: (String) -> Unit = {},
    onCart: () -> Unit = {},
    /** The brand's products, from the brand above the name. */
    onBrand: (String) -> Unit = {},
) {
    val vm = viewModel(key = productId) {
        ProductDetailViewModel(
            productId = productId,
            requestedVariantId = variantId,
            getProductDetail = container.getProductDetail,
            addToCart = container.addToCart,
        )
    }
    val state by vm.state.collectAsState()
    val justAdded by vm.justAdded.collectAsState()
    // The shared mirror, so the heart tells the truth on first render (a local flag once showed a saved product empty, and the
    // first tap silently un-saved it).
    val savedIds by container.savedStore.saved.collectAsState()
    val scope = rememberCoroutineScope()
    // The list chooser for this product, opened from "Add to a list" or from a filled heart on a product in a named list.
    var choosingLists by remember { mutableStateOf(false) }

    when (val s = state) {
        // A skeleton in the page's shape: the full-width picture, the name and the price.
        ProductDetailUiState.Loading -> ProductSkeleton(productId, onBack)

        ProductDetailUiState.Error -> Column(Modifier.fillMaxSize()) {
            EffyAppBar(title = "", onBack = onBack)
            EffyErrorState(title = "We couldn’t load this product", onRetry = vm::load)
        }

        is ProductDetailUiState.Ready -> ProductBody(
            container = container,
            product = s.product,
            selected = s.selected,
            onBack = onBack,
            onBrand = onBrand,
            onPickValue = { slot, valueId ->
                vm.pickValue(slot, valueId)
                (vm.state.value as? ProductDetailUiState.Ready)?.selected?.let {
                    container.analyticsDriver.capture(AnalyticsEvent.VariantSelected(productId, it.id))
                }
            },
            justAdded = justAdded,
            saved = s.product.card.id in savedIds,
            onToggleSaved = { wanted ->
                // The price travels with the tap so a guest's device records the baseline they actually saw.
                scope.launch {
                    val outcome = runCatching {
                        container.toggleSaved(
                            s.product.card.id, wanted,
                            s.selected?.priceAmount ?: s.product.card.priceAmount, s.product.card.currency,
                            // The size on screen is remembered with the save.
                            s.selected?.id,
                        )
                    }.getOrNull()
                    // In a list the shopper named, so the tap removed nothing.
                    if (outcome == ToggleOutcome.OPEN_CHOOSER) choosingLists = true
                }
            },
            onAddToList = { choosingLists = true },
            onAddToCart = vm::addToCart,
            onRefresh = vm::refresh,
            onProductClick = onProductClick,
        )
    }

    if (choosingLists) {
        ListChooserSheet(
            container = container,
            productId = productId,
            variantId = (state as? ProductDetailUiState.Ready)?.selected?.id,
            onDismiss = { choosingLists = false },
            onRequireSignIn = onRequireSignIn,
        )
    }
}

/** What the delivery & points rows say - signed-in only, both best-effort reads. */
private data class ProductContext(val address: SavedAddress?, val points: PointsBalance?)

@Composable
private fun ProductBody(
    container: AppContainer,
    product: ProductDetail,
    /** The one size the price, availability and add follow; null only for a product with none. */
    selected: Variant?,
    onBack: () -> Unit,
    onBrand: (String) -> Unit,
    onPickValue: (slot: Int, valueId: String) -> Unit,
    justAdded: Boolean,
    saved: Boolean,
    onToggleSaved: (Boolean) -> Unit,
    onAddToList: () -> Unit,
    onAddToCart: (Int) -> Unit,
    onProductClick: (String) -> Unit,
    onRefresh: suspend () -> Unit,
) {
    var qty by remember { mutableStateOf(1) }
    // The card as the chosen size: its price, "was" price, availability, comparison price - and its size, for the cart.
    val card = selected?.let {
        product.card.copy(
            priceAmount = it.priceAmount, compareAtAmount = it.compareAtAmount, available = it.available, unitPrice = it.unitPrice,
            variantId = it.id,
        )
    } ?: product.card
    val session by container.session.state.collectAsState()
    val signedIn = session is SessionState.Authenticated
    val context by produceState(ProductContext(null, null), signedIn) {
        value = if (!signedIn) ProductContext(null, null) else ProductContext(
            address = runCatching { container.listSavedAddresses().let { list -> list.firstOrNull { it.isDefault } ?: list.firstOrNull() } }.getOrNull(),
            points = runCatching { container.getPoints().first }.getOrNull()?.takeIf { it.points > 0 },
        )
    }
    val tileCart = rememberTileCart(container)
    val inCart = if (card.variantId.isBlank()) 0 else tileCart.quantityOf(card.variantId)

    val scroll = rememberScrollState()
    var galleryHeight by remember { mutableIntStateOf(0) }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            EffyPullToRefresh(onRefresh = onRefresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
                Column(Modifier.fillMaxSize().verticalScroll(scroll)) {
                    ProductGallery(product, card.name, Modifier.onSizeChanged { galleryHeight = it.height })

                    Column(Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg)) {
                        ProductHeading(card, onBrand)

                        if (!card.available) {
                            EffyNote(
                                if (product.options.isNotEmpty()) "This size is sold out. Choose another, or save it for later."
                                else "Currently unavailable. Save it for later, or browse the rest of the store while we restock.",
                                icon = Res.drawable.lucide_info,
                                modifier = Modifier.padding(top = EffySpacing.md),
                            )
                        }

                        // The size selector, only for a product sold in more than one way.
                        if (selected != null) {
                            VariantChips(
                                rows = VariantSelection.rows(product.options, product.variants, selected),
                                onPick = onPickValue,
                                modifier = Modifier.padding(top = EffySpacing.lg),
                            )
                        }

                        ProductRows(context, onAddToList, Modifier.padding(top = EffySpacing.lg))

                        product.longDescription?.takeIf { it.isNotBlank() }?.let { ProductDescription(it) }

                        ProductDetails(product, selected, card.brand)

                        // Allergens: the physical label is the authority; this points there - a note, not a panel.
                        Row(Modifier.padding(top = EffySpacing.xl), horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                            Icon(painterResource(Res.drawable.lucide_info), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp).size(16.dp))
                            LegalLinksText(
                                "Always check the product label for allergens and ingredients. See our " +
                                    "[Food Safety & Allergen Notice](/legal/food-safety-allergens).",
                                onNavigateSlug = { container.navigator.push(CustomerNavKey.LegalDocument(it)) },
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }

                        // More like this, from the product's own category; nothing at all when there is none.
                        Spacer(Modifier.height(EffySpacing.xl))
                        RelatedProductsRail(container, product.categoryKey, card.id, onProductClick)
                        Spacer(Modifier.height(EffySpacing.xl))
                    }
                }
            }

            // The buy bar stays reachable however far the shopper scrolls.
            BuyBar(
                card = card,
                qty = qty,
                onQtyChange = { qty = it },
                inCart = inCart,
                onCartChange = { tileCart.change(card, it) },
                justAdded = justAdded,
                onAdd = { onAddToCart(qty) },
                saved = saved,
                onToggleSaved = onToggleSaved,
            )
        }

        // The bar takes over once what is left of the picture is no taller than the bar itself.
        val barPx = with(LocalDensity.current) { EffySize.pushedBar.roundToPx() }
        ProductTopBar(
            title = card.name,
            shown = remember(barPx) { derivedStateOf { galleryHeight > 0 && scroll.value >= galleryHeight - barPx } },
            saved = saved,
            onBack = onBack,
            onToggleSaved = onToggleSaved,
        )
    }
}

/** The brand (a link to its products), the name, the 18+ mark, and the one price line. */
@Composable
private fun ProductHeading(card: ProductCard, onBrand: (String) -> Unit) {
    Column(Modifier.padding(top = EffySpacing.lg)) {
        card.brand?.takeIf { it.isNotBlank() }?.let { brand ->
            Text(
                brand,
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.clip(EffyStorefrontShape.small).clickable(role = Role.Button, onClickLabel = "More from $brand") { onBrand(brand) },
            )
        }
        Text(card.name, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(top = 2.dp).semantics { heading() })
        if (card.ageRestricted) AgeBadge(Modifier.padding(top = EffySpacing.s))

        // What is charged, largest; the old price struck beside it; the cart's offer as a badge.
        val percentOff = discountPercent(card.priceAmount, card.compareAtAmount)
        Row(
            modifier = Modifier.padding(top = EffySpacing.md),
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(money(card.priceAmount, card.currency), style = MaterialTheme.typography.displaySmall.copy(fontFeatureSettings = "tnum"))
            if (percentOff != null && card.compareAtAmount != null) {
                Text(
                    money(card.compareAtAmount, card.currency),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textDecoration = TextDecoration.LineThrough,
                )
            }
            if (card.offerLabel != null && card.available) EffySaleBadge(text = card.offerLabel)
        }
        // The saving said in words, so nobody has to do the sum; then the comparison price and GST.
        if (percentOff != null && card.compareAtAmount != null) {
            Text(
                "Save ${money(subtractAmounts(card.compareAtAmount, card.priceAmount), card.currency)} ($percentOff% off)",
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                color = EffyRoles.brand,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
        Row(Modifier.padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            UnitPriceText(card.unitPrice)
            Text(
                if (card.unitPrice != null) " · Price includes GST" else "Price includes GST",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * Who delivers to the shopper's address, the points they hold (only what is true for them - a guest sees neither), and the way
 * into the list chooser: rows on the ground, hairlines between.
 */
@Composable
private fun ProductRows(context: ProductContext, onAddToList: () -> Unit, modifier: Modifier = Modifier) {
    val address = context.address
    val coverageWords = address?.coverage?.let { CoverageWords.describe(it) }
    EffyRows(modifier, inset = EffySpacing.lg, bleed = EffySpacing.lg) {
        if (address != null && coverageWords != null) {
            ProductInfoRow(
                icon = Res.drawable.lucide_truck,
                iconTint = if (address.coverage == Coverage.Effy) EffyRoles.brand else MaterialTheme.colorScheme.onSurfaceVariant,
                title = buildAnnotatedString {
                    append(coverageWords)
                    if (address.coverage != Coverage.None) append(" to ${address.label?.takeIf { it.isNotBlank() } ?: address.city}")
                },
                body = when (address.coverage) {
                    Coverage.Effy -> "Choose a delivery window at checkout."
                    Coverage.Courier -> "The estimate is shown at checkout."
                    else -> null
                },
            )
        }
        context.points?.let { p ->
            ProductInfoRow(
                icon = Res.drawable.lucide_coins,
                iconTint = MaterialTheme.colorScheme.primary,
                title = buildAnnotatedString {
                    append("You have ")
                    withStyle(SpanStyle(color = MaterialTheme.colorScheme.primary)) { append("${formatPoints(p.points)} Effy points") }
                    append(" (worth ${money(p.valueAmount, "AUD")})")
                },
                body = "Use them to pay at checkout.",
            )
        }
        EffyNavRow("Add to a list", onClick = onAddToList, leading = { EffyRowIcon(Res.drawable.lucide_list_plus) })
    }
}

/** One information row: an icon, a line, and a muted second line - in the list's gutter. */
@Composable
private fun ProductInfoRow(icon: DrawableResource, iconTint: Color, title: AnnotatedString, body: String?) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = EffySize.rowWithSubtitle).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(icon), contentDescription = null, tint = iconTint, modifier = Modifier.size(20.dp))
        Column {
            Text(title, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium))
            body?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

/** A part's heading on the product page. */
@Composable
private fun SectionTitle(text: String, top: Dp = EffySpacing.xl + EffySpacing.s) {
    Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = top, bottom = EffySpacing.s).semantics { heading() })
}

/** The description: four lines, then "Read more" - only when there is more to read. */
@Composable
private fun ProductDescription(text: String) {
    var expanded by remember(text) { mutableStateOf(false) }
    var overflows by remember(text) { mutableStateOf(false) }
    SectionTitle("About this product")
    Text(
        text,
        style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 26.sp),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = if (expanded) Int.MAX_VALUE else DescriptionLines,
        overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (!expanded) overflows = it.hasVisualOverflow },
    )
    if (overflows || expanded) {
        EffyTextLink(if (expanded) "Show less" else "Read more", onClick = { expanded = !expanded })
    }
}

private const val DescriptionLines = 4

/**
 * The details, the selected size's (101: a detail that differs by size follows the selector): the first section open under
 * "Details" with the brand first, every further section folded under its own name. Label and value on one row, hairlines
 * between - no boxed table.
 */
@Composable
private fun ProductDetails(product: ProductDetail, selected: Variant?, brand: String?) {
    val groups = (selected ?: product.variants.firstOrNull())?.details.orEmpty()
    val brandRow = brand?.takeIf { it.isNotBlank() }?.let { listOf("Brand" to it) }.orEmpty()
    val first = brandRow + groups.firstOrNull()?.items.orEmpty().map { it.label to it.value }
    if (first.isEmpty() && groups.size <= 1) return

    SectionTitle("Details")
    EffyRows {
        first.forEach { (label, value) -> DetailRow(label, value) }
        groups.drop(1).forEach { group ->
            FoldedSection(group.groupLabel, group.items.map { it.label to it.value })
        }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(vertical = EffySpacing.s), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
    }
}

/** A further details section, folded under its name; it opens in place. */
@Composable
private fun FoldedSection(title: String, rows: List<Pair<String, String>>) {
    var open by remember(title) { mutableStateOf(false) }
    val turn by animateFloatAsState(if (open) 180f else 0f, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "fold")
    Column {
        Row(
            Modifier.fillMaxWidth().heightIn(min = EffySize.row)
                .clickable(role = Role.Button, onClickLabel = if (open) "Hide $title" else "Show $title") { open = !open },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), modifier = Modifier.weight(1f))
            Icon(painterResource(Res.drawable.lucide_chevron_down), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp).rotate(turn))
        }
        AnimatedVisibility(open) {
            Column(Modifier.padding(bottom = EffySpacing.s)) {
                rows.forEachIndexed { i, (label, value) ->
                    if (i > 0) EffyHairline(inset = false)
                    DetailRow(label, value)
                }
            }
        }
    }
}

/**
 * The picture, in the page's margins with rounded corners (full width was tried and felt off, 2026-12-02): swipe between
 * pictures, dots on the picture, the Sale mark at its foot (the top corners carry the floating buttons). The first picture is
 * the shared element the tile's picture grows into.
 */
@Composable
private fun ProductGallery(product: ProductDetail, name: String, modifier: Modifier = Modifier) {
    val urls = product.gallery.map { it.imageUrl }.ifEmpty { listOfNotNull(product.card.imageUrl) }.ifEmpty { listOf(null) }
    val onSale = discountPercent(product.card.priceAmount, product.card.compareAtAmount) != null || product.card.badges.contains(ProductBadge.ON_SALE)
    val pagerState = rememberPagerState(pageCount = { urls.size })
    Box(
        modifier.fillMaxWidth().padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.s)
            .aspectRatio(1f).clip(EffyShape.card).background(EffySurface.tint),
    ) {
        HorizontalPager(state = pagerState, userScrollEnabled = urls.size > 1, modifier = Modifier.fillMaxSize()) { page ->
            Box(
                Modifier.fillMaxSize()
                    .then(if (page == 0) Modifier.effySharedElement("product-image-${product.card.id}") else Modifier),
            ) { ProductImage(urls[page], name, modifier = Modifier.fillMaxSize()) }
        }
        if (onSale) EffySaleBadge(modifier = Modifier.align(Alignment.BottomStart).padding(EffySpacing.md))
        if (urls.size > 1) {
            Row(
                Modifier.align(Alignment.BottomCenter).padding(bottom = EffySpacing.md),
                horizontalArrangement = Arrangement.Center,
            ) {
                repeat(urls.size) { index ->
                    val on = pagerState.currentPage == index
                    val w by animateDpAsState(if (on) 16.dp else 6.dp, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "galleryDot")
                    Box(
                        Modifier.padding(horizontal = 3.dp).height(6.dp).width(w).clip(CircleShape)
                            .background(if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline),
                    )
                }
            }
        }
    }
}

/**
 * Over the page's top: round back and save buttons floating on the picture, and - once the picture has scrolled away
 * ([shown]) - a bar with the name, the back arrow and the heart, fading in over them.
 */
@Composable
private fun ProductTopBar(
    title: String,
    shown: androidx.compose.runtime.State<Boolean>,
    saved: Boolean,
    onBack: () -> Unit,
    onToggleSaved: (Boolean) -> Unit,
) {
    val bar by animateFloatAsState(if (shown.value) 1f else 0f, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "productBar")
    Box(Modifier.fillMaxWidth()) {
        if (bar < 1f) {
            Row(
                Modifier.fillMaxWidth().padding(FloatingInset).graphicsLayer { alpha = 1f - bar },
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                FloatingButton(Res.drawable.lucide_chevron_left, "Back", onClick = onBack)
                SaveButton(saved, onToggleSaved, floating = true)
            }
        }
        if (bar > 0f) {
            Column(Modifier.fillMaxWidth().graphicsLayer { alpha = bar }.background(MaterialTheme.colorScheme.background)) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = EffySize.pushedBar).padding(horizontal = EffySpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EffyBackArrow(onBack = onBack)
                    Text(
                        title,
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f).padding(horizontal = EffySpacing.s),
                    )
                    SaveButton(saved, onToggleSaved, floating = false)
                }
                EffyHairline(inset = false)
            }
        }
    }
}

/** A round button floating on the picture: the page's ground, a soft shadow. */
@Composable
private fun FloatingButton(icon: DrawableResource, label: String, onClick: () -> Unit, tint: Color = MaterialTheme.colorScheme.onSurface) {
    Box(
        Modifier.size(EffySize.target)
            .dropShadow(CircleShape, FloatingShadow)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.background)
            .clickable(role = Role.Button, onClickLabel = label, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(painterResource(icon), contentDescription = label, tint = tint, modifier = Modifier.size(22.dp))
    }
}

/** Just enough to lift the button off a pale picture - the tab bar's softness, not a drop shadow. */
/** The floating buttons sit inside the picture's corner: its margin plus a step. */
private val FloatingInset = PaddingValues(start = EffySpacing.lg + EffySpacing.s, end = EffySpacing.lg + EffySpacing.s, top = EffySpacing.s + EffySpacing.s)

private val FloatingShadow = Shadow(radius = 4.dp, color = Color.Black, offset = DpOffset(0.dp, 1.dp), alpha = 0.06f)

/** The heart: filled and blue once saved; floating on the picture, or plain in the bar. */
@Composable
private fun SaveButton(saved: Boolean, onToggleSaved: (Boolean) -> Unit, floating: Boolean) {
    val icon = if (saved) Res.drawable.ic_favorite_selected else Res.drawable.lucide_heart
    val label = if (saved) "Saved - remove" else "Save"
    val tint = if (saved) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
    if (floating) {
        Box(Modifier.effyBump(saved)) { FloatingButton(icon, label, onClick = { onToggleSaved(!saved) }, tint = tint) }
    } else {
        Box(
            Modifier.size(EffySize.target).effyBump(saved).clip(CircleShape).clickable(role = Role.Button, onClickLabel = label) { onToggleSaved(!saved) },
            contentAlignment = Alignment.Center,
        ) { Icon(painterResource(icon), contentDescription = label, tint = tint, modifier = Modifier.size(22.dp)) }
    }
}

/** While the product loads: its shape - the full-width picture, the name, the price - with the way back already there. */
@Composable
private fun ProductSkeleton(productId: String, onBack: () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        EffyLoading(Modifier.fillMaxSize(), label = "Loading product") {
            Column {
                EffySkeletonBlock(
                    Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.s).fillMaxWidth().aspectRatio(1f)
                        .effySharedElement("product-image-$productId"),
                    shape = EffyShape.card,
                )
                Column(Modifier.padding(EffySpacing.lg), verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    EffySkeletonBlock(Modifier.fillMaxWidth(0.3f).height(14.dp), radius = EffyStorefrontShape.sm)
                    EffySkeletonBlock(Modifier.fillMaxWidth(0.8f).height(26.dp), radius = EffyStorefrontShape.sm)
                    EffySkeletonBlock(Modifier.width(110.dp).height(34.dp), radius = EffyStorefrontShape.sm)
                }
            }
        }
        Box(Modifier.padding(FloatingInset)) { FloatingButton(Res.drawable.lucide_chevron_left, "Back", onClick = onBack) }
    }
}

/**
 * The pinned buy bar, in three states:
 * - not in the cart: a quantity and "Add to cart · $total" ("Added" with a tick for a moment after, and a light haptic);
 * - in the cart: the cart's own stepper for this size - "2 in cart · $6.20" between − and + - so a second tap never adds again
 *   by mistake; − on the last one takes it out;
 * - sold out: "Save for later" (or "Saved"), never an empty foot.
 */
@Composable
private fun BuyBar(
    card: ProductCard,
    qty: Int,
    onQtyChange: (Int) -> Unit,
    inCart: Int,
    onCartChange: (Int) -> Unit,
    justAdded: Boolean,
    onAdd: () -> Unit,
    saved: Boolean,
    onToggleSaved: (Boolean) -> Unit,
) {
    val tick = EffyHaptics.tick()
    EffyPinnedBar {
        when {
            !card.available -> EffySecondaryButton(
                if (saved) "Saved for later" else "Save for later",
                onClick = { onToggleSaved(!saved) },
                modifier = Modifier.effyBump(saved),
                leading = {
                    Icon(
                        painterResource(if (saved) Res.drawable.ic_favorite_selected else Res.drawable.lucide_heart),
                        contentDescription = null,
                        tint = if (saved) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.size(18.dp),
                    )
                },
            )

            inCart > 0 -> InCartStepper(
                quantity = inCart,
                total = money(multiplyAmount(card.priceAmount, inCart), card.currency),
                onChange = { tick(); onCartChange(it) },
            )

            else -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                Box(Modifier.border(1.dp, MaterialTheme.colorScheme.outline, EffyShape.control).clip(EffyShape.control)) {
                    EffyQuantityStepper(quantity = qty, onChange = onQtyChange, outlined = true, height = EffySize.button)
                }
                AnimatedContent(targetState = justAdded, modifier = Modifier.weight(1f), label = "addedLabel") { added ->
                    EffyPrimaryButton(
                        if (added) "Added to cart" else "Add to cart · ${money(multiplyAmount(card.priceAmount, qty), card.currency)}",
                        onClick = { tick(); onAdd() },
                        leading = {
                            Icon(painterResource(if (added) Res.drawable.lucide_check else Res.drawable.lucide_shopping_cart), contentDescription = null, modifier = Modifier.size(18.dp))
                        },
                    )
                }
            }
        }
    }
}

/** The cart's own count for this size, as the main button: − · "2 in cart · $6.20" · +. */
@Composable
private fun InCartStepper(quantity: Int, total: String, onChange: (Int) -> Unit) {
    val fg = MaterialTheme.colorScheme.onPrimary
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.button).clip(EffyShape.control).background(MaterialTheme.colorScheme.primary),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        StepButton(Res.drawable.lucide_minus, if (quantity == 1) "Remove from cart" else "One fewer", fg) { onChange(quantity - 1) }
        Text(
            "$quantity in cart · $total",
            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
            color = fg,
            modifier = Modifier.weight(1f),
            textAlign = TextAlign.Center,
        )
        StepButton(Res.drawable.lucide_plus, "One more", fg, enabled = quantity < 99) { onChange(quantity + 1) }
    }
}

@Composable
private fun StepButton(icon: DrawableResource, label: String, tint: Color, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.size(EffySize.primary).clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(painterResource(icon), contentDescription = label, tint = if (enabled) tint else tint.copy(alpha = 0.4f), modifier = Modifier.size(20.dp))
    }
}

/** "4.00" − "3.00" → "1.00", in whole cents. */
private fun subtractAmounts(a: String, b: String): String = addAmounts(a, "-$b")

/** "3.00" × 2 → "6.00", in whole cents. */
private fun multiplyAmount(unit: String, qty: Int): String {
    var total = "0.00"
    repeat(qty.coerceAtLeast(0)) { total = addAmounts(total, unit) }
    return total
}

/**
 * "More like this".
 *
 * Reuses the existing product search filtered by the product's own category - no recommendation
 * engine and no new relationship, because a category is the only relatedness the catalogue models.
 * Renders nothing at all when the category yields no other products.
 */
@Composable
private fun RelatedProductsRail(
    container: AppContainer,
    categoryKey: String,
    excludeProductId: String,
    onProductClick: (String) -> Unit,
) {
    var related by remember(categoryKey) { mutableStateOf<List<ProductCard>>(emptyList()) }

    LaunchedEffect(categoryKey, excludeProductId) {
        related = try {
            container.searchProducts(query = "", saleOnly = false, categoryKey = categoryKey)
                .items
                .filter { it.id != excludeProductId }
                .take(12)
        } catch (_: Throwable) {
            // A failed sidebar must never break the product page.
            emptyList()
        }
    }

    if (related.isEmpty()) return

    // The one product tile (the ad-hoc 140dp tile is gone), with its "+" so a shopper can add
    // a related product without leaving this page.
    val tileCart = rememberTileCart(container)
    SectionTitle("More like this", top = 0.dp)
    LazyRow(horizontalArrangement = Arrangement.spacedBy(RailItemGap)) {
        items(related, key = { it.id }) { product ->
            EffyRailTile(
                product,
                onProductClick,
                width = 160.dp,
                cartQuantity = tileCart.quantityOf(product.variantId),
                onCartQuantityChange = { tileCart.change(product, it) },
            )
        }
    }
}
