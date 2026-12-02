package com.effyshopping.customer.mobile.features.catalog

import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.catalog.domain.HomeHeroSlide
import com.effyshopping.customer.mobile.features.catalog.presentation.posterAddressLine
import com.effyshopping.customer.mobile.features.catalog.presentation.posterNeedsLightIcons
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Home's poster (2026-12-02; 126 Home hero): the status-bar icons follow the words the server chose for the slide's colour - the
 * app never works them out - and the header says where the order goes.
 */
class HomePosterTest {
    private fun slide(darkInk: Boolean) = HomeHeroSlide(
        id = "s1", eyebrow = null, headline = "Fresh fruit", supporting = null, button = null, target = null,
        ground = if (darkInk) 0xFFF59E0B else 0xFF047857, darkInk = darkInk, glyph = "apple", pictureUrl = null,
    )

    @Test
    fun whiteWordsMeanLightStatusIcons() {
        assertTrue(posterNeedsLightIcons(slide(darkInk = false)))
    }

    @Test
    fun darkWordsMeanDarkStatusIcons() {
        assertFalse(posterNeedsLightIcons(slide(darkInk = true)))
    }

    @Test
    fun withNoSlideTheStatusIconsAreLightOnTheBlueHeader() {
        // US5: no showing slide - the plain blue header.
        assertTrue(posterNeedsLightIcons(null))
    }

    @Test
    fun theAddressIsItsNameThenItsFirstLine() {
        assertEquals("Work · 45 Toorak Road", posterAddressLine(address(label = "Work")))
        // No name of its own: its suburb.
        assertEquals("South Yarra · 45 Toorak Road", posterAddressLine(address(label = null)))
        assertEquals("South Yarra · 45 Toorak Road", posterAddressLine(address(label = "  ")))
    }

    private fun address(label: String?) = SavedAddress(
        id = "a1", label = label, recipientName = "Sam", phone = null, line1 = "45 Toorak Road", line2 = null,
        city = "South Yarra", region = "VIC", postalCode = "3141", country = "AU", isDefault = true,
    )
}
