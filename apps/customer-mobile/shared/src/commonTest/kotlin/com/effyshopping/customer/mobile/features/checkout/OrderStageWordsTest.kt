package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.features.checkout.domain.OrderStage
import com.effyshopping.customer.mobile.features.checkout.domain.OrderStageWords
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Pilot fix 16: the words are pinned to the website's by `order-stage.test.ts`; here, the steps. */
class OrderStageWordsTest {
    @Test
    fun every_known_stage_has_words_and_a_failed_attempt_sits_at_on_the_way() {
        for (s in OrderStage.entries.filter { it != OrderStage.Unknown }) kotlin.test.assertNotNull(OrderStageWords.of(s), s.name)
        assertEquals(listOf(0, 1, 2, 3, 4), OrderStageWords.TRACK.map { OrderStageWords.step(it) })
        assertEquals(OrderStageWords.step(OrderStage.OnTheWay), OrderStageWords.step(OrderStage.AttemptFailed))
        assertEquals("Delivery attempt failed", OrderStageWords.of(OrderStage.AttemptFailed)!!.label)
    }

    @Test
    fun an_unknown_stage_draws_nothing_reached() {
        assertNull(OrderStageWords.of(OrderStage.Unknown))
        assertEquals(-1, OrderStageWords.step(OrderStage.Unknown))
    }
}
