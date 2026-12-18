package com.effyshopping.customer.mobile.features.checkout.presentation

import com.effyshopping.customer.mobile.core.platform.melbourneOffsetSeconds
import com.effyshopping.customer.mobile.core.time.EffyClock

/**
 * 133: the delivery day in words - the Kotlin twin of `DELIVERY_DAY_WORDS`, `arrivesLine`, `countdownLine`,
 * `courierSentence` and `formatDeliveryDay` in `packages/shared-types/src/delivery-day.ts`, the one place they are
 * written. `DeliveryDayWordsTest` runs these against the same fixture (`DeliveryDayFixture.kt`, a copy of
 * `delivery-day.fixtures.json`) and `delivery-day.test.ts` holds that copy to the source. Change the TypeScript first.
 *
 * Always Effy's clock (Melbourne), whatever the phone's zone.
 */
object DeliveryDayWords {
    const val TODAY = "Arrives today"
    const val TOMORROW = "Arrives tomorrow"
    const val ON = "Arrives {day}"
    const val COUNTDOWN = "Order within {time} for today"
    const val CHOOSE_ANOTHER = "Choose another day"
    const val COURIER = "Courier delivery - {estimate}"
    const val ACCEPT_COURIER = "Accept courier delivery"
    const val DAY_CHANGED = "Your delivery day has changed. Please check it before paying."
    const val DAY_FULL = "That day is now full. Please choose another day."
    const val NO_DELIVERY_DAY = "Sorry, there's no delivery day available right now."
    const val CHANGED_TITLE = "Your delivery day changed"
    const val CHANGED_BODY = "Tap to see the new day."

    /** "Fri 19 Dec" - no year. */
    fun formatDeliveryDay(isoDate: String): String = EffyClock.formatDay(isoDate)

    /** "Arrives today" / "Arrives tomorrow" / "Arrives Fri 19 Dec", relative to now on Effy's clock. */
    fun arrivesLine(isoDate: String, nowEpochMillis: Long, offsetAt: (Long) -> Int = ::melbourneOffsetSeconds): String {
        val day = EffyClock.epochDay(isoDate) ?: return ON.replace("{day}", isoDate)
        return when (day - EffyClock.epochDayAt(nowEpochMillis, offsetAt)) {
            0L -> TODAY
            1L -> TOMORROW
            else -> ON.replace("{day}", formatDeliveryDay(isoDate))
        }
    }

    /**
     * "Order within 1 h 20 m for today" until the cut-off; null at or after it, and under a whole minute (never "0 m").
     * "2 h" on the hour, "45 m" under an hour.
     */
    fun countdownLine(cutoffAtIso: String, nowEpochMillis: Long): String? {
        val cutoff = EffyClock.epochMillisOrNull(cutoffAtIso) ?: return null
        val left = (cutoff - nowEpochMillis).floorDiv(60_000L)
        if (left <= 0) return null
        val h = left / 60
        val m = left % 60
        val time = when {
            h == 0L -> "$m m"
            m == 0L -> "$h h"
            else -> "$h h $m m"
        }
        return COUNTDOWN.replace("{time}", time)
    }

    /** "Courier delivery - usually 3-5 business days": always the estimate, never a day. */
    fun courierSentence(estimate: String): String = COURIER.replace("{estimate}", estimate.trim())
}
