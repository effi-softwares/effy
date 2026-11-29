package com.effyshopping.customer.mobile.features.account.presentation.deletion

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.observability.AnalyticsDriver
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.account.domain.ClosedAccount
import com.effyshopping.customer.mobile.features.account.domain.ClosureChanged
import com.effyshopping.customer.mobile.features.account.domain.ClosurePreview
import com.effyshopping.customer.mobile.features.auth.domain.ResendVerdict
import com.effyshopping.customer.mobile.features.auth.domain.cooldownAfterSend
import com.effyshopping.customer.mobile.features.auth.domain.resendVerdict
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class DeletionUiState(
    val preview: ClosurePreview? = null,
    /** The code sheet is up, over the review screen. */
    val codeOpen: Boolean = false,
    val loading: Boolean = true,
    /** Sending a code, or deleting: one at a time. */
    val sending: Boolean = false,
    val deleting: Boolean = false,
    val maskedDestination: String? = null,
    val code: String = "",
    val sends: Int = 0,
    val resendRemaining: Int = 0,
    val error: String? = null,
    val info: String? = null,
) {
    val busy: Boolean get() = sending || deleting
    val resend: ResendVerdict get() = resendVerdict(sends, resendRemaining, busy)
}

/**
 * Deleting an account (boards 1, 2, 3, 7): review, then the code in a sheet over it. The last screen is the app's own root state, because the
 * account this ViewModel belongs to is gone by then.
 *
 * It knows nothing about where it is shown: an open account hosts it in the Account tab, a barred one at the root.
 */
class DeletionViewModel(
    private val readPreview: suspend () -> ClosurePreview,
    private val requestCode: suspend () -> String,
    private val close: suspend (String) -> ClosedAccount,
    private val onClosed: suspend (ClosedAccount) -> Unit,
    /** Already closing (asked for elsewhere): the session finds out and shows it. */
    private val onAlreadyClosing: suspend () -> Unit,
    private val analytics: AnalyticsDriver,
) : ViewModel() {
    private val _state = MutableStateFlow(DeletionUiState())
    val state = _state.asStateFlow()

    private var started = false

    /** Once per visit: turning the phone must not send someone with a code back to the first screen. */
    fun start() {
        if (started) return
        started = true
        analytics.capture(AnalyticsEvent.AccountDeletionStarted)
        load()
    }

    fun load() {
        viewModelScope.launch { readAgain() }
    }

    fun setCode(value: String) {
        _state.value = _state.value.copy(code = value, error = null)
    }

    /** Nothing has changed: the emailed code still works, and Continue shows the sheet again. */
    fun closeCode() {
        if (_state.value.busy) return
        _state.value = _state.value.copy(codeOpen = false, code = "", error = null, info = null)
    }

    /** Continue. A code still cooling down is not sent twice: the sheet it belongs to is shown again. */
    fun sendFirstCode() {
        val s = _state.value
        if (s.busy) return
        if (s.maskedDestination != null && s.resendRemaining > 0) {
            _state.value = s.copy(codeOpen = true, error = null)
            return
        }
        send(resend = false)
    }

    fun resendCode() {
        if (_state.value.resend == ResendVerdict.Allowed) send(resend = true)
    }

    private fun send(resend: Boolean) {
        _state.value = _state.value.copy(sending = true, error = null, info = null)
        viewModelScope.launch {
            guarded {
                val masked = requestCode()
                analytics.capture(AnalyticsEvent.AccountDeletionCodeSent(resend))
                _state.value = _state.value.copy(
                    codeOpen = true,
                    maskedDestination = masked,
                    code = "",
                    sends = _state.value.sends + 1,
                    resendRemaining = cooldownAfterSend(),
                    info = if (resend) "New code sent. Use the most recent email." else null,
                )
                viewModelScope.launch {
                    while (_state.value.resendRemaining > 0) {
                        delay(1_000)
                        _state.value = _state.value.copy(resendRemaining = _state.value.resendRemaining - 1)
                    }
                }
            }
            _state.value = _state.value.copy(sending = false)
        }
    }

    /** The irreversible step. A wrong code, or a payment going through, keeps the sheet open. */
    fun delete() {
        val s = _state.value
        if (s.busy) return
        _state.value = s.copy(deleting = true, error = null, info = null)
        viewModelScope.launch {
            guarded {
                val closed = close(_state.value.code)
                analytics.capture(AnalyticsEvent.AccountDeleted)
                onClosed(closed)
            }
            _state.value = _state.value.copy(deleting = false)
        }
    }

    private suspend fun guarded(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: ClosureChanged) {
            // An order is on its way, or it is already closing: show what is true now.
            readAgain()
        } catch (e: AppException) {
            _state.value = _state.value.copy(error = message(e.error))
        }
    }

    private suspend fun readAgain() {
        _state.value = _state.value.copy(loading = true, error = null)
        try {
            val preview = readPreview()
            _state.value = _state.value.copy(preview = preview, codeOpen = false, code = "")
            if (preview.activeRequest != null) onAlreadyClosing()
        } catch (e: AppException) {
            _state.value = _state.value.copy(error = message(e.error))
        }
        _state.value = _state.value.copy(loading = false)
    }

    private fun message(e: AppError): String = when (e) {
        is AppError.Validation -> e.message
        is AppError.RateLimited -> "Too many attempts. Please wait a little and try again."
        AppError.Network -> "No connection. Check your network and try again."
        AppError.Forbidden -> "This account can't be used."
        AppError.Unauthenticated -> "Please sign in again."
        else -> "Something went wrong. Try again."
    }
}
