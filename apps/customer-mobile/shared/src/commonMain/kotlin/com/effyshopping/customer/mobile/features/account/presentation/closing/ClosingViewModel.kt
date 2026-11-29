package com.effyshopping.customer.mobile.features.account.presentation.closing

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.observability.AnalyticsDriver
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.core.session.SessionManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class ClosingUiState(val working: Boolean = false, val restoring: Boolean = false, val error: String? = null)

/** The actions of the screens in front of the app (122). What they show is the session's own state. */
class ClosingViewModel(private val session: SessionManager, private val analytics: AnalyticsDriver) : ViewModel() {
    private val _state = MutableStateFlow(ClosingUiState())
    val state = _state.asStateFlow()

    fun shown() = analytics.capture(AnalyticsEvent.AccountRestoreShown)

    /** Explicit, never inferred from signing in. On success the session says so and this screen is replaced. */
    fun restore() = working(restoring = true) {
        try {
            session.restore()
            analytics.capture(AnalyticsEvent.AccountRestored)
        } catch (e: AppException) {
            val words = (e.error as? AppError.Validation)?.message
            _state.value = _state.value.copy(
                error = words ?: if (e.error == AppError.Network) "No connection. Check your network and try again."
                else "We couldn't restore it just now. Please try again.",
            )
            // Refused in words: the date has passed since this was shown. Show that instead.
            if (words != null) session.rereadClosure()
        }
    }

    fun signOut(then: () -> Unit) = working {
        session.signOutLocally()
        then()
    }

    fun finishRestored(then: () -> Unit) = working {
        session.finishRestored()
        then()
    }

    private fun working(restoring: Boolean = false, block: suspend () -> Unit) {
        if (_state.value.working) return
        _state.value = ClosingUiState(working = true, restoring = restoring)
        viewModelScope.launch {
            block()
            _state.value = _state.value.copy(working = false, restoring = false)
        }
    }
}
