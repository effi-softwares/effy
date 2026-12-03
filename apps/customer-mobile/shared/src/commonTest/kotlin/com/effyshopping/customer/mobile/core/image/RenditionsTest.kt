package com.effyshopping.customer.mobile.core.image

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The cases of `packages/shared-types/src/media.fixtures.json`, copied (commonTest cannot read a file); a "throws" case is null here. */
class RenditionsTest {
    private val base = "https://media.dev.effyshopping.com"

    @Test
    fun matchesTheSharedFixtures() {
        assertEquals("$base/renditions/products/o1/t1/w320.webp", renditionUrl("$base/products/o1/t1.jpg", 320))
        assertEquals("$base/renditions/products/o1/t1/w160.webp", renditionUrl("$base/products/o1/t1.jpeg", 160))
        assertEquals("$base/renditions/products/o1/t1/w640.webp", renditionUrl("$base/products/o1/t1.png", 640))
        assertEquals("$base/renditions/products/o1/t1/w1280.webp", renditionUrl("$base/products/o1/t1.webp", 1280))
        assertEquals("$base/renditions/promotions/p9/abc/w320.webp", renditionUrl("$base/promotions/p9/abc.png", 320))
        assertEquals("$base/renditions/products/o%20w/t1/w320.webp", renditionUrl("$base/products/o%20w/t1.jpg", 320))
        assertEquals("$base/renditions/products/o1/t1/w1000.webp", renditionUrl("$base/products/o1/t1.jpg", 1000))
        assertNull(renditionUrl("$base/products/o1/t1.jpg", 0))
        assertNull(renditionUrl("$base/products/o1/t1.jpg", 1281))
        assertNull(renditionUrl("not a url", 320))
    }

    @Test
    fun picksTheSmallestCopyWideEnough() {
        val url = "$base/categories/c1/a.png"
        assertEquals("$base/renditions/categories/c1/a/w320.webp", pictureUrl(url, listOf(160, 320, 640, 1280), 216))
        assertEquals("$base/renditions/categories/c1/a/w640.webp", pictureUrl(url, listOf(640, 160, 320), 330))
        // Nothing wide enough: the largest copy, never the original.
        assertEquals("$base/renditions/categories/c1/a/w640.webp", pictureUrl(url, listOf(160, 320, 640), 900))
        // No copies yet: the original.
        assertEquals(url, pictureUrl(url, emptyList(), 216))
    }
}
