package com.effyshopping.customer.mobile.features.notifications.domain

import com.effyshopping.customer.mobile.core.platform.melbourneOffsetSeconds
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryWindowText

/** A day heading in the inbox and the rows under it, newest first. */
data class InboxGroup(val heading: String, val rows: List<InboxRow>)

/**
 * Today / Yesterday / Last 7 days / Earlier on Effy's clock (110 R21, 123 R6), whatever the phone's zone. A row is filed
 * under its newest item's day. [offsetAt] is a parameter so the test does not depend on the host's timezone database.
 */
object InboxGrouping {
    private val HEADINGS = listOf("Today", "Yesterday", "Last 7 days", "Earlier")

    fun group(
        rows: List<InboxRow>,
        nowEpochMillis: Long,
        offsetAt: (Long) -> Int = ::melbourneOffsetSeconds,
    ): List<InboxGroup> {
        val byHeading = rows.groupBy { row ->
            val days = DeliveryWindowText.epochMillisOrNull(row.lead.createdAt)?.let { daysAgo(it, nowEpochMillis, offsetAt) }
            when {
                days == null -> "Earlier"
                days <= 0 -> "Today"
                days == 1L -> "Yesterday"
                days <= 6 -> "Last 7 days"
                else -> "Earlier"
            }
        }
        return HEADINGS.mapNotNull { h -> byHeading[h]?.let { InboxGroup(h, it) } }
    }

    /** "9:12 am" today and yesterday, "Fri" in the last seven days, "6 Nov" before that. */
    fun timeLabel(item: InboxItem, nowEpochMillis: Long, offsetAt: (Long) -> Int = ::melbourneOffsetSeconds): String {
        val at = DeliveryWindowText.epochMillisOrNull(item.createdAt) ?: return ""
        val days = daysAgo(at, nowEpochMillis, offsetAt)
        if (days <= 1) return DeliveryWindowText.formatMoment(at, at, offsetAt)
        val date = DeliveryWindowText.formatDay(DeliveryWindowText.melbourneDay(at, offsetAt)) // "Fri 6 Nov"
        return if (days <= 6) date.substringBefore(' ') else date.substringAfter(' ')
    }

    private fun daysAgo(at: Long, now: Long, offsetAt: (Long) -> Int) = dayNumber(now, offsetAt) - dayNumber(at, offsetAt)

    private fun dayNumber(epochMillis: Long, offsetAt: (Long) -> Int): Long {
        val local = epochMillis + offsetAt(epochMillis) * 1000L
        return if (local >= 0) local / 86_400_000L else -((-local + 86_400_000L - 1) / 86_400_000L)
    }
}
