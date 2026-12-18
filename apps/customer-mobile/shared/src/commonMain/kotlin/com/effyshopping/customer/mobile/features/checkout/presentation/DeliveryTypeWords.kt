package com.effyshopping.customer.mobile.features.checkout.presentation

import com.effyshopping.customer.mobile.core.platform.melbourneOffsetSeconds
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.features.checkout.domain.OrderDelivery

/**
 * Who delivers an order - Effy, or a courier - and how this app says it.
 *
 * A mirror, not a source. These are `DELIVERY_TYPE_WORDS` in `packages/shared-types/src/delivery-type.ts`, the one
 * place they are written; `delivery-type.test.ts` reads this file and fails if a single character differs. Change the
 * TypeScript, then this. 133: an Effy order is said by its day, a courier order by its estimate - never a window, a
 * section or a parcel count.
 */
object DeliveryTypeWords {
    const val EFFY = "Delivered by Effy"
    const val COURIER = "Courier delivery"

    /**
     * Said when the server refuses a payment because who delivers is not what this screen showed. App-side wording
     * (the website has its own sentence for the same refusal); it says what to do and that nothing was taken.
     */
    const val TYPE_CHANGED = "How this order is delivered has changed. Please check the delivery option - you haven’t been charged."

    /** The line under "Courier delivery", at checkout and on the order alike: always the estimate, never a day. */
    fun courierLines(estimate: String): List<String> = listOf(DeliveryDayWords.courierSentence(estimate))
}

/** What a customer surface prints for an order's delivery. */
data class DeliverySummary(val heading: String, val lines: List<String>)

/**
 * How an order is delivered, in the words every customer surface prints - the Kotlin twin of `deliverySummary` in
 * `packages/shared-types/src/delivery-type.ts`, run against the same fixture (`DeliveryTypeFixture.kt`).
 *
 *  courier → "Courier delivery" · "Courier delivery - usually 3-5 business days"
 *  Effy → "Delivered by Effy" · "Arrives today" / "Arrives tomorrow" / "Arrives Fri 19 Dec" (relative to now)
 */
fun deliverySummary(
    delivery: OrderDelivery,
    nowEpochMillis: Long,
    offsetAt: (Long) -> Int = ::melbourneOffsetSeconds,
): DeliverySummary {
    if (delivery.type == DeliveryType.COURIER) {
        return DeliverySummary(DeliveryTypeWords.COURIER, DeliveryTypeWords.courierLines(delivery.courierEstimate.orEmpty()))
    }
    val lines = delivery.date?.let { listOf(DeliveryDayWords.arrivesLine(it, nowEpochMillis, offsetAt)) } ?: emptyList()
    return DeliverySummary(DeliveryTypeWords.EFFY, lines)
}
