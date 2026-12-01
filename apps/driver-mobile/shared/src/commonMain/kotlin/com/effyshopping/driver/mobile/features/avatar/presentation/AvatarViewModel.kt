package com.effyshopping.driver.mobile.features.avatar.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.features.driver.domain.ChooseAvatar
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

enum class AvatarProblem { OFFLINE, FAILED }

data class AvatarUiState(val saving: Boolean = false, val problem: AvatarProblem? = null, val saved: Boolean = false)

/** Saves the avatar a driver chose, and hands on the record that came back. */
class AvatarViewModel(private val chooseAvatar: ChooseAvatar, private val onDriver: (Driver) -> Unit) : ViewModel() {
    private val _state = MutableStateFlow(AvatarUiState())
    val state: StateFlow<AvatarUiState> = _state.asStateFlow()

    fun choose(avatar: String) {
        if (_state.value.saving || _state.value.saved) return
        _state.value = AvatarUiState(saving = true)
        viewModelScope.launch {
            _state.value = try {
                onDriver(chooseAvatar(avatar))
                AvatarUiState(saved = true)
            } catch (e: AppException) {
                AvatarUiState(problem = if (e.error == AppError.Network) AvatarProblem.OFFLINE else AvatarProblem.FAILED)
            }
        }
    }

    /** The screen has gone; opened again it starts over. */
    fun done() {
        _state.value = AvatarUiState()
    }

    fun clearProblem() {
        if (_state.value.problem != null) _state.value = AvatarUiState()
    }
}
