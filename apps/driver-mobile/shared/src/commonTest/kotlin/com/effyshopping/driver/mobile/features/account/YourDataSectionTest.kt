package com.effyshopping.driver.mobile.features.account

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** 131: "Your account and data" is the privacy notice's own section, up to the next heading. */
class YourDataSectionTest {
    private val notice = """
        Intro.

        ## How long we keep it

        - 90 days.

        ## Your account and data

        Effy made your account.

        Email us to erase it sooner.

        ## Your employee record

        Other.
    """.trimIndent()

    @Test
    fun takesTheSectionUpToTheNextHeading() {
        assertEquals("Effy made your account.\n\nEmail us to erase it sooner.", legalSection(notice, YOUR_DATA_SECTION))
    }

    @Test
    fun aMissingSectionIsNull() {
        assertNull(legalSection("## Something else\n\nText", YOUR_DATA_SECTION))
    }
}
