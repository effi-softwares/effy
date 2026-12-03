package com.effyshopping.customer.mobile.features.notifications

import com.effyshopping.customer.mobile.core.push.CustomerDestination
import com.effyshopping.customer.mobile.features.notifications.domain.InboxItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** A notification leads somewhere only when it names a place other than Home; a message from Effy (Home) is read for its words. */
class InboxMessageTest {
    private fun item(type: String, category: String, destination: CustomerDestination? = CustomerDestination.Orders, imageUrl: String? = null) =
        InboxItem(
            id = "n1", type = type, category = category, important = false, title = "T", body = "B",
            destination = destination, createdAt = "2026-11-11T00:00:00.000000Z", read = false, endsLabel = null, imageUrl = imageUrl,
        )

    @Test
    fun `a message from Effy with no link leads nowhere, and is a message`() {
        assertFalse(item("customer_message", "support", destination = CustomerDestination.Home).leadsSomewhere)
        assertTrue(item("customer_message", "important").isMessage)
    }

    @Test
    fun `an unknown destination leads nowhere, an order update leads to its order`() {
        assertFalse(item("order_paid", "orders", destination = null).leadsSomewhere)
        assertTrue(item("order_paid", "orders", destination = CustomerDestination.Order("o1")).leadsSomewhere)
        assertFalse(item("order_paid", "orders").isMessage)
    }

    @Test
    fun `the picture rides on the item`() {
        assertEquals("https://media.example.test/a.webp", item("customer_message", "important", imageUrl = "https://media.example.test/a.webp").imageUrl)
    }
}
