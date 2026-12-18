package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.features.checkout.presentation.instructionsSummary
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.Handover
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.InstructionsDraft
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** What checkout's rows say: the instructions summed up, or nothing. (133: the day row's words are `DeliveryDayWords`'.) */
class CheckoutRowWordsTest {
    @Test
    fun instructionsAreSummedUpOrNothing() {
        assertNull(instructionsSummary(InstructionsDraft()))
        assertNull(instructionsSummary(InstructionsDraft(note = "   ")))
        assertEquals("Leave at the door", instructionsSummary(InstructionsDraft(Handover.LeaveAtDoor)))
        assertEquals("Meet at the door · Gate code 4321", instructionsSummary(InstructionsDraft(Handover.MeetAtDoor, "  Gate code 4321 ")))
    }
}
