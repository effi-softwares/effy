package com.effyshopping.customer.mobile.features.catalog

import com.effyshopping.customer.mobile.commerce.contract.BannerTarget as BannerTargetDTO
import com.effyshopping.customer.mobile.commerce.contract.TargetKind as Kind
import com.effyshopping.customer.mobile.commerce.contract.ProductBadge as ProductBadgeDTO
import com.effyshopping.customer.mobile.commerce.contract.CategoryIcon
import com.effyshopping.customer.mobile.commerce.contract.HomeHeroInk
import com.effyshopping.customer.mobile.commerce.contract.HomeHeroPictureDTO
import com.effyshopping.customer.mobile.commerce.contract.HomeHeroSlideDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontHomeDTO
import com.effyshopping.customer.mobile.commerce.contract.TargetClass
import com.effyshopping.customer.mobile.commerce.contract.StorefrontProductCardDTO
import com.effyshopping.customer.mobile.commerce.contract.StorefrontRailDTO
import com.effyshopping.customer.mobile.features.catalog.data.toDomain
import com.effyshopping.customer.mobile.features.catalog.data.heroPictureUrl
import com.effyshopping.customer.mobile.features.catalog.domain.BannerTarget
import com.effyshopping.customer.mobile.features.catalog.domain.HeroTarget
import com.effyshopping.customer.mobile.features.catalog.domain.ProductBadge
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CatalogMappersTest {

    @Test
    fun mapsProductCardIncludingImageAndBadges() {
        val dto = StorefrontProductCardDTO(
            available = true,
            badges = listOf(ProductBadgeDTO.OnSale, ProductBadgeDTO.New),
            brand = "Effy Farms",
            compareAtAmount = "8.00",
            currency = "AUD",
            id = "p1",
            imageURL = "https://signed/p1.jpg",
            name = "Milk",
            priceAmount = "5.00",
            priceVaries = false, variantID = "v1", variantCount = 1, ageRestricted = false,
        )

        val card = dto.toDomain()

        assertEquals("p1", card.id)
        assertEquals("Milk", card.name)
        assertEquals("Effy Farms", card.brand)
        assertEquals("https://signed/p1.jpg", card.imageUrl)
        assertEquals("5.00", card.priceAmount)
        assertEquals("8.00", card.compareAtAmount)
        assertTrue(card.available)
        assertEquals(listOf(ProductBadge.ON_SALE, ProductBadge.NEW), card.badges)
    }

    @Test
    fun mapsNullableFieldsToNull() {
        val dto = StorefrontProductCardDTO(
            available = true,
            badges = emptyList(),
            brand = null,
            compareAtAmount = null,
            currency = "AUD",
            id = "p2",
            imageURL = null,
            name = "Bread",
            priceAmount = "3.00",
            priceVaries = false, variantID = "v2", variantCount = 1, ageRestricted = false,
        )

        val card = dto.toDomain()

        assertNull(card.brand)
        assertNull(card.imageUrl)
        assertNull(card.compareAtAmount)
        assertTrue(card.badges.isEmpty())
    }

    @Test
    fun mapsHomeWithRails() {
        val home = StorefrontHomeDTO(
            hero = emptyList(),
            rails = listOf(
                StorefrontRailDTO(
                    key = "featured",
                    title = "Featured",
                    products = listOf(
                        StorefrontProductCardDTO(
                            available = true, badges = emptyList(), brand = null, compareAtAmount = null,
                            currency = "AUD", id = "p1", imageURL = null, name = "Milk", priceAmount = "5.00",
                            priceVaries = false, variantID = "v1", variantCount = 1, ageRestricted = false,
                        ),
                    ),
                ),
            ),
        ).toDomain()

        assertEquals(1, home.rails.size)
        assertEquals("Featured", home.rails.first().title)
        assertEquals("p1", home.rails.first().products.first().id)
    }
    @Test
    fun mapsEachTargetKind() {
        fun target(dto: BannerTargetDTO) = dto.toDomain()

        assertEquals(BannerTarget.Search, target(BannerTargetDTO(kind = Kind.Search)))
        assertEquals(BannerTarget.Sale, target(BannerTargetDTO(kind = Kind.Sale)))
        assertEquals(
            BannerTarget.Category("grocery"),
            target(BannerTargetDTO(kind = Kind.Category, categoryKey = "grocery")),
        )
        assertEquals(
            BannerTarget.Product("p1"),
            target(BannerTargetDTO(kind = Kind.Product, productID = "p1")),
        )
    }

    @Test
    fun aMalformedTargetCostsOneTapNotTheStorefront() {
        // The generator flattens the TS discriminated union into a kind + optional fields, so a
        // `category` with no categoryKey is representable on the wire and meaningless here.
        assertNull(
            BannerTargetDTO(kind = Kind.Category, categoryKey = null).toDomain(),
            "a malformed target must render the banner non-tappable, not throw and take Home with it",
        )
    }

    // 126 Home hero

    private fun slide(target: TargetClass? = null, ground: String = "#047857", picture: HomeHeroPictureDTO? = null) = HomeHeroSlideDTO(
        id = "s1", eyebrow = "This week", headline = "Fresh fruit", supporting = null, button = "Shop fruit", target = target,
        ground = ground, ink = HomeHeroInk.Dark, glyph = CategoryIcon.Apple, picture = picture,
    )

    @Test
    fun mapsASlideAsTheServerSaysIt() {
        val s = slide(target = TargetClass(kind = Kind.Search, query = "mango")).toDomain()!!
        assertEquals(HeroTarget.Search("mango"), s.target)
        assertEquals(0xFF047857, s.ground)
        assertTrue(s.darkInk)
        assertEquals("apple", s.glyph)
        assertEquals("Shop fruit", s.button)
    }

    @Test
    fun aTargetWithoutItsIdLeadsNowhereAndLosesItsButton() {
        val s = slide(target = TargetClass(kind = Kind.Category, categoryKey = null)).toDomain()!!
        assertNull(s.target)
        assertNull(s.button)
    }

    @Test
    fun aColourThatDoesNotParseCostsTheSlideNotHome() {
        assertNull(slide(ground = "green").toDomain())
    }

    @Test
    fun thePictureIsThe640CopyWhereItExists() {
        val url = "https://media.example.test/promotions/home-hero-s1/a.png"
        assertEquals("https://media.example.test/renditions/promotions/home-hero-s1/a/w640.webp", heroPictureUrl(url, listOf(160, 320, 640, 1280)))
        assertEquals(url, heroPictureUrl(url, emptyList()))
        // A drawing arrives as its largest copy with no widths: used as given, never the SVG.
        val copy = "https://media.example.test/renditions/promotions/home-hero-s1/b/w1280.webp"
        assertEquals(copy, slide(picture = HomeHeroPictureDTO(height = 300.0, url = copy, width = 400.0, widths = emptyList())).toDomain()!!.pictureUrl)
    }
}
