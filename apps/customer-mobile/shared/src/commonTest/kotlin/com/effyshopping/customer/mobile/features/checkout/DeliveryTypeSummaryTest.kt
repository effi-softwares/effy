package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.core.time.EffyClock
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.features.checkout.domain.OrderDelivery
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliverySummary
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryTypeWords
import com.effyshopping.customer.mobile.features.checkout.presentation.deliverySummary
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * 133: this app says how an order is delivered in the same words as the website and the emailed receipt - every case
 * of the shared fixture, through this app's own `deliverySummary`. (That the constants in `DeliveryTypeWords.kt` are
 * the website's is held from the other side, by `packages/shared-types/src/delivery-type.test.ts`.)
 */
class DeliveryTypeSummaryTest {
    private val root = Json.parseToJsonElement(DELIVERY_TYPE_FIXTURE).jsonObject
    private val cases = root.getValue("cases").jsonArray

    private fun JsonObject.str(key: String): String? = this[key]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content

    @Test
    fun `every fixture case says what the website says`() {
        for (c in cases.map { it.jsonObject }) {
            val now = c.str("now")!!
            val d = c.getValue("input").jsonObject.getValue("delivery").jsonObject
            val delivery = OrderDelivery(
                type = if (d.str("type") == "courier") DeliveryType.COURIER else DeliveryType.EFFY,
                date = d.str("date"),
                courierEstimate = d.str("courierEstimate"),
            )
            val expect = c.getValue("expect").jsonObject
            val want = DeliverySummary(expect.str("heading")!!, expect.getValue("lines").jsonArray.map { it.jsonPrimitive.content })
            val at = assertNotNull(EffyClock.epochMillisOrNull(now))
            assertEquals(want, deliverySummary(delivery, at, melbourneOffset), c.str("name"))
        }
    }

    @Test
    fun `the fixture's words are these words`() {
        val words = root.getValue("words").jsonObject
        assertEquals(words.str("effy"), DeliveryTypeWords.EFFY)
        assertEquals(words.str("courier"), DeliveryTypeWords.COURIER)
    }
}
