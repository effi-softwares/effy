package com.effyshopping.customer.mobile.features.catalog.data

import com.effyshopping.customer.mobile.commerce.contract.BannerTarget as BannerTargetDTO
import com.effyshopping.customer.mobile.commerce.contract.ShopperPromotionDTO
import com.effyshopping.customer.mobile.commerce.contract.FacetDTO
import com.effyshopping.customer.mobile.commerce.contract.FacetSetDTO
import com.effyshopping.customer.mobile.commerce.contract.TargetKind as Kind
import com.effyshopping.customer.mobile.commerce.contract.PromotionKind
import com.effyshopping.customer.mobile.commerce.contract.MediaDTO
import com.effyshopping.customer.mobile.commerce.contract.ProductAttributeGroupDTO
import com.effyshopping.customer.mobile.commerce.contract.PromotionDTO
import com.effyshopping.customer.mobile.commerce.contract.ProductBadge as ProductBadgeDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontCategoryDTO
import com.effyshopping.customer.mobile.commerce.contract.HomeHeroInk
import com.effyshopping.customer.mobile.commerce.contract.HomeHeroSlideDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontHomeDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontProductCardDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontProductDetailDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontRailDTO
import com.effyshopping.customer.mobile.features.catalog.domain.AttributeGroup
import com.effyshopping.customer.mobile.features.catalog.domain.AttributeItem
import com.effyshopping.customer.mobile.features.catalog.domain.Banner
import com.effyshopping.customer.mobile.features.catalog.domain.BannerTarget
import com.effyshopping.customer.mobile.features.catalog.domain.Category
import com.effyshopping.customer.mobile.features.catalog.domain.Facet
import com.effyshopping.customer.mobile.features.catalog.domain.FacetControl
import com.effyshopping.customer.mobile.features.catalog.domain.FacetOption
import com.effyshopping.customer.mobile.features.catalog.domain.FacetRange
import com.effyshopping.customer.mobile.features.catalog.domain.FacetSet
import com.effyshopping.customer.mobile.features.catalog.domain.HeroTarget
import com.effyshopping.customer.mobile.features.catalog.domain.HomeContent
import com.effyshopping.customer.mobile.features.catalog.domain.HomeHeroSlide
import com.effyshopping.customer.mobile.features.catalog.domain.Media
import com.effyshopping.customer.mobile.features.catalog.domain.PriceBounds
import com.effyshopping.customer.mobile.features.catalog.domain.ProductBadge
import com.effyshopping.customer.mobile.features.catalog.domain.ProductCard
import com.effyshopping.customer.mobile.features.catalog.domain.ProductDetail
import com.effyshopping.customer.mobile.features.catalog.domain.Promotion
import com.effyshopping.customer.mobile.features.catalog.domain.Rail
import com.effyshopping.customer.mobile.features.catalog.domain.Variant
import com.effyshopping.customer.mobile.features.catalog.domain.VariantOption
import com.effyshopping.customer.mobile.features.catalog.domain.VariantOptionValue

/**
 * Wire DTO → domain mappers. Kept as internal top-level functions so `commonTest` can exercise
 * them without a live client. The generated DTO enum is narrowed to the app's own [ProductBadge]; an
 * unknown badge the backend adds later is dropped (tolerant reader), never crashes.
 */

internal fun StorefrontProductCardDTO.toDomain(): ProductCard = ProductCard(
    id = id,
    name = name,
    brand = brand,
    imageUrl = imageURL,
    priceAmount = priceAmount,
    currency = currency,
    compareAtAmount = compareAtAmount,
    badges = badges.map { it.toDomain() },
    available = available,
    offerLabel = offer?.label,
    variantId = variantID,
    variantCount = variantCount.toInt(),
    priceVaries = priceVaries,
    unitPrice = unitPrice?.toDomain(),
    ageRestricted = ageRestricted,
)

internal fun ProductBadgeDTO.toDomain(): ProductBadge = when (this) {
    ProductBadgeDTO.OnSale -> ProductBadge.ON_SALE
    ProductBadgeDTO.New -> ProductBadge.NEW
}

/**
 * Map the wire's flattened target onto the domain's sealed one.
 *
 * A tolerant reader (versioning-policy rule 4). The generator flattens the TS discriminated union
 * into a `kind` enum plus optional fields, so a `category` with no `categoryKey` is representable on
 * the wire and meaningless here - it maps to `null`, and the banner renders non-tappable.
 *
 * Returning `null` rather than throwing is deliberate: a malformed target must cost the shopper one
 * tap, not the whole storefront.
 */
internal fun BannerTargetDTO.toDomain(): BannerTarget? = when (kind) {
    Kind.Search -> BannerTarget.Search
    Kind.Sale -> BannerTarget.Sale
    Kind.Category -> categoryKey?.let { BannerTarget.Category(it) }
    Kind.Product -> productID?.let { BannerTarget.Product(it) }
    Kind.Promotion -> promotionID?.let { BannerTarget.Promotion(it) }
}

internal fun PromotionDTO.toDomain(): Promotion = Promotion(
    id = id,
    title = title,
    subtitle = subtitle,
    imageUrl = imageURL,
    code = code,
    terms = terms,
    validity = validity,
)

internal fun StorefrontRailDTO.toDomain(): Rail = Rail(
    key = key,
    title = title,
    products = products.map { it.toDomain() },
)

/** A display group's promotion as a Home banner between sections, at [position] in the group's order. Drawn, never artwork. */
internal fun ShopperPromotionDTO.toBanner(position: Int): Banner = Banner(
    key = id,
    title = headline,
    subtitle = supportingLine,
    imageUrl = null,
    // An information banner (108) has no offer page: a tap goes to its target, and a gone target is not tappable.
    href = if (kind == PromotionKind.Banner) null else "/promotions/$id",
    position = position,
    code = code,
    terms = terms,
    target = target?.toDomain(),
    information = kind == PromotionKind.Banner,
    label = label,
    look = skin?.toLook(),
)

internal fun StorefrontHomeDTO.toDomain(): HomeContent = HomeContent(
    banners = emptyList(),
    rails = rails.map { it.toDomain() },
    heroSlides = hero.mapNotNull { it.toDomain() },
)

/**
 * 126: a slide as the poster draws it. A colour that does not parse costs that slide, never Home; a target missing its id leads
 * nowhere (no button), as a banner's does.
 */
internal fun HomeHeroSlideDTO.toDomain(): HomeHeroSlide? {
    val argb = groundArgb(ground) ?: return null
    val to = target?.let { t ->
        when (t.kind) {
            Kind.Search -> HeroTarget.Search(t.query?.takeIf { it.isNotBlank() })
            Kind.Sale -> HeroTarget.Sale
            Kind.Category -> t.categoryKey?.let { HeroTarget.Category(it) }
            Kind.Product -> t.productID?.let { HeroTarget.Product(it) }
            Kind.Promotion -> t.promotionID?.let { HeroTarget.Promotion(it) }
        }
    }
    return HomeHeroSlide(
        id = id,
        eyebrow = eyebrow?.takeIf { it.isNotBlank() },
        headline = headline,
        supporting = supporting?.takeIf { it.isNotBlank() },
        button = if (to == null) null else button,
        target = to,
        ground = argb,
        darkInk = ink == HomeHeroInk.Dark,
        glyph = glyph.value,
        pictureUrl = picture?.let { heroPictureUrl(it.url, it.widths.map(Double::toInt)) },
    )
}

/** `#RRGGBB` → opaque `0xFFRRGGBB`; anything else → null. */
internal fun groundArgb(hex: String): Long? =
    hex.takeIf { Regex("^#[0-9A-Fa-f]{6}$").matches(it) }?.substring(1)?.toLong(16)?.or(0xFF000000L)

/** The poster's picture is about 140dp: the 640 px copy where it exists (`renditionUrl`'s rule), else the address given. */
internal fun heroPictureUrl(url: String, widths: List<Int>): String {
    if (640 !in widths) return url
    val scheme = url.indexOf("://")
    val slash = if (scheme < 0) -1 else url.indexOf('/', scheme + 3)
    if (slash < 0) return url
    val stem = url.substring(slash + 1).substringBeforeLast('.')
    return "${url.substring(0, slash)}/renditions/$stem/w640.webp"
}

internal fun StorefrontCategoryDTO.toDomain(): Category = Category(
    productCount = productCount.toInt(),
    imageUrl = imageURL,
    key = key,
    name = name,
    parentKey = parentKey,
    depth = depth.toInt(),
    isLeaf = isLeaf,
    icon = icon,
    imageWidths = imageWidths.orEmpty().map(Double::toInt),
)

internal fun MediaDTO.toDomain(): Media = Media(imageUrl = imageURL, alt = alt)

internal fun ProductAttributeGroupDTO.toDomain(): AttributeGroup = AttributeGroup(
    groupLabel = groupLabel,
    items = items.map { AttributeItem(label = it.label, value = it.value) },
)

internal fun StorefrontProductDetailDTO.toDomain(): ProductDetail = ProductDetail(
    card = ProductCard(
        id = id,
        name = name,
        brand = brand,
        imageUrl = imageURL,
        priceAmount = priceAmount,
        currency = currency,
        compareAtAmount = compareAtAmount,
        badges = badges.map { it.toDomain() },
        available = available,
        offerLabel = offer?.label,
        variantId = variantID,
        variantCount = variantCount.toInt(),
        priceVaries = priceVaries,
        unitPrice = unitPrice?.toDomain(),
        ageRestricted = ageRestricted,
    ),
    longDescription = longDescription,
    gallery = gallery.map { it.toDomain() },
    categoryPath = categoryPath,
    categoryKey = categoryKey,
    options = options.map { o ->
        VariantOption(
            id = o.id,
            position = o.position.toInt(),
            name = o.name,
            values = o.values.map { VariantOptionValue(id = it.id, value = it.value, position = it.position.toInt()) },
        )
    },
    variants = variants.map { v ->
        Variant(
            id = v.id,
            optionValueIds = v.optionValueIDS.getOrNull(0) to v.optionValueIDS.getOrNull(1),
            label = v.label,
            priceAmount = v.priceAmount,
            compareAtAmount = v.compareAtAmount,
            unitPrice = v.unitPrice?.toDomain(),
            available = v.available,
            imageUrl = v.imageURL,
            details = v.details.map { it.toDomain() },
        )
    },
    defaultVariantId = defaultVariantID,
)

// Facets

internal fun FacetSetDTO.toDomain(): FacetSet = FacetSet(
    priceBounds = priceBounds?.let { PriceBounds(min = it.min, max = it.max) },
    facets = facets.map { it.toDomain() },
)

internal fun FacetDTO.toDomain(): Facet = Facet(
    key = key,
    label = label,
    // `type.value` is the wire string; fromWire is tolerant of an unknown control (→ MULTI_SELECT).
    control = FacetControl.fromWire(type.value),
    options = options.map { FacetOption(value = it.value, label = it.label, count = it.count.toInt()) },
    range = range?.let { FacetRange(min = it.min, max = it.max, unit = it.unit) },
)
