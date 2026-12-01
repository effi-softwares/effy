package com.effyshopping.mobile.kit.avatar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Why a choice was not saved: no connection (say so), or anything else (try again). */
enum class AvatarProblem { OFFLINE, FAILED }

data class AvatarChoiceState(val saving: Boolean = false, val problem: AvatarProblem? = null, val saved: Boolean = false)

/**
 * Saving the avatar someone chose (125), for both apps. [save] stores it and hands the fresh record on (the app's session);
 * [problemOf] says what a failure means to the person. A ViewModel outlives the page it serves (each app keeps one per kind
 * of page), so the page calls [done] as it goes ([rememberAvatarChoice] does it): opened again it starts over. A save still
 * running when the page goes reaches the record all the same, and changes nothing on a page opened later.
 *
 * [save] and [problemOf] live as long as this does: they may use the app's container, never anything of a page's.
 */
class AvatarChoiceViewModel(
    private val save: suspend (String) -> Unit,
    private val problemOf: (Exception) -> AvatarProblem,
) : ViewModel() {
    private val _state = MutableStateFlow(AvatarChoiceState())
    val state: StateFlow<AvatarChoiceState> = _state.asStateFlow()

    /** Which opening of the page a save belongs to. */
    private var opening = 0

    fun choose(id: String) {
        if (_state.value.saving || _state.value.saved) return
        val mine = opening
        _state.value = AvatarChoiceState(saving = true)
        viewModelScope.launch {
            val next = try {
                save(id)
                AvatarChoiceState(saved = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                AvatarChoiceState(problem = problemOf(e))
            }
            if (mine == opening) _state.value = next
        }
    }

    /** Another avatar came to the middle: whatever went wrong was about the last one. */
    fun clearProblem() {
        if (_state.value.problem != null) _state.value = AvatarChoiceState()
    }

    /** The page has gone; opened again it starts over. */
    fun done() {
        opening++
        _state.value = AvatarChoiceState()
    }
}

/** The [AvatarChoiceViewModel] for one kind of page ([key]), reset whenever that page leaves the screen. */
@Composable
fun rememberAvatarChoice(key: String, save: suspend (String) -> Unit, problemOf: (Exception) -> AvatarProblem): AvatarChoiceViewModel {
    val vm = viewModel(key = key) { AvatarChoiceViewModel(save, problemOf) }
    DisposableEffect(vm) { onDispose { vm.done() } }
    return vm
}
