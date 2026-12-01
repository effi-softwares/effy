package com.effyshopping.driver.mobile.features.collection

import com.effyshopping.driver.mobile.features.collection.domain.CollectionRun
import com.effyshopping.driver.mobile.features.collection.domain.CollectionStop
import com.effyshopping.driver.mobile.features.collection.domain.EffyGroup
import com.effyshopping.driver.mobile.features.collection.domain.HubSplit
import com.effyshopping.driver.mobile.features.collection.domain.StopStatus
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * 082 P13 - the two groups a driver is shown at hub check-in: Effy's parcels, by the day and window each
 * is for, and the courier's. Only what goes out today is the driver's delivery run.
 */
class HubSplitTest {
    @Test
    fun effyParcelsAreGroupedByDayAndOnlyTodaysAreTheDeliveryRun() {
        val split = HubSplit(
            scannedTotal = 6, toCourier = 1,
            effy = listOf(
                EffyGroup("Today, 4 pm – 6 pm", 2, dueToday = true),
                EffyGroup("Thu 15 Oct, 10 am – 12 pm", 3, dueToday = false),
            ),
        )
        assertEquals(5, split.effyCount)
        assertEquals(2, split.dueToday)
        assertEquals(1, split.toCourier)
    }

    @Test
    fun nothingOfEffysShowsNoGroup() {
        val split = HubSplit(scannedTotal = 3, toCourier = 3, effy = emptyList())
        assertTrue(split.effy.isEmpty())
        assertEquals(0, split.dueToday)
    }

    /** 093: the hub takes nothing while a shop is still to come; one with nothing to give counts as done. */
    @Test
    fun theHubWaitsForEveryShop() {
        fun stop(id: String, status: StopStatus) = CollectionStop(id, 1, "Shop $id", "S$id", 1, status)
        val run = CollectionRun("r", "assigned", listOf(stop("a", StopStatus.COLLECTED), stop("b", StopStatus.ASSIGNED), stop("c", StopStatus.SHORT)))
        assertEquals(listOf("b"), run.toCollect.map { it.stopId })
        assertFalse(run.allCollected)
        assertTrue(run.copy(stops = run.stops.filter { it.stopId != "b" }).allCollected)
        assertFalse(run.copy(stops = emptyList()).allCollected)
    }
}
