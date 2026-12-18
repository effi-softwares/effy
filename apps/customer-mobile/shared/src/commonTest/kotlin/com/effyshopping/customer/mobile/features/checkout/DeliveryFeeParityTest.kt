package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.commerce.contract.DeliveryQuoteDTO
import com.effyshopping.customer.mobile.features.checkout.data.toDomain
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFee
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryFeeWords
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * 077 P25 - the app shows the same delivery lines as the website for the same quote. The fixtures are
 * [DeliveryWireContractTest]'s; customer-web's `DeliveryFeeLines.parity.test.tsx` renders them and asserts these exact
 * strings.
 */
class DeliveryFeeParityTest {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    /** How the checkout summary writes a line: the shared label, then the amount. */
    private fun shown(fee: DeliveryFee): List<String> = fee.lines.map { line ->
        val amount = if (line.amount.startsWith("-")) "−$${line.amount.removePrefix("-")}" else "$${line.amount}"
        "${DeliveryFeeWords.label(line.kind)}: $amount"
    }

    private fun quoteOf(wire: String) = json.decodeFromString<DeliveryQuoteDTO>(wire).toDomain()

    @Test
    fun `Effy's one fee, whichever day (133 - no surcharge)`() {
        assertEquals(listOf("Delivery: $6.00"), shown(quoteOf(DeliveryWireContractTest.DELIVERY_QUOTE_WIRE).fee!!))
    }

    @Test
    fun `a courier order's one line`() {
        assertEquals(listOf("Courier delivery: $23.00"), shown(quoteOf(DeliveryWireContractTest.DELIVERY_QUOTE_COURIER_WIRE).fee!!))
    }
}
