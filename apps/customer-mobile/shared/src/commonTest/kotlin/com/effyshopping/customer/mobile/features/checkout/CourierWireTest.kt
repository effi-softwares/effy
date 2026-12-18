package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.commerce.contract.CreateCheckoutIntentRequest
import com.effyshopping.customer.mobile.commerce.contract.DeliveryQuoteDTO
import com.effyshopping.customer.mobile.commerce.contract.OrderSummaryDTO
import com.effyshopping.customer.mobile.features.checkout.data.deliveryRefusalOrNull
import com.effyshopping.customer.mobile.features.checkout.data.toDomain
import com.effyshopping.customer.mobile.features.checkout.data.toRequest
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefusal
import com.effyshopping.customer.mobile.features.checkout.domain.ChosenDay
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoice
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.features.checkout.domain.OrderDelivery
import com.effyshopping.customer.mobile.features.checkout.domain.PlaceOrder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json

/**
 * The courier checkout at the wire (133): what the server sends for a courier address, what the app sends back (the
 * acceptance, never a day), and the refusal when they disagree.
 */
class CourierWireTest {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    companion object {
        /** What POST /commerce/v1/checkout/quote answers when a courier delivers (commerce `toQuoteDTO`). */
        const val COURIER_QUOTE_WIRE =
            """{"postcode":"7000","serviced":true,"coverage":"courier","expiresAt":"2026-10-09T12:20:00+11:00","freeDeliveryRemainingAmount":"11.00","courier":{"estimate":"usually 3-5 business days","fee":{"lines":[{"kind":"courier","amount":"9.00"}],"totalAmount":"9.00"}}}"""
    }

    @Test
    fun `a courier quote is a courier delivery with its fee - never a free Effy one with nothing to choose`() {
        val q = json.decodeFromString<DeliveryQuoteDTO>(COURIER_QUOTE_WIRE).toDomain()
        assertTrue(q.serviced)
        assertEquals(DeliveryType.COURIER, q.deliveryType)
        val courier = assertNotNull(q.courier)
        assertEquals("usually 3-5 business days", courier.estimate)
        assertEquals("9.00", q.fee?.totalAmount)
        assertEquals("11.00", q.freeDeliveryRemainingAmount)
        assertNull(q.effy)
    }

    @Test
    fun `the intent says which type the screen showed, the acceptance for a courier and the day for Effy`() {
        fun sent(order: PlaceOrder) = json.encodeToString(CreateCheckoutIntentRequest.serializer(), order.toRequest())
        val courier = sent(PlaceOrder(addressId = "a1", deliveryType = DeliveryType.COURIER, courierAccepted = true, shownLines = emptyList()))
        assertTrue(courier.contains(""""deliveryType":"courier""""), courier)
        assertTrue(courier.contains(""""courierAccepted":true"""), courier)
        assertFalse(courier.contains("deliveryDate"), courier)
        val effy = sent(
            PlaceOrder(addressId = "a1", deliveryType = DeliveryType.EFFY, deliveryDay = ChosenDay("2026-12-21", DeliveryChoice.CHOSEN), shownLines = emptyList()),
        )
        assertTrue(effy.contains(""""deliveryType":"effy""""), effy)
        assertTrue(effy.contains(""""deliveryDate":"2026-12-21""""), effy)
        assertTrue(effy.contains(""""deliveryChoice":"chosen""""), effy)
        assertFalse(effy.contains("courierAccepted"), effy)
    }

    @Test
    fun `the refusal when who delivers has changed carries the fresh quote`() {
        val wire = """{"type":"https://effyshopping.com/problems/conflict","title":"Conflict","status":409,"code":"delivery_type_changed","quote":$COURIER_QUOTE_WIRE}"""
        val refused = assertNotNull(deliveryRefusalOrNull(wire))
        assertEquals(DeliveryChoiceRefusal.DeliveryTypeChanged, refused.reason)
        assertEquals(DeliveryType.COURIER, refused.quote?.deliveryType)
    }

    @Test
    fun `an order in the list says who delivers it`() {
        fun row(extra: String) = json.decodeFromString<OrderSummaryDTO>(
            """{"id":"o1","orderNumber":"EFY-1","status":"paid","placedAt":null,"itemCount":2,"grandTotalAmount":"19.00","currency":"AUD"$extra}""",
        ).toDomain()
        assertEquals(OrderDelivery(DeliveryType.COURIER, null, "usually 3-5 business days"), row(""","delivery":{"type":"courier","date":null,"courierEstimate":"usually 3-5 business days"}""").delivery)
        assertEquals(OrderDelivery(DeliveryType.EFFY, "2026-12-18", null), row(""","delivery":{"type":"effy","date":"2026-12-18","courierEstimate":null}""").delivery)
    }

    @Test
    fun `the request carries the lines shown, and the item-unavailable refusal is decoded (133)`() {
        val sent = json.encodeToString(
            CreateCheckoutIntentRequest.serializer(),
            PlaceOrder(addressId = "a1", deliveryType = DeliveryType.EFFY, shownLines = listOf(com.effyshopping.customer.mobile.features.checkout.domain.ShownLine("v1", 2))).toRequest(),
        )
        assertTrue(sent.contains(""""shownLines":[{"quantity":2,"variantId":"v1"}]"""), sent)
        val refusal = """{"type":"https://effyshopping.com/problems/conflict","title":"Your cart changed","status":409,"code":"item_unavailable"}"""
        assertNotNull(com.effyshopping.customer.mobile.features.checkout.data.itemUnavailableOrNull(refusal))
        assertNull(com.effyshopping.customer.mobile.features.checkout.data.itemUnavailableOrNull("""{"code":"promotions_changed"}"""))
    }

    @Test
    fun `114 - only available lines with a quantity are shown as payable`() {
        val line = com.effyshopping.customer.mobile.features.cart.domain.GuestCartLine(
            variantId = "v1", productId = "p1", name = "Milk", imageUrl = null, unitPriceAmount = "1.00", currency = "AUD", quantity = 2, packageKey = "k",
        )
        val shown = com.effyshopping.customer.mobile.features.checkout.domain.shownLinesOf(
            listOf(line, line.copy(variantId = "v2", available = false), line.copy(variantId = "v3", quantity = 0)),
        )
        assertEquals(listOf(com.effyshopping.customer.mobile.features.checkout.domain.ShownLine("v1", 2)), shown)
    }
}
