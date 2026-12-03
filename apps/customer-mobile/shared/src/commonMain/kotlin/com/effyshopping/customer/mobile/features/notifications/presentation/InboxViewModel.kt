package com.effyshopping.customer.mobile.features.notifications.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.notifications.domain.InboxActions
import com.effyshopping.customer.mobile.features.notifications.domain.InboxCategories
import com.effyshopping.customer.mobile.features.notifications.domain.InboxCategoryInfo
import com.effyshopping.customer.mobile.features.notifications.domain.InboxFilter
import com.effyshopping.customer.mobile.features.notifications.domain.InboxItem
import com.effyshopping.customer.mobile.features.notifications.domain.InboxRow
import com.effyshopping.customer.mobile.features.notifications.domain.foldInbox
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The inbox (110) - `ViewModel → UseCase → Repository`. Immutable state; the screen draws it and calls these
 * functions. Nothing here navigates: a tap returns the item, and the shell routes it with 109's router.
 */
data class InboxUiState(
    val loading: Boolean = true,
    val loadFailed: Boolean = false,
    val pinned: List<InboxItem> = emptyList(),
    val items: List<InboxItem> = emptyList(),
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val filter: InboxFilter = InboxFilter.ALL,
    val category: String? = null,
    /** The categories the shopper has items in - the chips between Unread and Archived. */
    val chips: List<InboxCategoryInfo> = emptyList(),
) {
    val anyUnread: Boolean get() = pinned.any { !it.read } || items.any { !it.read }
    val empty: Boolean get() = !loading && !loadFailed && pinned.isEmpty() && items.isEmpty()
    /** An empty list because of a filter (offer a way back), not because nothing was ever said. */
    val filtered: Boolean get() = filter != InboxFilter.ALL || category != null
    val archivedView: Boolean get() = filter == InboxFilter.ARCHIVED
    /** One row per order (123); pinned ones stay apart. */
    val rows: List<InboxRow> get() = foldInbox(items)
}

/**
 * A row archived, or restored from Archived, that can still be undone: every item it took, with where each was, and the
 * [request] that told the server - an Undo waits for it, or the server would undo before it had done.
 */
data class MovedRow(
    val lead: InboxItem,
    val archived: Boolean,
    val pinned: List<IndexedValue<InboxItem>>,
    val items: List<IndexedValue<InboxItem>>,
    val request: Job? = null,
)

class InboxViewModel(
    private val inbox: InboxActions,
    /** "your inbox changed, or the channel just (re)connected: read now". */
    liveChanges: Flow<Unit>,
    /** The bell takes the count an action answered, so it changes at once. */
    private val onCount: (Int) -> Unit,
    private val track: (AnalyticsEvent) -> Unit,
    /** Clears the phone's app-icon badge once the inbox has been seen (R8). */
    private val clearAppBadge: () -> Unit = {},
) : ViewModel() {

    private val _state = MutableStateFlow(InboxUiState())
    val state: StateFlow<InboxUiState> = _state.asStateFlow()
    private var opened = false

    init {
        load()
        viewModelScope.launch { liveChanges.collect { refresh() } }
    }

    fun load() {
        _state.value = _state.value.copy(loading = true, loadFailed = false)
        viewModelScope.launch {
            if (!readFirstPage()) _state.value = _state.value.copy(loading = false, loadFailed = true)
        }
    }

    /** Re-read the first page without clearing the screen (a live update). A failure keeps what is shown. */
    suspend fun refresh() {
        readFirstPage()
    }

    private suspend fun readFirstPage(): Boolean = try {
        val s = _state.value
        val page = inbox.page(s.filter, s.category)
        // The shopper chose another filter meanwhile: this answer is for a list no longer shown.
        if (_state.value.filter != s.filter || _state.value.category != s.category) return true
        _state.value = _state.value.copy(
            loading = false,
            loadFailed = false,
            pinned = page.pinned,
            items = page.items,
            nextCursor = page.nextCursor,
            chips = page.categories?.let { InboxCategories.chipsFor(it) } ?: s.chips,
        )
        onCount(page.unseenCount)
        if (!opened) {
            opened = true
            track(AnalyticsEvent.InboxOpened)
            markSeen()
        }
        true
    } catch (e: CancellationException) {
        throw e
    } catch (_: Throwable) {
        false
    }

    /** Opening the inbox clears the bell: everything up to the newest item shown is seen (FR-010). */
    private suspend fun markSeen() {
        val newest = newestCreatedAt() ?: run { clearAppBadge(); return }
        try {
            onCount(inbox.markSeen(newest))
            clearAppBadge()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // The bell stays as it was; the next open tries again.
        }
    }

    /** ISO strings with the same precision compare correctly as text. */
    private fun newestCreatedAt(): String? =
        (_state.value.pinned + _state.value.items).maxOfOrNull { it.createdAt }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore) return
        _state.value = s.copy(loadingMore = true)
        viewModelScope.launch {
            try {
                val page = inbox.page(s.filter, s.category, cursor)
                val now = _state.value
                val known = (now.pinned + now.items).map { it.id }.toSet()
                _state.value = now.copy(loadingMore = false, items = now.items + page.items.filter { it.id !in known }, nextCursor = page.nextCursor)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _state.value = _state.value.copy(loadingMore = false)
            }
        }
    }

    fun selectFilter(filter: InboxFilter) = reselect(filter, null)

    fun selectCategory(category: String) = reselect(InboxFilter.ALL, category)

    private fun reselect(filter: InboxFilter, category: String?) {
        val s = _state.value
        if (s.filter == filter && s.category == category) return
        // What is shown stays until the chosen list arrives - no skeleton for a list switch.
        _state.value = s.copy(filter = filter, category = category, loadFailed = false)
        viewModelScope.launch {
            if (!readFirstPage()) _state.value = _state.value.copy(loading = false, loadFailed = true)
        }
    }

    /**
     * A tap (FR-012): the item, and everything said earlier about its order (123), is read at once on screen and
     * recorded in the background; the caller then opens its
     * destination, or its detail sheet when this build does not know where it leads.
     */
    fun opened(item: InboxItem) {
        markLocallyRead(item)
        track(AnalyticsEvent.InboxItemOpened(item.type, item.category, fallback = item.destination == null))
        viewModelScope.launch { inbox.markRead(item.id) }
    }

    /** Swiped away (FR-016): the whole row. Returns what [undo] needs. */
    fun archive(row: InboxRow): MovedRow? = move(row, archived = true)

    /** Swiped in Archived: back to the inbox. */
    fun restore(row: InboxRow): MovedRow? = move(row, archived = false)

    private fun move(row: InboxRow, archived: Boolean): MovedRow? {
        val s = _state.value
        val ids = row.all.map { it.id }.toSet()
        val moved = MovedRow(
            lead = row.lead,
            archived = archived,
            pinned = s.pinned.withIndex().filter { it.value.id in ids },
            items = s.items.withIndex().filter { it.value.id in ids },
        )
        if (moved.pinned.isEmpty() && moved.items.isEmpty()) return null
        _state.value = s.copy(pinned = s.pinned.filterNot { it.id in ids }, items = s.items.filterNot { it.id in ids })
        if (archived) track(AnalyticsEvent.InboxItemArchived(row.lead.type, row.lead.category))
        val request = viewModelScope.launch {
            try {
                setArchived(row.lead.id, archived)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                undoLocally(moved) // It did not happen: put it back.
            }
        }
        return moved.copy(request = request)
    }

    /** Undo puts it all back exactly where and as it was (FR-017). */
    fun undo(moved: MovedRow) {
        undoLocally(moved)
        if (moved.archived) track(AnalyticsEvent.InboxArchiveUndone(moved.lead.type, moved.lead.category))
        viewModelScope.launch {
            moved.request?.join()
            runCatching { setArchived(moved.lead.id, !moved.archived) }
        }
    }

    private suspend fun setArchived(id: String, archived: Boolean) = if (archived) inbox.archive(id) else inbox.restore(id)

    private fun undoLocally(moved: MovedRow) {
        val s = _state.value
        val shown = (s.pinned + s.items).map { it.id }.toSet()
        fun List<InboxItem>.with(back: List<IndexedValue<InboxItem>>) = toMutableList().apply {
            // In their old order, so each index is right by the time it is used.
            for ((index, item) in back) if (item.id !in shown) add(index.coerceIn(0, size), item)
        }
        _state.value = s.copy(pinned = s.pinned.with(moved.pinned), items = s.items.with(moved.items))
    }

    /** Every item up to the newest shown becomes read - including ones not yet scrolled to (FR-014). */
    fun markAllRead() {
        val newest = newestCreatedAt() ?: return
        val s = _state.value
        _state.value = s.copy(pinned = s.pinned.map { it.copy(read = true) }, items = s.items.map { it.copy(read = true) })
        track(AnalyticsEvent.InboxMarkedAllRead)
        viewModelScope.launch {
            try {
                onCount(inbox.readAll(newest))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                refresh()
            }
        }
    }

    private fun markLocallyRead(opened: InboxItem) {
        val s = _state.value
        fun InboxItem.readIfSame() =
            if (id == opened.id || (opened.thread != null && thread == opened.thread && createdAt <= opened.createdAt)) copy(read = true) else this
        _state.value = s.copy(pinned = s.pinned.map { it.readIfSame() }, items = s.items.map { it.readIfSame() })
    }
}
