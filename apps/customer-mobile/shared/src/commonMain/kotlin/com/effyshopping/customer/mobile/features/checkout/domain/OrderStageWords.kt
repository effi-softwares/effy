package com.effyshopping.customer.mobile.features.checkout.domain

/**
 * The order's one word, as the website says it (pilot fix 16). The twin of `packages/shared-types/src/order-stage.ts`,
 * pinned to `order-stage.fixtures.json` by `order-stage.test.ts`. Change the TypeScript first, then copy it here.
 * A failed attempt, an order that couldn't be delivered (135) and a sent courier order (134) are not steps on the track: each is drawn where "On the way" is.
 */
object OrderStageWords {
    data class Words(val label: String, val note: String)

    private val BY_KEY: Map<String, Words> = mapOf(
        "confirmed" to Words("Confirmed", "We've received your payment"),
        "packing" to Words("Being packed", "Your order is being picked"),
        "scheduled" to Words("Scheduled", "Packed and waiting for its delivery time"),
        "on_the_way" to Words("On the way", "Out for delivery"),
        "delivered" to Words("Delivered", "Your order has arrived"),
        "attempt_failed" to Words("Delivery attempt failed", "We couldn't deliver it. We'll try again on the next delivery day."),
        "could_not_deliver" to Words("Couldn't be delivered", "We're refunding your items."),
        "sent_by_courier" to Words("Sent by courier", "On its way with the courier"),
    )

    /** A sent courier order (134): one link per tracking link, never counted, or this line when there is none. */
    const val TRACK_PARCEL = "Track parcel"
    const val TRACKING_BY_EMAIL = "Tracking will follow by email"

    /** The track, in order. */
    val TRACK: List<OrderStage> = listOf(OrderStage.Confirmed, OrderStage.Packing, OrderStage.Scheduled, OrderStage.OnTheWay, OrderStage.Delivered)

    private fun key(stage: OrderStage): String? = when (stage) {
        OrderStage.Confirmed -> "confirmed"
        OrderStage.Packing -> "packing"
        OrderStage.Scheduled -> "scheduled"
        OrderStage.OnTheWay -> "on_the_way"
        OrderStage.Delivered -> "delivered"
        OrderStage.AttemptFailed -> "attempt_failed"
        OrderStage.CouldNotDeliver -> "could_not_deliver"
        OrderStage.SentByCourier -> "sent_by_courier"
        OrderStage.Unknown -> null
    }

    /** Null for a stage this build cannot name. */
    fun of(stage: OrderStage): Words? = key(stage)?.let { BY_KEY[it] }

    /** The step it is drawn at; -1 when unknown. */
    fun step(stage: OrderStage): Int = when (stage) {
        OrderStage.AttemptFailed, OrderStage.CouldNotDeliver, OrderStage.SentByCourier -> TRACK.indexOf(OrderStage.OnTheWay)
        OrderStage.Unknown -> -1
        else -> TRACK.indexOf(stage)
    }
}
