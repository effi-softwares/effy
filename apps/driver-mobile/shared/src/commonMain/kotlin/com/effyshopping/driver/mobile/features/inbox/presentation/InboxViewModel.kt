package com.effyshopping.driver.mobile.features.inbox.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.features.inbox.domain.InboxActions
import com.effyshopping.driver.mobile.features.inbox.domain.INBOX_SHORT_ROWS
import com.effyshopping.driver.mobile.features.inbox.domain.InboxItem
import com.effyshopping.driver.mobile.features.inbox.domain.InboxRow
import com.effyshopping.driver.mobile.features.inbox.domain.InboxTab
import com.effyshopping.driver.mobile.features.inbox.domain.foldInbox
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** The driver's inbox (110 US3). Immutable state; nothing here navigates - a tap returns the item to the shell. */
data class InboxUiState(
    val loading: Boolean = true,
    val loadFailed: Boolean = false,
    val pinned: List<InboxItem> = emptyList(),
    val items: List<InboxItem> = emptyList(),
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val tab: InboxTab = InboxTab.ALL,
) {
    val anyUnread: Boolean get() = pinned.any { !it.read } || items.any { !it.read }
    val empty: Boolean get() = !loading && !loadFailed && pinned.isEmpty() && items.isEmpty()
    /** One row per run (123). */
    val rows: List<InboxRow> get() = foldInbox(items)
    /** Tabs help only a long inbox: hidden for one short page, kept while one is chosen. */
    val showTabs: Boolean get() = loading || tab != InboxTab.ALL || nextCursor != null || rows.size + pinned.size > INBOX_SHORT_ROWS
}

/** An archive that can still be undone: the row, and every item it took with where each was. */
data class ArchivedRow(val lead: InboxItem, val pinned: List<IndexedValue<InboxItem>>, val items: List<IndexedValue<InboxItem>>)

class InboxViewModel(
    private val inbox: InboxActions,
    liveChanges: Flow<Unit>,
    private val onCount: (Int) -> Unit,
    private val track: (AnalyticsEvent) -> Unit,
    private val clearAppBadge: () -> Unit = {},
) : ViewModel() {

    private val _state = MutableStateFlow(InboxUiState())
    val state: StateFlow<InboxUiState> = _state.asStateFlow()
    private var opened = false

    init {
        load()
        viewModelScope.launch { liveChanges.collect { readFirstPage() } }
    }

    fun load() {
        _state.value = _state.value.copy(loading = true, loadFailed = false)
        viewModelScope.launch { if (!readFirstPage()) _state.value = _state.value.copy(loading = false, loadFailed = true) }
    }

    private suspend fun readFirstPage(): Boolean = try {
        val s = _state.value
        val page = inbox.page(s.tab)
        _state.value = s.copy(loading = false, loadFailed = false, pinned = page.pinned, items = page.items, nextCursor = page.nextCursor)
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

    private suspend fun markSeen() {
        val newest = newest() ?: run { clearAppBadge(); return }
        try {
            onCount(inbox.markSeen(newest))
            clearAppBadge()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
        }
    }

    private fun newest(): String? = (_state.value.pinned + _state.value.items).maxOfOrNull { it.createdAt }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore) return
        _state.value = s.copy(loadingMore = true)
        viewModelScope.launch {
            try {
                val page = inbox.page(s.tab, cursor)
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

    fun selectTab(tab: InboxTab) {
        if (_state.value.tab == tab) return
        _state.value = _state.value.copy(tab = tab, loading = true, loadFailed = false, pinned = emptyList(), items = emptyList(), nextCursor = null)
        viewModelScope.launch { if (!readFirstPage()) _state.value = _state.value.copy(loading = false, loadFailed = true) }
    }

    /** A tap: it, and everything said earlier about its run, is read at once and recorded in the background. */
    fun opened(item: InboxItem) {
        markLocallyRead(item)
        track(AnalyticsEvent.InboxItemOpened(item.type, item.category, fallback = item.destination == null))
        viewModelScope.launch { inbox.markRead(item.id) }
    }

    /** Swiped away: the whole row. Returns what [undo] needs. */
    fun archive(row: InboxRow): ArchivedRow? {
        val s = _state.value
        val ids = row.all.map { it.id }.toSet()
        val archived = ArchivedRow(row.lead, s.pinned.withIndex().filter { it.value.id in ids }, s.items.withIndex().filter { it.value.id in ids })
        if (archived.pinned.isEmpty() && archived.items.isEmpty()) return null
        _state.value = s.copy(pinned = s.pinned.filterNot { it.id in ids }, items = s.items.filterNot { it.id in ids })
        track(AnalyticsEvent.InboxItemArchived(row.lead.type, row.lead.category))
        viewModelScope.launch {
            try {
                inbox.archive(row.lead.id)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                putBack(archived)
            }
        }
        return archived
    }

    fun undo(archived: ArchivedRow) {
        putBack(archived)
        track(AnalyticsEvent.InboxArchiveUndone(archived.lead.type, archived.lead.category))
        viewModelScope.launch { runCatching { inbox.restore(archived.lead.id) } }
    }

    private fun putBack(a: ArchivedRow) {
        val s = _state.value
        val shown = (s.pinned + s.items).map { it.id }.toSet()
        fun List<InboxItem>.with(back: List<IndexedValue<InboxItem>>) = toMutableList().apply {
            for ((index, item) in back) if (item.id !in shown) add(index.coerceIn(0, size), item)
        }
        _state.value = s.copy(pinned = s.pinned.with(a.pinned), items = s.items.with(a.items))
    }

    fun markAllRead() {
        val newest = newest() ?: return
        val s = _state.value
        _state.value = s.copy(pinned = s.pinned.map { it.copy(read = true) }, items = s.items.map { it.copy(read = true) })
        track(AnalyticsEvent.InboxMarkedAllRead)
        viewModelScope.launch {
            try {
                onCount(inbox.readAll(newest))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                readFirstPage()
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
