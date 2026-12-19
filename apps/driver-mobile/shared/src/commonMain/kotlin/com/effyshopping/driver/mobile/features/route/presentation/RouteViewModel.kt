package com.effyshopping.driver.mobile.features.route.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.error.isFinal
import com.effyshopping.driver.mobile.core.offline.ActionIds
import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.presentation.userMessage
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.features.route.domain.ArriveAtStop
import com.effyshopping.driver.mobile.features.route.domain.DeliverDrop
import com.effyshopping.driver.mobile.features.route.domain.FailDrop
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.GetRouteToday
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.PickUpAtStop
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** What a finished step leaves on screen: Delivered, Not delivered, or a pickup done. */
data class StepDone(
    val stopId: String,
    val kind: StopKind,
    /** Saved on the phone, sending when there's signal. */
    val queued: Boolean,
    val method: ProofMethod? = null,
    val reason: FailureReason? = null,
    val note: String? = null,
    val atEpochMillis: Long,
)

data class RouteUiState(
    val today: RouteToday? = null,
    val isLoading: Boolean = false,
    val loadFailed: Boolean = false,
    /** A step is being sent: its control shows it until it is answered. */
    val working: Boolean = false,
    val message: String? = null,
    val done: StepDone? = null,
) {
    val route: Route? get() = today?.current
}

/**
 * The route and its steps (135): arrive, pick up, deliver, not delivered. Every step has one changeId per action (a
 * second tap is the same write), works with no signal (saved, the stop reads as done), and re-reads the route after.
 * Re-reads when told the driver's work changed (`work`), never on a timer.
 */
class RouteViewModel(
    private val getToday: GetRouteToday,
    private val arriveAt: ArriveAtStop,
    private val pickUp: PickUpAtStop,
    private val deliverDrop: DeliverDrop,
    private val failDrop: FailDrop,
    newChangeId: () -> String,
    liveChanges: Flow<Unit> = emptyFlow(),
    private val now: () -> Long = ::nowEpochMillis,
    /** A step was taken: the screens showing work re-read (their own write is never announced back to them). */
    private val onStep: () -> Unit = {},
) : ViewModel() {
    private val ids = ActionIds(newChangeId)
    private val _state = MutableStateFlow(RouteUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch { liveChanges.collect { reread() } }
    }

    fun load() {
        if (_state.value.isLoading) return
        _state.update { it.copy(isLoading = true, message = null) }
        viewModelScope.launch {
            try {
                val fresh = getToday()
                _state.update { it.copy(today = fresh, isLoading = false, loadFailed = false) }
            } catch (e: AppException) {
                _state.update {
                    val offline = e.error == AppError.Network && it.today != null
                    it.copy(isLoading = false, loadFailed = it.today == null, message = if (offline) null else e.error.userMessage())
                }
            }
        }
    }

    /** Opened (again): the first time with its loading state, after that quietly. */
    fun shown() {
        if (_state.value.today == null) load() else viewModelScope.launch { reread() }
    }

    suspend fun reread() {
        if (_state.value.isLoading) return
        runCatching { getToday() }.onSuccess { fresh -> _state.update { it.copy(today = fresh, loadFailed = false) } }
    }

    fun arrive(stopId: String) = step("arrive:$stopId", StopKind.DROP, stopId, showDone = false) { id -> arriveAt(stopId, id) }

    fun pickup(stopId: String, missing: List<MissingPickup>) = step("pickup:$stopId", StopKind.PICKUP, stopId) { id -> pickUp(stopId, id, missing) }

    fun deliver(stopId: String, method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>) =
        step("deliver:$stopId", StopKind.DROP, stopId, done = { q -> StepDone(stopId, StopKind.DROP, q, method = method, note = note, atEpochMillis = now()) }) { id ->
            deliverDrop(stopId, id, method, bytes, note, handed)
        }

    fun fail(stopId: String, reason: FailureReason, note: String?, photo: ByteArray?) =
        step("fail:$stopId", StopKind.DROP, stopId, done = { q -> StepDone(stopId, StopKind.DROP, q, reason = reason, note = note, atEpochMillis = now()) }) { id ->
            failDrop(stopId, id, reason, note, photo)
        }

    /** The done view was left. */
    fun doneShown() {
        _state.update { it.copy(done = null) }
    }

    fun clearMessage() {
        _state.update { it.copy(message = null) }
    }

    private fun step(
        action: String,
        kind: StopKind,
        stopId: String,
        showDone: Boolean = true,
        done: (queued: Boolean) -> StepDone = { q -> StepDone(stopId, kind, q, atEpochMillis = now()) },
        send: suspend (changeId: String) -> WriteOutcome,
    ) {
        if (_state.value.working) return
        _state.update { it.copy(working = true, message = null) }
        viewModelScope.launch {
            try {
                val outcome = send(ids.of(action))
                ids.settled(action)
                _state.update { it.copy(working = false, done = if (showDone) done(outcome == WriteOutcome.QUEUED) else it.done) }
                onStep()
                reread()
            } catch (e: AppException) {
                if (e.error.isFinal()) ids.settled(action)
                _state.update { it.copy(working = false, message = e.error.userMessage()) }
                // A refusal can mean the route moved on without this phone: read what is true now.
                if (e.error.isFinal()) reread()
            }
        }
    }
}
