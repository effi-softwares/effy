package com.effyshopping.driver.mobile.features.history.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.presentation.userMessage
import com.effyshopping.driver.mobile.features.route.domain.GetHistory
import com.effyshopping.driver.mobile.features.route.domain.GetHistoryRoute
import com.effyshopping.driver.mobile.features.route.domain.HistoryDay
import com.effyshopping.driver.mobile.features.route.domain.RouteHistory
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HistoryUiState(
    /** Null until the first read. */
    val days: List<HistoryDay>? = null,
    val nextBefore: String? = null,
    val isLoading: Boolean = false,
    val loadingMore: Boolean = false,
    val message: String? = null,
    val detail: RouteHistory? = null,
    val detailLoading: Boolean = false,
    val detailMessage: String? = null,
)

/** History (135): the routes a driver drove, by day, and one route's stops as they ended. Counts only, never money. */
class HistoryViewModel(
    private val getHistory: GetHistory,
    private val getRoute: GetHistoryRoute,
    liveChanges: Flow<Unit> = emptyFlow(),
) : ViewModel() {
    private val _state = MutableStateFlow(HistoryUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch { liveChanges.collect { reloadQuietly() } }
    }

    fun load() {
        _state.update { it.copy(isLoading = true, message = null) }
        viewModelScope.launch {
            try {
                val page = getHistory()
                _state.update { it.copy(days = page.days, nextBefore = page.nextBefore, isLoading = false) }
            } catch (e: AppException) {
                _state.update { it.copy(isLoading = false, message = e.error.userMessage()) }
            }
        }
    }

    suspend fun reloadQuietly() {
        if (_state.value.isLoading) return
        runCatching { getHistory() }.onSuccess { page -> _state.update { it.copy(days = page.days, nextBefore = page.nextBefore) } }
    }

    fun loadMore() {
        val before = _state.value.nextBefore ?: return
        if (_state.value.loadingMore) return
        _state.update { it.copy(loadingMore = true) }
        viewModelScope.launch {
            try {
                val page = getHistory(before)
                _state.update { it.copy(days = it.days.orEmpty() + page.days, nextBefore = page.nextBefore, loadingMore = false) }
            } catch (e: AppException) {
                _state.update { it.copy(loadingMore = false, message = e.error.userMessage()) }
            }
        }
    }

    fun loadRoute(routeId: String) {
        if (_state.value.detail?.route?.routeId != routeId) _state.update { it.copy(detail = null) }
        _state.update { it.copy(detailLoading = true, detailMessage = null) }
        viewModelScope.launch {
            try {
                val detail = getRoute(routeId)
                _state.update { it.copy(detail = detail, detailLoading = false) }
            } catch (e: AppException) {
                _state.update { it.copy(detailLoading = false, detailMessage = e.error.userMessage()) }
            }
        }
    }
}
