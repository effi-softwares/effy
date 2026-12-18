package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.commerce.contract.CoverageKind
import com.effyshopping.customer.mobile.commerce.contract.DeliveryFeeLineKind
import com.effyshopping.customer.mobile.commerce.contract.DeliveryQuoteDTO
import com.effyshopping.customer.mobile.commerce.contract.DeliveryRefusal
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The Kotlin half of the delivery wire contract. `apis/edge-api/commerce/src/wire.contract.test.ts` parses
 * this file, takes each `const val` and compares it with what the real mapper produces; here the same
 * literal must decode. Renaming a constant breaks that test: rename it there too. Money crosses as a 2-dp
 * decimal string.
 */
class DeliveryWireContractTest {

    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    companion object {
        // Read by the backend's wire.contract.test.ts, byte for byte. 133: an Effy address answers the next
        // day, the cut-off while that day is today, the days the customer may choose instead, and one fee.
        const val DELIVERY_QUOTE_WIRE =
            """{"postcode":"3121","serviced":true,"coverage":"effy","expiresAt":"2026-08-24T10:50:00+10:00","freeDeliveryRemainingAmount":"26.00","effy":{"nextDay":"2026-08-24","cutoffAt":"2026-08-24T11:00:00+10:00","choosableDays":["2026-08-24","2026-08-25","2026-08-27"],"fee":{"lines":[{"kind":"delivery","amount":"6.00"}],"totalAmount":"6.00"}}}"""

        // Read by the backend's wire.contract.test.ts, byte for byte.
        const val DELIVERY_QUOTE_COURIER_WIRE =
            """{"postcode":"7000","serviced":true,"coverage":"courier","expiresAt":"2026-08-24T10:50:00+10:00","freeDeliveryRemainingAmount":null,"courier":{"estimate":"usually 3-5 business days","fee":{"lines":[{"kind":"courier","amount":"23.00"}],"totalAmount":"23.00"}}}"""

        // Read by the backend's wire.contract.test.ts, byte for byte.
        const val DELIVERY_QUOTE_NO_DAY_WIRE =
            """{"postcode":"3121","serviced":false,"coverage":"none","expiresAt":"","refusal":"no_delivery_day"}"""
    }

    @Test
    fun `Kotlin decodes the server's Effy days, with every amount a String`() {
        val dto = json.decodeFromString<DeliveryQuoteDTO>(DELIVERY_QUOTE_WIRE)
        assertEquals(CoverageKind.Effy, dto.coverage)
        assertEquals("26.00", dto.freeDeliveryRemainingAmount)
        val effy = dto.effy!!
        assertEquals("2026-08-24", effy.nextDay)
        assertEquals("2026-08-24T11:00:00+10:00", effy.cutoffAt)
        assertEquals(listOf("2026-08-24", "2026-08-25", "2026-08-27"), effy.choosableDays)
        assertEquals("6.00", effy.fee.totalAmount)
        assertEquals(listOf(DeliveryFeeLineKind.Delivery to "6.00"), effy.fee.lines.map { it.kind to it.amount })
        assertNull(dto.courier)
    }

    @Test
    fun `Kotlin decodes a courier quote - the estimate and one courier line`() {
        val dto = json.decodeFromString<DeliveryQuoteDTO>(DELIVERY_QUOTE_COURIER_WIRE)
        val courier = dto.courier!!
        assertEquals("usually 3-5 business days", courier.estimate)
        assertEquals(listOf(DeliveryFeeLineKind.Courier to "23.00"), courier.fee.lines.map { it.kind to it.amount })
        assertNull(dto.effy)
    }

    @Test
    fun `no delivery day is said with its own refusal`() {
        val dto = json.decodeFromString<DeliveryQuoteDTO>(DELIVERY_QUOTE_NO_DAY_WIRE)
        assertFalse(dto.serviced)
        assertEquals(DeliveryRefusal.NoDeliveryDay, dto.refusal)
    }

    @Test
    fun `an address nobody delivers to says so`() {
        val dto = json.decodeFromString<DeliveryQuoteDTO>(
            """{"postcode":"3999","serviced":false,"coverage":"none","expiresAt":"","refusal":"address_not_covered"}""",
        )
        assertEquals(DeliveryRefusal.AddressNotCovered, dto.refusal)
        assertTrue(dto.effy == null && dto.courier == null)
    }
}
