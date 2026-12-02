package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.features.checkout.domain.ChosenWindow
import com.effyshopping.customer.mobile.features.checkout.presentation.AnyTimeChoice
import com.effyshopping.customer.mobile.features.checkout.presentation.AsapView
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryChoiceWords
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryWindowWords
import com.effyshopping.customer.mobile.features.checkout.presentation.EffyDayView
import com.effyshopping.customer.mobile.features.checkout.presentation.EffyWindowLine
import com.effyshopping.customer.mobile.features.checkout.presentation.EffyWindowsView
import com.effyshopping.customer.mobile.features.checkout.presentation.chosenDeliveryWords
import com.effyshopping.customer.mobile.features.checkout.presentation.instructionsSummary
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.Handover
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.InstructionsDraft
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * What checkout's rows say (2026-12-01): the chosen delivery in `effyWindowsView`'s own words only, and nothing for a choice that
 * is no longer on offer - the shopper is asked again, never told a promise that has gone.
 */
class CheckoutRowWordsTest {
    private fun line(slot: String, date: String, label: String) = EffyWindowLine(slot, date, label, note = null, closed = false, surchargeAmount = null)

    private val view = EffyWindowsView(
        unavailable = null,
        sameDayTitle = "Same-day delivery",
        standardTitle = "Standard delivery",
        today = EffyDayView("2026-12-02", "Today", sentence = null, windows = listOf(line("s1", "2026-12-02", "2 pm – 4 pm"))),
        later = listOf(
            EffyDayView(
                "2026-12-03", "Thu 3 Dec", sentence = null,
                windows = listOf(line("s2", "2026-12-03", "10 am – 12 pm")),
                anyTime = AnyTimeChoice("any", "2026-12-03"),
            ),
        ),
        asap = AsapView(title = "As soon as possible", hint = "", estimate = "Usually within 2 days"),
    )

    @Test
    fun nothingChosenAsksForAChoice() {
        assertNull(chosenDeliveryWords(view, window = null, asap = false))
    }

    @Test
    fun eachChoiceIsSaidInThePickersOwnWords() {
        assertEquals(DeliveryChoiceWords("As soon as possible", "Usually within 2 days"), chosenDeliveryWords(view, null, asap = true))
        assertEquals(DeliveryChoiceWords("Today · 2 pm – 4 pm", "Same-day delivery"), chosenDeliveryWords(view, ChosenWindow("s1", "2026-12-02"), false))
        assertEquals(DeliveryChoiceWords("Thu 3 Dec", DeliveryWindowWords.ANY_TIME_DAY), chosenDeliveryWords(view, ChosenWindow("any", "2026-12-03"), false))
        assertEquals(DeliveryChoiceWords("Thu 3 Dec · 10 am – 12 pm", "Standard delivery"), chosenDeliveryWords(view, ChosenWindow("s2", "2026-12-03"), false))
    }

    @Test
    fun aChoiceNoLongerOfferedIsNotSaid() {
        assertNull(chosenDeliveryWords(view, ChosenWindow("gone", "2026-12-03"), false))
        assertNull(chosenDeliveryWords(view, ChosenWindow("s1", "2026-12-09"), false))
        assertNull(chosenDeliveryWords(view.copy(asap = null), null, asap = true))
    }

    @Test
    fun instructionsAreSummedUpOrNothing() {
        assertNull(instructionsSummary(InstructionsDraft()))
        assertNull(instructionsSummary(InstructionsDraft(note = "   ")))
        assertEquals("Leave at the door", instructionsSummary(InstructionsDraft(Handover.LeaveAtDoor)))
        assertEquals("Meet at the door · Gate code 4321", instructionsSummary(InstructionsDraft(Handover.MeetAtDoor, "  Gate code 4321 ")))
    }
}
