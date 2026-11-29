package com.effyshopping.customer.mobile.features.notifications.domain

/** A row of the inbox: the newest thing said about an order, and the earlier ones under it (newest first). */
data class InboxRow(val lead: InboxItem, val earlier: List<InboxItem> = emptyList()) {
    /** Unread if anything in it is. */
    val read: Boolean get() = lead.read && earlier.all { it.read }
    val all: List<InboxItem> get() = listOf(lead) + earlier
    /** Stays the same as more is said about the order, so its place in the list does not jump. */
    val key: String get() = lead.thread ?: lead.id
}

/**
 * Loaded items (newest first) as rows: the first of a thread leads and the rest fold under it, whichever page they
 * arrived on; an item with no thread is its own row. The Kotlin twin of `foldInbox` in `@effy/shared-types` (123 R2).
 */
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

/** A short inbox - one page and few rows - needs no filters (`INBOX_SHORT_ROWS`). */
const val INBOX_SHORT_ROWS = 5
