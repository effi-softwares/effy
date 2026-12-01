package com.effyshopping.customer.mobile.features.avatar.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.features.account.domain.ChooseAvatar
import com.effyshopping.customer.mobile.features.account.domain.Customer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

enum class AvatarProblem { OFFLINE, FAILED }

data class AvatarUiState(val saving: Boolean = false, val problem: AvatarProblem? = null, val saved: Boolean = false)

/** Saves the avatar a customer chose and hands on the record that came back ([onSaved]: the session, then Back). */
class AvatarViewModel(private val chooseAvatar: ChooseAvatar, private val onSaved: (Customer) -> Unit) : ViewModel() {
    private val _state = MutableStateFlow(AvatarUiState())
    val state: StateFlow<AvatarUiState> = _state.asStateFlow()

    fun choose(avatar: String) {
        if (_state.value.saving || _state.value.saved) return
        _state.value = AvatarUiState(saving = true)
        viewModelScope.launch {
            _state.value = try {
                val customer = chooseAvatar(avatar)
                onSaved(customer)
                AvatarUiState(saved = true)
            } catch (e: AppException) {
                AvatarUiState(problem = if (e.error == AppError.Network) AvatarProblem.OFFLINE else AvatarProblem.FAILED)
            }
        }
    }

    /** Another avatar came to the middle: whatever went wrong was about the last one. */
    fun clearProblem() {
        if (_state.value.problem != null) _state.value = AvatarUiState()
    }
}
