package com.effyshopping.driver.mobile.core.presentation

import kotlin.test.Test
import kotlin.test.assertEquals

class DriverKitTest {
    /** A stop's six words (135), spelled once (Foundations: "one word, one look"). */
    @Test fun the_status_words_are_the_route_words() {
        assertEquals(
            listOf("Next", "To do", "Picked up", "Delivered", "Not delivered", "Taken off"),
            DriverStatus.entries.map { it.word },
        )
    }

    /** Offline first (it explains the rest), then waiting, then refused, then live paused. */
    @Test fun banners_stack_in_one_order() {
        assertEquals(
            listOf(DriverBanner.Offline, DriverBanner.Waiting, DriverBanner.Refused),
            driverBanners(offline = true, waiting = 2, refused = 1, livePaused = true),
        )
        assertEquals(
            listOf(DriverBanner.Waiting, DriverBanner.LivePaused),
            driverBanners(offline = false, waiting = 1, refused = 0, livePaused = true),
        )
        assertEquals(emptyList(), driverBanners(offline = false, waiting = 0, refused = 0, livePaused = false))
    }
}
