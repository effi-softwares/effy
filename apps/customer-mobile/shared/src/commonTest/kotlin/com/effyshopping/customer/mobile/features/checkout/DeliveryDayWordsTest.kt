package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.core.time.EffyClock
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryDayWords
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
 * 133: the app's day words are the website's - every case of `delivery-day.fixtures.json` (embedded as
 * [DELIVERY_DAY_FIXTURE]) through `DeliveryDayWords`.
 */
class DeliveryDayWordsTest {
    private val root = Json.parseToJsonElement(DELIVERY_DAY_FIXTURE).jsonObject
    private fun JsonObject.str(key: String): String? = this[key]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content
    private fun cases(key: String) = root[key]?.jsonArray?.map { it.jsonObject } ?: emptyList()

    @Test
    fun `arrives today, tomorrow or on a day - on Effy's clock`() {
        for (c in cases("arrives")) {
            val now = assertNotNull(EffyClock.epochMillisOrNull(c.str("now")!!))
            assertEquals(c.str("expect"), DeliveryDayWords.arrivesLine(c.str("date")!!, now, melbourneOffset), "${c.str("date")} at ${c.str("now")}")
        }
    }

    @Test
    fun `the countdown in whole minutes, and nothing at or after the cut-off`() {
        for (c in cases("countdown")) {
            val now = assertNotNull(EffyClock.epochMillisOrNull(c.str("now")!!))
            assertEquals(c.str("expect"), DeliveryDayWords.countdownLine(c.str("cutoffAt")!!, now), "${c.str("cutoffAt")} at ${c.str("now")}")
        }
    }

    @Test
    fun `the courier estimate, said as one`() {
        for (c in cases("courier")) assertEquals(c.str("expect"), DeliveryDayWords.courierSentence(c.str("estimate")!!))
    }

    @Test
    fun `a day in short words`() {
        for (c in cases("day")) assertEquals(c.str("expect"), DeliveryDayWords.formatDeliveryDay(c.str("date")!!))
    }
}

/** Melbourne's offset at an instant: AEDT (+11) from the first Sunday of October to the first Sunday of April (tests only). */
internal val melbourneOffset: (Long) -> Int = { epochMillis ->
    val day = EffyClock.melbourneDay(epochMillis) { 10 * 3600 }
    val (y, m, d) = day.split("-").map { it.toInt() }
    fun firstSunday(year: Int, month: Int): Int {
        val iso = "$year-${month.toString().padStart(2, '0')}-01"
        val weekday = EffyClock.formatDay(iso).take(3)
        val offset = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat").indexOf(weekday)
        return if (offset == 0) 1 else 8 - offset
    }
    val aedt = when {
        m in 5..9 -> false
        m in 11..12 || m in 1..3 -> true
        m == 10 -> d >= firstSunday(y, 10)
        else -> d < firstSunday(y, 4) // April
    }
    if (aedt) 11 * 3600 else 10 * 3600
}
