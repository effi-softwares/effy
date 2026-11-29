package com.effyshopping.customer.mobile.features.notifications

import com.effyshopping.customer.mobile.features.notifications.domain.foldInbox

import com.effyshopping.customer.mobile.features.notifications.domain.InboxGrouping
import com.effyshopping.customer.mobile.features.notifications.domain.InboxItem
import kotlin.test.Test
import kotlin.test.assertEquals

/** Today / Yesterday / Earlier on Effy's clock, not the phone's (110 R21). Melbourne is UTC+11 in November. */
class InboxGroupingTest {
    private val melbourne: (Long) -> Int = { 11 * 3600 }
    private fun item(id: String, at: String) = InboxItem(id, "order_paid", "orders", false, "t", "b", null, at, false, null)

    // 2026-11-09 10:00 in Melbourne.
    private val now = 1_794_178_800_000L

    @Test
    fun groups_by_effy_day() {
        val groups = InboxGrouping.group(
            foldInbox(
                listOf(
                    item("today-early", "2026-11-08T13:30:00.000000Z"), // 00:30 on the 9th in Melbourne
                    item("yesterday", "2026-11-08T12:59:00.000000Z"), // 23:59 on the 8th
                    item("week", "2026-11-02T14:00:00.000000Z"), // the 3rd
                    item("earlier", "2026-11-02T12:00:00.000000Z"), // the 2nd
                ),
            ),
            now,
            melbourne,
        )
        assertEquals(
            listOf("Today" to listOf("today-early"), "Yesterday" to listOf("yesterday"), "Last 7 days" to listOf("week"), "Earlier" to listOf("earlier")),
            groups.map { g -> g.heading to g.rows.map { it.lead.id } },
        )
    }

    @Test
    fun says_the_time_today_and_yesterday_the_weekday_this_week_and_the_date_before() {
        assertEquals("12:30 am", InboxGrouping.timeLabel(item("x", "2026-11-08T13:30:00.000000Z"), now, melbourne))
        assertEquals("Fri", InboxGrouping.timeLabel(item("y", "2026-11-06T01:00:00.000000Z"), now, melbourne))
        assertEquals("1 Nov", InboxGrouping.timeLabel(item("z", "2026-11-01T01:00:00.000000Z"), now, melbourne))
    }

    @Test
    fun folds_an_order_under_its_newest_word_wherever_the_rest_are() {
        fun t(id: String, thread: String?) = InboxItem(id, "order_paid", "orders", false, "t", "b", null, "2026-11-08T00:00:00.000000Z", false, null, thread = thread)
        val rows = foldInbox(listOf(t("d", "order:1"), t("p", null), t("c", "order:2"), t("b", "order:1"), t("q", null), t("a", "order:1")))
        assertEquals(listOf("d" to listOf("b", "a"), "p" to emptyList(), "c" to emptyList(), "q" to emptyList()), rows.map { r -> r.lead.id to r.earlier.map { it.id } })
    }
}
