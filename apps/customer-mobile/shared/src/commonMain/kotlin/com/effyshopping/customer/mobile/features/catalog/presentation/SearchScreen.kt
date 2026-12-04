package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyShape
import com.effyshopping.customer.mobile.core.presentation.EffyRowText
import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import com.effyshopping.customer.mobile.resources.lucide_sliders_horizontal
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.resources.lucide_chevron_right
import com.effyshopping.customer.mobile.resources.lucide_tag
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.core.presentation.effyPress
import com.effyshopping.customer.mobile.core.presentation.EffyGhostButton
import org.jetbrains.compose.resources.painterResource
import androidx.compose.material3.Icon
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.runtime.produceState
import com.effyshopping.customer.mobile.resources.lucide_x
import com.effyshopping.customer.mobile.resources.lucide_history
import com.effyshopping.customer.mobile.features.catalog.domain.subAislesOf
import com.effyshopping.customer.mobile.features.catalog.domain.aisleOf
import com.effyshopping.customer.mobile.features.catalog.domain.RecentSearch
import com.effyshopping.customer.mobile.features.catalog.domain.Category
import com.effyshopping.customer.mobile.core.presentation.CategoryWellShape
import com.effyshopping.customer.mobile.core.presentation.CategoryPicture
import com.effyshopping.customer.mobile.core.presentation.EffySize
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.size
import androidx.compose.ui.input.nestedscroll.nestedScroll
import com.effyshopping.customer.mobile.resources.lucide_search
import com.effyshopping.customer.mobile.features.cart.presentation.rememberTileCart
import com.effyshopping.customer.mobile.core.presentation.rememberEffyCollapse
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffySearchField
import androidx.compose.foundation.selection.selectableGroup
import com.effyshopping.customer.mobile.core.presentation.EffyRadioRow
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffyScreenHeader
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.effyshopping.customer.mobile.core.presentation.effyFrame
import com.effyshopping.customer.mobile.resources.lucide_shopping_basket
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.features.catalog.domain.ProductCard
import com.effyshopping.customer.mobile.features.catalog.domain.SearchSuggestions
import com.effyshopping.customer.mobile.features.catalog.domain.GetSuggestions
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.layout.Spacer
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.layout.FlowRow
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.resources.lucide_arrow_up_down
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyProductCard
import com.effyshopping.customer.mobile.core.presentation.EffyProductCardSkeleton
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.ProductGridGutter
import com.effyshopping.customer.mobile.core.presentation.ProductGridPadding
import com.effyshopping.customer.mobile.core.presentation.ProductGridRowGap
import com.effyshopping.customer.mobile.features.catalog.domain.ProductSortOption
import com.effyshopping.customer.mobile.features.saved.presentation.SavedTileMessages
import com.effyshopping.customer.mobile.features.saved.presentation.TileSaveControl
import com.effyshopping.customer.mobile.features.saved.presentation.rememberSavedTiles
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.DrawableResource
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.aspectRatio

/**
 * Search: query input, refinement chips, a sort control and a result count; results in a grid with keyset
 * infinite scroll (available products only, server-enforced). Reached as the Search tab (no refinement,
 * `autoFocus` from Home's search entry) and as a scoped result set pushed from Home
 * (`CustomerNavKey.Results`, with an entry refinement and its own title). One screen, one search field.
 */
@Composable
fun SearchScreen(
    container: AppContainer,
    /** A result opens on the size that matched the filters (101 FR-031). */
    onProductClick: (productId: String, variantId: String?) -> Unit,
    onCart: () -> Unit = {},
    /**
     * Open with the field focused and the keyboard up.
     *
     * Passed by the caller, never assumed. Always focusing would throw the keyboard over the
     * results every time a shopper returned to the Search tab from the bottom bar to *read* them.
     * Focus is requested by whoever meant it - Home's search entry.
     */
    autoFocus: Boolean = false,
    /**
     * An entry refinement, applied once on arrival.
     *
     * Set when the shopper arrives from Home's "see all" or a category shortcut - they already know
     * what they want, so the screen opens already showing it.
     */
    entryCategoryKey: String? = null,
    entrySaleOnly: Boolean = false,
    /** 116: search words an Effy link carried, applied once on arrival. */
    entryQuery: String? = null,
    /** One brand's products, applied once on arrival (a product's brand link). */
    entryBrand: String? = null,
    /**
     * 116: this screen's own state, apart from the Search tab's and every other result list's. Without it every
     * SearchScreen shared one ViewModel, so an "On sale" list left the Search tab filtered to sale.
     */
    stateKey: String? = null,
    /**
     * What the shopper is looking at.
     *
     * A scoped list that does not say what it is scoped TO looks like a broken search. Arriving
     * from "On sale" must say "On sale", not "Search".
     */
    title: String = "Search",
    /** Where the list chooser sends a guest who wants a named list. */
    onRequireSignIn: (() -> Unit)? = null,
    /** 087 (Search board): the start page's aisle tiles, "All products" and "On sale". */
    onAisle: (Category) -> Unit = {},
    onAllProducts: () -> Unit = {},
    onSale: () -> Unit = {},
) {
    val vm = viewModel(key = stateKey) { SearchViewModel(container.searchProducts, container.getFacets, container.getSuggestions) }
    val state by vm.state.collectAsState()
    val suggestions by vm.suggestions.collectAsState()
    // Whether the field holds the caret: suggestions show only while the shopper is typing.
    var fieldFocused by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    // 033 FR-007/FR-020: One membership read for the whole grid, and one mirror every tile's heart
    // reads - never a boolean per tile, and never a request per product.
    val savedTiles = rememberSavedTiles(container, onRequireSignIn)
    val gridState = rememberLazyGridState()
    val focusRequester = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current

    // The field's text belongs to the ViewModel; its caret and selection belong here. Selection is
    // genuine UI state - it has no meaning to the search - so hoisting it into the ViewModel would
    // put a presentation concern in the domain-facing layer for nothing.
    var field by remember { mutableStateOf(TextFieldValue(state.query, TextRange(state.query.length))) }
    // The advanced filter bottom sheet.
    var showFilters by remember { mutableStateOf(false) }

    // Arriving from Home lands with a live caret. An existing query is kept but arrives selected, so typing
    // replaces it in one action. Keyed on `autoFocus` so it fires on arrival only.
    LaunchedEffect(autoFocus) {
        if (autoFocus) {
            field = field.copy(selection = TextRange(0, field.text.length))
            focusRequester.requestFocus()
        }
    }

    // Entry refinement
    //
    // `applySaleOnly`, never `toggleSale`. Its own doc comment spells out why: the caller here is
    // entry navigation, not a tap. Toggling would clear the filter whenever the shopper arrived at a
    // screen that already had it on - the classic bug where a link means the opposite of itself on
    // second use.
    //
    // Keyed on the refinements so it applies on arrival and never fights the shopper afterwards: if
    // they clear the chip, this must not put it straight back.
    LaunchedEffect(entryCategoryKey, entrySaleOnly, entryQuery, entryBrand) {
        if (entryCategoryKey != null) vm.applyCategory(entryCategoryKey)
        if (entrySaleOnly) vm.applySaleOnly(true)
        if (!entryBrand.isNullOrBlank()) vm.applyBrand(entryBrand)
        if (!entryQuery.isNullOrBlank() && vm.state.value.query != entryQuery) {
            vm.onQueryChange(entryQuery)
            field = TextFieldValue(entryQuery, TextRange(entryQuery.length))
        }
    }

    val loadMore by remember {
        derivedStateOf {
            val last = gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
            last >= state.items.size - 4 && state.cursor != null && !state.loading
        }
    }
    LaunchedEffect(loadMore) { if (loadMore) vm.loadMore() }

    val tileCart = rememberTileCart(container)
    val collapse = rememberEffyCollapse()
    // This device's recent searches (never sent anywhere).
    val recents by container.recentSearches.searches.collectAsState()
    fun record(text: String) {
        if (text.isNotBlank()) container.recordSearch(text, kotlin.time.Clock.System.now().toEpochMilliseconds())
    }
    // The aisle's sub-aisles, from the categories the platform already serves.
    val categories by produceState(emptyList<Category>()) { value = runCatching { container.getCategories() }.getOrDefault(emptyList()) }
    val aisleKey = entryCategoryKey?.let { aisleOf(it, categories) }
    val subAisles = aisleKey?.let { subAislesOf(it, categories) }.orEmpty()
    val openProduct: (String, String?) -> Unit = { id, variantId ->
        // Opening a result is as good a signal as the search key that this search was worth keeping.
        record(state.query)
        onProductClick(id, variantId)
    }

    // 087 (Search board): the Search tab with nothing typed and nothing applied is a start page
    // recent searches and the aisles - not an empty results screen.
    // The Search tab itself, not a scoped list pushed from elsewhere.
    val browsingTab = entryCategoryKey == null && !entrySaleOnly && entryBrand == null
    val browsing = browsingTab && state.query.isBlank() &&
        state.activeFilterCount == 0 && state.items.isEmpty()
    // Filters the shopper applied, as removable pills (Results board). The aisle itself is not one
    // the title and the sub-aisle chips already say it - unless it was chosen in the filter sheet.
    val pills = appliedFilterPills(state, aisleScoped = entryCategoryKey != null)
    // While typing on the Search tab: what the field offers, in place of the results (a scoped list keeps its live results).
    val offered = suggestions.takeIf { browsingTab && fieldFocused && field.text.trim().length >= GetSuggestions.MIN_CHARS }
    // A suggestion taken: the keyboard goes, so the results (or the page it opened) show.
    fun settle() {
        focusManager.clearFocus()
        keyboard?.hide()
    }
    fun searchFor(text: String) {
        field = TextFieldValue(text, TextRange(text.length))
        vm.onQueryChange(text)
        record(text)
        settle()
    }
    val saleCount by produceState<Int?>(null, browsing) {
        if (browsing) value = runCatching { container.searchProducts(query = "", saleOnly = true).total }.getOrNull()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // The large title at the tab root, "‹ Back" + title when pushed as Results.
        EffyScreenHeader(
            title = title,
            collapse = collapse,
            search = {
                EffySearchField(
                    value = field,
                    onValueChange = {
                        field = it
                        vm.onQueryChange(it.text)
                    },
                    placeholder = if (entryCategoryKey != null || entrySaleOnly || entryBrand != null) "Search in $title" else "Search groceries and essentials…",
                    // The keyboard's action key gets out of the way so the results show. A
                    // blank query keeps focus - the search has already run reactively.
                    onSearch = {
                        if (field.text.isNotBlank()) {
                            record(field.text)
                            keyboard?.hide()
                        }
                    },
                    focusRequester = focusRequester,
                    modifier = Modifier.onFocusChanged { fieldFocused = it.hasFocus },
                )
            },
        )
        // Without this a refusal - the guest cap most of all - is silent.
        SavedTileMessages(savedTiles)

        if (!browsing && offered == null) {
            // The results header, two light rows: sub-aisles as underlined tabs on a hairline (navigation),
            // then one scrolling row of 36dp pill chips (Filters, Sort, On sale, each applied filter with
            // its ×), then a slim count line with "Clear all". Every chip keeps a 48dp target.
            if (aisleKey != null && subAisles.isNotEmpty()) {
                SubAisleTabs(
                    tabs = listOf(SubAisleTab(aisleKey, "All", null)) + subAisles.map { SubAisleTab(it.key, it.name, it.productCount) },
                    selectedKey = state.categoryKey,
                    onSelect = vm::applyCategory,
                )
            }

            var sorting by remember { mutableStateOf(false) }
            // The sale toggle is its own chip, so it is not repeated as a pill.
            val refinementPills = pills.filter { it.key != "sale" }
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
                contentPadding = PaddingValues(horizontal = EffySpacing.lg),
                modifier = Modifier.fillMaxWidth().padding(top = EffySpacing.xs),
            ) {
                item(key = "filters") {
                    ToolbarChip(
                        "Filters",
                        selected = pills.isNotEmpty(),
                        leading = Res.drawable.lucide_sliders_horizontal,
                        badge = pills.size,
                        onClick = { showFilters = true },
                    )
                }
                item(key = "sort") {
                    // The ordering the server applied - the requested one could misdescribe the list. Said only when it is not
                    // the list's own (best match for words, newest otherwise): "Sort" alone, else "Price: low to high".
                    val ownOrder = if (state.query.isBlank()) ProductSortOption.NEWEST else ProductSortOption.RELEVANCE
                    ToolbarChip(
                        if (state.sort == ownOrder) "Sort" else state.sort.label,
                        selected = state.sort != ownOrder,
                        leading = Res.drawable.lucide_arrow_up_down,
                        trailing = Res.drawable.lucide_chevron_down,
                        onClickLabel = "Change sort, now ${state.sort.label}",
                        onClick = { sorting = true },
                    )
                }
                if (!entrySaleOnly) {
                    item(key = "sale") {
                        ToolbarChip("On sale", selected = state.saleOnly, toggle = true, onClick = vm::toggleSale)
                    }
                }
                items(refinementPills, key = { it.key }) { pill ->
                    ToolbarChip(
                        pill.label,
                        selected = true,
                        trailing = Res.drawable.lucide_x,
                        onClickLabel = "Remove ${pill.label}",
                        onClick = { pill.remove(vm) },
                    )
                }
            }
            if (sorting) {
                SortSheet(
                    current = state.sort,
                    queryPresent = state.query.isNotBlank(),
                    onSelect = { sorting = false; vm.applySort(it) },
                    onDismiss = { sorting = false },
                )
            }

            // The count, and "Clear all" once something is applied - one slim line, not a 48dp row.
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg).heightIn(min = 32.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    when {
                        state.total != null -> "${state.total} ${if (state.total == 1) "result" else "results"}"
                        state.loading -> "Searching…"
                        else -> ""
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    // Announced, so a screen-reader user learns the set changed size.
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                )
                if (pills.isNotEmpty()) EffyTextLink("Clear all", onClick = vm::clearRefinements)
            }
        }

        when {
            offered != null -> SuggestionsList(
                typed = field.text.trim(),
                suggestions = offered,
                onSearch = ::searchFor,
                onAisle = { key ->
                    settle()
                    categories.firstOrNull { it.key == key }?.let(onAisle) ?: vm.applyCategory(key)
                },
                onSearchInAisle = { text, key ->
                    searchFor(text)
                    vm.applyCategory(key)
                },
                onProduct = { product -> settle(); openProduct(product.id, product.variantId.ifBlank { null }) },
            )

            browsing -> SearchStart(
                recents = recents,
                aisles = categories.filter { it.parentKey == null && it.productCount > 0 },
                saleCount = saleCount,
                onPickRecent = { text ->
                    field = TextFieldValue(text, TextRange(text.length))
                    vm.onQueryChange(text)
                    record(text)
                    keyboard?.hide()
                },
                onClearRecents = { container.clearRecentSearches() },
                onAisle = onAisle,
                onAllProducts = onAllProducts,
                onSale = onSale,
            )

            state.items.isEmpty() && state.loading -> SearchSkeleton()

            // A failure always offers a retry (it had none).
            state.failed ->
                EffyErrorState(
                    title = "We couldn’t load results",
                    body = "Please try again in a moment.",
                    onRetry = vm::retry,
                )

            state.items.isEmpty() ->
                EffyEmptyState(
                    title = if (state.query.isBlank()) "Nothing here yet" else "No results for “${state.query}”",
                    body = if (pills.isNotEmpty()) {
                        "Your filters may be too narrow - try removing one."
                    } else {
                        "Try a different search, or browse the store by aisle."
                    },
                    icon = Res.drawable.lucide_search,
                    // Narrow filters: take them off. Words that found nothing on the Search tab: start again from the aisles.
                    actionLabel = when {
                        pills.isNotEmpty() -> "Clear filters"
                        browsingTab && state.query.isNotBlank() -> "Browse the aisles"
                        else -> null
                    },
                    onAction = when {
                        pills.isNotEmpty() -> vm::clearRefinements
                        browsingTab && state.query.isNotBlank() -> ({
                            field = TextFieldValue("")
                            vm.onQueryChange("")
                        })
                        else -> null
                    },
                )

            else -> LazyVerticalGrid(
                state = gridState,
                columns = GridCells.Fixed(2),
                horizontalArrangement = Arrangement.spacedBy(ProductGridGutter),
                verticalArrangement = Arrangement.spacedBy(ProductGridRowGap),
                contentPadding = PaddingValues(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.xs, bottom = EffySpacing.lg + LocalBarRoom.current),
                modifier = Modifier.fillMaxSize().nestedScroll(collapse.connection),
            ) {
                items(state.items, key = { it.id }) { product ->
                    // `fillHeight` pins every price row in a row of results to the same baseline
                    // the tallest name in the row sets the height and the prices stay level.
                    EffyProductCard(
                        product,
                        { id -> openProduct(id, product.variantId.ifBlank { null }) },
                        modifier = Modifier.fillMaxHeight(),
                        fillHeight = true,
                        // Save from the tile, without opening the product first. Unlike
                        // web - which omits the control on `/search` alone, and only because the route
                        // had 0.1 KB of a 174 KB budget left - mobile carries it on every tile
                        // surface. There is no bundle to spend here, and this one screen IS search,
                        // browse, category and "see all", so omitting it would take the control off
                        // four surfaces at once.
                        imageOverlay = { TileSaveControl(product, savedTiles) },
                        cartQuantity = tileCart.quantityOf(product.variantId),
                        onCartQuantityChange = { tileCart.change(product, it) },
                    )
                }
                // While the next page loads: the tiles that are coming, in the grid's own shape - not a spinner line.
                if (state.loading && state.items.isNotEmpty()) {
                    items(2, key = { "more:$it" }) {
                        EffyLoading(label = if (it == 0) "Loading more results" else "") { EffyProductCardSkeleton() }
                    }
                }
            }
        }

        // The advanced filter bottom sheet.
        if (showFilters) {
            FilterSheet(
                state = state,
                onDismiss = { showFilters = false },
                onToggleSale = vm::toggleSale,
                onCategory = vm::applyCategory,
                onToggleBrand = vm::toggleBrand,
                onToggleAttribute = { key, value ->
                    vm.toggleAttribute(key, value)
                    container.analyticsDriver.capture(AnalyticsEvent.FilterApplied(key, "choice"))
                },
                onApplyPrice = vm::applyPrice,
                onApplyRange = { key, lo, hi ->
                    vm.applyRange(key, lo, hi)
                    container.analyticsDriver.capture(AnalyticsEvent.FilterApplied(key, "range"))
                },
                onClearAll = vm::clearRefinements,
            )
        }
    }
}

/**
 * What the field offers while the shopper types (2026-12-02): "Search for …" first, then the phrases and aisles the catalogue
 * suggests, then a few products with their prices - the part typed in bold. A phrase searches, an aisle opens, a phrase in an
 * aisle searches inside it, a product opens its page.
 */
@Composable
private fun SuggestionsList(
    typed: String,
    suggestions: SearchSuggestions,
    onSearch: (String) -> Unit,
    onAisle: (String) -> Unit,
    onSearchInAisle: (String, String) -> Unit,
    onProduct: (ProductCard) -> Unit,
) {
    // The server's first phrase is usually the typed words themselves; said once, as "Search for".
    val phrases = suggestions.phrases.filterNot { it.categoryKey == null && it.text.equals(typed, ignoreCase = true) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = EffySpacing.xxxl + LocalBarRoom.current)) {
        item(key = "search") {
            SuggestionRow(
                leading = { SuggestionGlyph(Res.drawable.lucide_search) },
                title = buildAnnotatedString { append("Search for “"); withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(typed) }; append("”") },
                onClick = { onSearch(typed) },
            )
        }
        items(phrases, key = { "phrase:${it.text}|${it.categoryKey}" }) { phrase ->
            val key = phrase.categoryKey
            SuggestionRow(
                leading = { SuggestionGlyph(if (key == null) Res.drawable.lucide_search else Res.drawable.lucide_shopping_basket) },
                title = highlighted(phrase.text, typed),
                supporting = when {
                    key == null -> null
                    phrase.opensAisle -> "Aisle"
                    else -> "in ${phrase.categoryName ?: "this aisle"}"
                },
                onClick = {
                    when {
                        key == null -> onSearch(phrase.text)
                        phrase.opensAisle -> onAisle(key)
                        else -> onSearchInAisle(phrase.text, key)
                    }
                },
            )
        }
        if (suggestions.products.isNotEmpty()) {
            item(key = "products-head") {
                StartCaption("Products", Modifier.padding(top = EffySpacing.md)) {}
            }
            items(suggestions.products, key = { "product:${it.id}" }) { product ->
                SuggestionRow(
                    leading = {
                        Box(Modifier.size(40.dp).clip(EffyStorefrontShape.small).background(EffySurface.tint)) {
                            ProductImage(product.imageUrl, product.name, Modifier.fillMaxSize())
                        }
                    },
                    title = highlighted(product.name, typed),
                    supporting = money(product.priceAmount, product.currency),
                    onClick = { onProduct(product) },
                )
            }
        }
    }
}

/** One suggestion: a glyph or picture, the words, an optional second line. */
@Composable
private fun SuggestionRow(leading: @Composable () -> Unit, title: AnnotatedString, onClick: () -> Unit, supporting: String? = null) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.row).clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        leading()
        EffyRowText(title, Modifier.weight(1f), detail = supporting, titleMaxLines = 2)
    }
}

@Composable
private fun SuggestionGlyph(icon: DrawableResource) {
    Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
    }
}

/** [text] with the first place [typed] appears in it, any case, in bold - the words the shopper has already given. */
private fun highlighted(text: String, typed: String): AnnotatedString = buildAnnotatedString {
    val at = if (typed.isBlank()) -1 else text.indexOf(typed, ignoreCase = true)
    if (at < 0) {
        append(text)
    } else {
        append(text.substring(0, at))
        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(text.substring(at, at + typed.length)) }
        append(text.substring(at + typed.length))
    }
}

/**
 * The Search tab's start page (2026-12-02): recent searches as chips (newest first, "Clear" removes them all), then the aisles
 * as a grid of four across - "On sale" first in Effy green, each aisle its picture (else its icon) in a squircle and its name - so the whole
 * store fits on one screen. "All products" sits on the aisles' caption.
 */
@Composable
private fun SearchStart(
    recents: List<RecentSearch>,
    aisles: List<Category>,
    saleCount: Int?,
    onPickRecent: (String) -> Unit,
    onClearRecents: () -> Unit,
    onAisle: (Category) -> Unit,
    onAllProducts: () -> Unit,
    onSale: () -> Unit,
) {
    // "On sale", then every aisle - one grid, four across.
    val cells: List<@Composable () -> Unit> = buildList {
        add {
            AisleCell(
                label = "On sale",
                icon = Res.drawable.lucide_tag,
                sale = true,
                description = saleCount?.let { "On sale, $it products" } ?: "On sale",
                onClick = onSale,
            )
        }
        aisles.forEach { aisle ->
            add {
                AisleCell(
                    label = aisle.name,
                    icon = categoryIcon(aisle.icon),
                    sale = false,
                    description = "${aisle.name}, ${aisle.productCount} products",
                    onClick = { onAisle(aisle) },
                    imageUrl = aisle.imageUrl,
                    imageWidths = aisle.imageWidths,
                )
            }
        }
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = EffySpacing.md, bottom = EffySpacing.xxxl + LocalBarRoom.current),
    ) {
        if (recents.isNotEmpty()) {
            item(key = "recent-head") {
                StartCaption("Recent searches") { EffyGhostButton("Clear", onClick = onClearRecents) }
            }
            item(key = "recents") {
                FlowRow(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg),
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
                    verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
                ) {
                    recents.forEach { recent -> RecentChip(recent.text) { onPickRecent(recent.text) } }
                }
            }
        }

        item(key = "aisles-head") {
            StartCaption("Browse the aisles", Modifier.padding(top = if (recents.isNotEmpty()) EffySpacing.xl else 0.dp)) {
                EffyTextLink("All products", onClick = onAllProducts)
            }
        }
        items(cells.chunked(AisleColumns), key = null) { row ->
            Row(
                Modifier.fillMaxWidth().padding(horizontal = EffySpacing.md, vertical = EffySpacing.s),
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs),
            ) {
                row.forEach { cell -> Box(Modifier.weight(1f)) { cell() } }
                repeat(AisleColumns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

private const val AisleColumns = 4

/** A recent search: a chip with the history glyph; a tap searches it again. */
@Composable
private fun RecentChip(text: String, onClick: () -> Unit) {
    Row(
        Modifier
            .heightIn(min = EffySize.chip)
            .clip(EffyShape.chip)
            .effyFrame(EffyShape.chip)
            .clickable(role = Role.Button, onClickLabel = "Search $text", onClick = onClick)
            .padding(horizontal = EffySpacing.md, vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
    ) {
        Icon(painterResource(Res.drawable.lucide_history), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** One aisle in the grid: its picture, else its icon, in Home's squircle (Effy green for "On sale") and its name under it, two lines at most. */
@Composable
private fun AisleCell(
    label: String,
    icon: DrawableResource,
    sale: Boolean,
    description: String,
    onClick: () -> Unit,
    imageUrl: String? = null,
    imageWidths: List<Int> = emptyList(),
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(EffyShape.card)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = description }
            .padding(vertical = EffySpacing.xs),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Home's tile (84 dp, picture 12 dp in), narrower where four do not fit.
        Box(
            Modifier.widthIn(max = 84.dp).fillMaxWidth().aspectRatio(1f).clip(CategoryWellShape)
                .background(if (sale) EffyRoles.brandMuted else EffySurface.tint),
        ) {
            CategoryPicture(
                imageUrl = imageUrl,
                imageWidths = imageWidths,
                size = 60.dp,
                modifier = Modifier.fillMaxSize().padding(12.dp),
                glyph = {
                    Icon(painterResource(icon), contentDescription = null, tint = if (sale) EffyRoles.brand else MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(30.dp))
                },
            )
        }
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = if (sale) EffyRoles.brand else MaterialTheme.colorScheme.onSurface,
            textAlign = TextAlign.Center,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** A caption over a part of the start page, with what can be done to that part at its end. */
@Composable
private fun StartCaption(text: String, modifier: Modifier = Modifier, action: @Composable () -> Unit) {
    Row(modifier.fillMaxWidth().padding(start = EffySpacing.lg, end = EffySpacing.xs), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        action()
    }
}

private data class SubAisleTab(val key: String, val label: String, val count: Int?)

/**
 * Sub-aisles as scrolling tabs: the label, its count in grey, and a 2dp underline under the
 * chosen one, on a hairline. Tabs, not chips - this row says where you are; the chips below refine.
 */
@Composable
private fun SubAisleTabs(tabs: List<SubAisleTab>, selectedKey: String?, onSelect: (String) -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        LazyRow(
            contentPadding = PaddingValues(horizontal = EffySpacing.s),
            modifier = Modifier.fillMaxWidth().selectableGroup(),
        ) {
            items(tabs, key = { it.key }) { tab ->
                val selected = tab.key == selectedKey
                Column(
                    modifier = Modifier
                        .heightIn(min = EffySize.target)
                        .selectable(selected = selected, role = Role.Tab) { onSelect(tab.key) }
                        .padding(horizontal = EffySpacing.md)
                        // The underline spans the label: the column is as wide as its widest child.
                        .width(IntrinsicSize.Max),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Bottom,
                ) {
                    Row(
                        modifier = Modifier.padding(top = EffySpacing.md, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            tab.label,
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium),
                            color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        tab.count?.let {
                            Text("$it", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Box(
                        Modifier
                            .height(2.dp)
                            .fillMaxWidth()
                            .clip(CircleShape)
                            .background(if (selected) MaterialTheme.colorScheme.onSurface else androidx.compose.ui.graphics.Color.Transparent),
                    )
                }
            }
        }
        EffyHairline(inset = false)
    }
}

/**
 * One refinement chip: a 36dp pill inside a 48dp touch target. Outlined at rest; solid black
 * when it is ON (a filter applied, sale on). An optional leading glyph, a count badge, and a trailing
 * chevron (opens a sheet) or × (removes it).
 */
@Composable
private fun ToolbarChip(
    label: String,
    selected: Boolean = false,
    leading: DrawableResource? = null,
    trailing: DrawableResource? = null,
    badge: Int = 0,
    toggle: Boolean = false,
    onClickLabel: String? = null,
    onClick: () -> Unit,
) {
    val interactions = remember { MutableInteractionSource() }
    val ink = if (selected) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurface
    Box(
        modifier = Modifier
            .heightIn(min = EffySize.target)
            .effyPress(interactions, 0.95f)
            .then(
                if (toggle) Modifier.toggleable(value = selected, interactionSource = interactions, indication = null, role = Role.Switch) { onClick() }
                else Modifier.clickable(interactionSource = interactions, indication = null, role = Role.Button, onClickLabel = onClickLabel, onClick = onClick),
            ),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = Modifier
                .height(36.dp)
                .clip(CircleShape)
                .background(if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.background)
                .border(1.dp, if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline, CircleShape)
                .padding(start = if (leading != null) 12.dp else 14.dp, end = if (trailing != null || badge > 0) 10.dp else 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            leading?.let { Icon(painterResource(it), contentDescription = null, tint = ink, modifier = Modifier.size(16.dp)) }
            Text(label, style = MaterialTheme.typography.labelLarge, color = ink, maxLines = 1)
            if (badge > 0) {
                Box(
                    Modifier.size(20.dp).clip(CircleShape).background(if (selected) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.primary),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "$badge",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                        color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onPrimary,
                    )
                }
            }
            trailing?.let { Icon(painterResource(it), contentDescription = null, tint = ink, modifier = Modifier.size(16.dp)) }
        }
    }
}

/** One applied filter: what it is called, and how to take it off. */
private class AppliedFilter(val key: String, val label: String, val remove: (SearchViewModel) -> Unit)

/** The applied filters, labelled as the facets name them. */
private fun appliedFilterPills(state: SearchUiState, aisleScoped: Boolean): List<AppliedFilter> = buildList {
    val facets = state.facetSet?.facets.orEmpty()
    fun labelOf(facetKey: String, value: String) =
        facets.firstOrNull { it.key == facetKey }?.options?.firstOrNull { it.value == value }?.label ?: value
    if (state.saleOnly) add(AppliedFilter("sale", "On sale") { it.toggleSale() })
    if (!aisleScoped) state.categoryKey?.let { key -> add(AppliedFilter("category", labelOf("category", key)) { it.applyCategory(null) }) }
    if (state.minPrice != null || state.maxPrice != null) {
        val label = listOfNotNull(state.minPrice?.let { "$$it" }, state.maxPrice?.let { "$$it" }).joinToString(" – ")
        add(AppliedFilter("price", if (state.maxPrice == null) "From $label" else if (state.minPrice == null) "Up to $label" else label) { it.applyPrice(null, null) })
    }
    state.brands.forEach { b -> add(AppliedFilter("brand:$b", labelOf("brand", b)) { it.toggleBrand(b) }) }
    state.attributes.forEach { (k, vs) -> vs.forEach { v -> add(AppliedFilter("attr:$k:$v", labelOf(k, v)) { it.toggleAttribute(k, v) }) } }
    state.ranges.forEach { (k, r) ->
        val facet = state.facetSet?.facets?.firstOrNull { it.key == k }
        val unit = facet?.range?.unit?.let { " $it" }.orEmpty()
        val words = when {
            r.min.isNotBlank() && r.max.isNotBlank() -> "${r.min}–${r.max}$unit"
            r.min.isNotBlank() -> "from ${r.min}$unit"
            else -> "up to ${r.max}$unit"
        }
        add(AppliedFilter("range:$k", "${facet?.label ?: k} $words") { it.applyRange(k, "", "") })
    }
}

/** "Sort by" (087 - every choice is a bottom sheet; no drop-down menus). */
@Composable
private fun SortSheet(
    current: ProductSortOption,
    queryPresent: Boolean,
    onSelect: (ProductSortOption) -> Unit,
    onDismiss: () -> Unit,
) {
    val options = ProductSortOption.entries.filter { it != ProductSortOption.RELEVANCE || queryPresent }
    EffySheet(title = "Sort by", onDismiss = onDismiss, cancelLabel = "Cancel") {
        Column(Modifier.selectableGroup()) {
            options.forEach { option ->
                EffyRadioRow(label = option.label, selected = option == current, onClick = { onSelect(option) })
            }
        }
    }
}

/** A content-shaped first-load placeholder - the grid that is coming, not a bare spinner. */
@Composable
private fun SearchSkeleton() {
    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
        horizontalArrangement = Arrangement.spacedBy(ProductGridGutter),
        verticalArrangement = Arrangement.spacedBy(ProductGridRowGap),
        contentPadding = ProductGridPadding,
        modifier = Modifier.fillMaxSize(),
        userScrollEnabled = false,
    ) {
        items(List(6) { it }) { EffyProductCardSkeleton() }
    }
}
