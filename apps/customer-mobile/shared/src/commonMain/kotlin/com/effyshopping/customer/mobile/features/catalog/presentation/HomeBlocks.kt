package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.features.catalog.domain.Banner
import com.effyshopping.customer.mobile.features.catalog.domain.BannerPlacement
import com.effyshopping.customer.mobile.features.catalog.domain.Category
import com.effyshopping.customer.mobile.features.catalog.domain.HomeContent
import com.effyshopping.customer.mobile.features.catalog.domain.Rail

/**
 * Home's vertical sequence, resolved before anything is laid out: [composeHome] is one pure function from
 * data to an ordered list of [HomeBlock], so the rules are unit tests: the out-of-range clamp, skipping an
 * empty section (never a heading above nothing), omitting empty categories and banners, and the order
 * (categories above the merchandising).
 */
sealed interface HomeBlock {
    /** The category shortcut row. Present only when there is something to show. */
    data class Categories(val items: List<CategoryShortcut>) : HomeBlock

    /** One merchandising section - a titled, horizontally scrolling rail. */
    data class Section(val rail: Rail) : HomeBlock

    /**
     * One promotion between sections, full width (operator, 2026-12-02): never a list or a pager - the offers hero at the top is
     * Home's one thing that scrolls sideways.
     */
    data class Promo(val banner: Banner) : HomeBlock

    /**
     * The offers carousel, one block at a fixed point. A promotion is in it or between sections ([Promo]),
     * never both.
     */
    data class Offers(val banners: List<Banner>) : HomeBlock
}

/** How many banners the offers carousel carries: most shoppers never reach a carousel's last slide. */
const val MAX_OFFERS = 6

/**
 * One category shortcut.
 *
 * Deliberately carries NO icon. `data-model.md` §5 sketched `icon: DrawableResource`, but that
 * would drag a Compose resource type into the pure layer and make this whole function untestable in
 * `commonTest` - for a value the render site can resolve from [key] in one call. The icon is looked
 * up at render time by `categoryIcon(icon)`, which is itself pure and separately tested.
 */
data class CategoryShortcut(
    val key: String,
    val label: String,
    val icon: String? = null,
    /** The category's own picture; shown first, before [icon]. */
    val imageUrl: String? = null,
)

/**
 * Resolve [HomeContent] and the categories into Home's ordered blocks. Pure. Category shortcuts first, then
 * the sections in the server's order with promotions at their positions. The server owns section order:
 * nothing here sorts, renames or enumerates rails, so a new grouping needs no app release.
 */
fun composeHome(home: HomeContent, categories: List<Category>): List<HomeBlock> {
    // A section with nothing in it is omitted entirely, never rendered as a heading above
    // nothing. The server already drops empty rails; this is the belt to that pair of braces.
    val sections = home.rails.filter { it.products.isNotEmpty() }

    // Categories with something to sell (`productCount` counts a category's own products).
    val shortcuts = categories
        .filter { it.productCount > 0 }
        .map { CategoryShortcut(key = it.key, label = it.name, icon = it.icon, imageUrl = it.imageUrl) }

    // Exclusive placement: a banner is in the carousel OR between sections, never both.
    val carousel = home.banners
        .filter { it.placement == BannerPlacement.CAROUSEL }
        .sortedBy { it.position }
        .take(MAX_OFFERS)
    val inline = home.banners.filter { it.placement == BannerPlacement.INLINE }

    val (promoAt, overflow) = placeInGaps(inline, gaps = sections.size + 1)

    return buildList {
        // 087 (Main board): the offers carousel is the hero - the first thing on Home, above the aisles.
        // It answers "what is on offer?" before a shopper has to go looking. Absent entirely
        // when empty.
        if (carousel.isNotEmpty()) add(HomeBlock.Offers(carousel))

        if (shortcuts.isNotEmpty()) add(HomeBlock.Categories(shortcuts))

        // Position 0 sits above the first section.
        promoAt[0]?.let { add(HomeBlock.Promo(it)) }

        sections.forEachIndexed { index, rail ->
            add(HomeBlock.Section(rail))
            // Position n+1 sits after the (n+1)th section - this is what "between sections" means.
            promoAt[index + 1]?.let { add(HomeBlock.Promo(it)) }
        }

        // More promotions than gaps: the rest after the last section, one after another - shown, never dropped.
        overflow.forEach { add(HomeBlock.Promo(it)) }
    }
}

/**
 * One promotion per gap between sections ([gaps] of them: above the first, then after each). In position order, each takes its
 * own gap if free, else the next free one after it, else the nearest free one before it - so two promotions asking for one place
 * sit in neighbouring gaps rather than in a pager. A position out of range is clamped, never dropped: dropping it would mean a
 * mistyped number silently unpublishes a live promotion. What finds no gap at all is returned as overflow, in order.
 */
internal fun placeInGaps(banners: List<Banner>, gaps: Int): Pair<Map<Int, Banner>, List<Banner>> {
    val placed = mutableMapOf<Int, Banner>()
    val overflow = mutableListOf<Banner>()
    banners.sortedBy { it.position }.forEach { banner ->
        val wanted = banner.position.coerceIn(0, gaps - 1)
        val gap = (wanted until gaps).firstOrNull { it !in placed } ?: (wanted - 1 downTo 0).firstOrNull { it !in placed }
        if (gap != null) placed[gap] = banner else overflow += banner
    }
    return placed to overflow
}
