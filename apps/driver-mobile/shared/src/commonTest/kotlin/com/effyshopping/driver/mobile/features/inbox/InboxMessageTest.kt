package com.effyshopping.driver.mobile.features.inbox

import com.effyshopping.driver.mobile.core.push.DriverDestination
import com.effyshopping.driver.mobile.features.inbox.domain.InboxItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Somewhere to go: straight there. A message that leads only to Today, or anything with nowhere, opens on its own. */
class InboxMessageTest {
    private fun item(type: String, destination: DriverDestination? = DriverDestination.Today, imageUrl: String? = null) =
        InboxItem(
            id = "n1", type = type, category = "announcements", important = false, title = "T", body = "B",
            destination = destination, createdAt = "2026-11-11T00:00:00.000000Z", read = false, imageUrl = imageUrl,
        )

    @Test
    fun `a message that leads only to Today opens on its own, one that leads to a run goes there`() {
        assertFalse(item("driver_message").leadsSomewhere)
        assertTrue(item("driver_message", destination = DriverDestination.Route("r1")).leadsSomewhere)
    }

    @Test
    fun `a work notice goes straight where it leads, Today included, unless it names nowhere`() {
        assertTrue(item("route_assigned").leadsSomewhere)
        assertFalse(item("route_assigned", destination = null).leadsSomewhere)
    }

    @Test
    fun `the picture rides on the item`() {
        assertEquals("https://media.example.test/a.webp", item("driver_message", imageUrl = "https://media.example.test/a.webp").imageUrl)
    }
}
