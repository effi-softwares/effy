package com.effyshopping.driver.mobile.features.inbox.domain

import com.effyshopping.driver.mobile.core.push.DriverDestination

/**
 * The driver's notification inbox (110 US3): every notification about their work, whether or not a push reached the
 * phone. All, Unread, Work, From Effy (123) and Archived. `ViewModel → UseCase → Repository`.
 */
data class InboxItem(
    val id: String,
    val type: String,
    val category: String,
    val important: Boolean,
    val title: String,
    val body: String,
    /** Where it leads; null when this build does not know it. */
    val destination: DriverDestination?,
    /** ISO 8601 with microseconds, exactly as sent: the "seen up to" cut-off is built from it. */
    val createdAt: String,
    val read: Boolean,
    /** A message's picture (112): shown when it is opened. */
    val imageUrl: String? = null,
    /** The run it is about (123): everything about one run is one row. Null stands alone. */
    val thread: String? = null,
) {
    val isMessage: Boolean get() = type == "driver_message"

    val leadsSomewhere: Boolean get() = leadsSomewhere(type, destination)
}

/**
 * Somewhere to go, so a tap goes straight there - not when it names nowhere, nor a message from Effy that leads only to
 * Today (its words are the point): those open on their own in Notifications. The inbox and a tapped push both ask this.
 */
fun leadsSomewhere(type: String, destination: DriverDestination?): Boolean =
    destination != null && !(type == "driver_message" && destination == DriverDestination.Today)

data class InboxPage(val pinned: List<InboxItem>, val items: List<InboxItem>, val nextCursor: String?, val unseenCount: Int)

/** The tabs (123): [categories] is what the route's `category` is asked for; [filter] its `filter`. */
enum class InboxTab(val label: String, val filter: String? = null, val categories: String? = null) {
    ALL("All"),
    UNREAD("Unread", filter = "unread"),
    WORK("Work", categories = "work"),
    FROM_EFFY("From Effy", categories = "announcements,important"),
    ARCHIVED("Archived", filter = "archived"),
}

/** What sending a test found (123 US4). */
enum class TestResult { SENT, NO_PHONE, TOO_SOON, FAILED }

interface InboxRepository {
    suspend fun page(tab: InboxTab, cursor: String?): InboxPage
    suspend fun unseenCount(): Int
    suspend fun markSeen(before: String): Int
    suspend fun readAll(before: String): Int
    /** Archive or undo. Already gone counts as done. */
    suspend fun setArchived(id: String, archived: Boolean)
    /** The tap (109's route). Failures are swallowed - the screen still opens. */
    suspend fun markRead(id: String)
    /** A test to this driver's own phones. Never throws. */
    suspend fun sendTest(): TestResult
}

class InboxActions(private val repo: InboxRepository) {
    suspend fun page(tab: InboxTab, cursor: String? = null) = repo.page(tab, cursor)
    suspend fun unseenCount() = repo.unseenCount()
    suspend fun markSeen(before: String) = repo.markSeen(before)
    suspend fun readAll(before: String) = repo.readAll(before)
    suspend fun archive(id: String) = repo.setArchived(id, true)
    suspend fun restore(id: String) = repo.setArchived(id, false)
    suspend fun markRead(id: String) = repo.markRead(id)
    suspend fun sendTest() = repo.sendTest()
}

/** A row of the inbox: the newest thing said about a run, and the earlier ones under it (newest first). */
data class InboxRow(val lead: InboxItem, val earlier: List<InboxItem> = emptyList()) {
    val read: Boolean get() = lead.read && earlier.all { it.read }
    val all: List<InboxItem> get() = listOf(lead) + earlier
    val key: String get() = lead.thread ?: lead.id
}

/** Loaded items (newest first) as rows, a run's first item leading. The twin of `foldInbox` in `@effy/shared-types`. */
fun foldInbox(items: List<InboxItem>): List<InboxRow> {
    val rows = mutableListOf<InboxRow>()
    val at = mutableMapOf<String, Int>()
    for (item in items) {
        val index = item.thread?.let(at::get)
        if (index != null) {
            rows[index] = rows[index].copy(earlier = rows[index].earlier + item)
        } else {
            item.thread?.let { at[it] = rows.size }
            rows += InboxRow(item)
        }
    }
    return rows
}

/** A day heading and the rows under it, newest first. */
data class InboxGroup(val heading: String, val rows: List<InboxRow>)

/** Whole days from one calendar day (`2026-11-09`) to another; null when either is unreadable. */
fun daysBetween(from: String, to: String): Int? {
    fun epochDay(iso: String): Long? {
        val p = iso.split('-').mapNotNull { it.toIntOrNull() }
        if (p.size != 3) return null
        val (y0, m, d) = p
        val y = if (m <= 2) y0 - 1 else y0
        val era = (if (y >= 0) y else y - 399) / 400
        val yoe = y - era * 400
        val doy = (153 * (m + (if (m > 2) -3 else 9)) + 2) / 5 + d - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097L + doe - 719_468L
    }
    val a = epochDay(from) ?: return null
    val b = epochDay(to) ?: return null
    return (b - a).toInt()
}

/**
 * Today / Yesterday / Last 7 days / Earlier, by the day each row's newest item arrived (123 R6). [dayOf] is a parameter
 * so the test needs no clock.
 */
fun groupByDay(rows: List<InboxRow>, today: String, dayOf: (String) -> String?): List<InboxGroup> {
    val by = rows.groupBy { row ->
        val days = dayOf(row.lead.createdAt)?.let { daysBetween(it, today) }
        when {
            days == null -> "Earlier"
            days <= 0 -> "Today"
            days == 1 -> "Yesterday"
            days <= 6 -> "Last 7 days"
            else -> "Earlier"
        }
    }
    return listOf("Today", "Yesterday", "Last 7 days", "Earlier").mapNotNull { h -> by[h]?.let { InboxGroup(h, it) } }
}
