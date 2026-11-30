package com.effyshopping.driver.mobile.features.today.presentation

import com.effyshopping.driver.mobile.core.error.isFinal
import com.effyshopping.driver.mobile.core.platform.localDateIso
import com.effyshopping.driver.mobile.features.history.domain.History
import com.effyshopping.driver.mobile.features.history.domain.HistoryDay
import com.effyshopping.driver.mobile.core.offline.WriteOutcome
import com.effyshopping.driver.mobile.core.offline.ActionIds
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.presentation.userMessage
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.SetDuty
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.features.today.domain.GetToday
import com.effyshopping.driver.mobile.features.today.domain.Today
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.MutableStateFlow
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckAnswer
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Everything the Today home renders, in one immutable snapshot. Failures reach the UI as [message]. */
data class TodayUiState(
    val dutyStatus: DutyStatus = DutyStatus.OFF_DUTY,
    val today: Today? = null,
    val isLoading: Boolean = false,
    val isTogglingDuty: Boolean = false,
    val message: String? = null,
    /**
     * The offline write queue has existed since 049 and has never had an interface. A driver
     * in a basement loading dock - which is where this app is used - could not tell whether the app
     * was broken or the signal was.
     */
    val offline: Boolean = false,
    /** When the shown run was last read from the platform - the offline banner's "Last synced". */
    val syncedAtEpochMillis: Long? = null,
    /**
     * Distinct from [message], which today does double duty as both error text and informational
     * text - so a screen cannot tell a failed load from a note and renders both as a red line.
     */
    val loadFailed: Boolean = false,
    /** A "Return to hub" is being sent. */
    val isReturning: Boolean = false,
    /** Today's check of the vehicle held: asked while DUE, explained while unsafe. */
    val vehicleCheck: VehicleCheckStatus = VehicleCheckStatus.NONE,
    val vehicleLabel: String? = null,
    val isSubmittingCheck: Boolean = false,
    /** What was finished today, read from History once nothing is in hand. Null until it is known. */
    val doneToday: HistoryDay? = null,
)

/**
 * The phase-aware home. Owns the duty toggle and the Today read. When off
 * duty there is no work to load; going on duty loads Today. A per-action changeId makes the duty
 * request idempotent.
 */
class TodayViewModel(
    initialDuty: DutyStatus,
    private val getToday: GetToday,
    private val setDuty: SetDuty,
    private val newChangeId: () -> String,
    /** Flush the offline write queue - called on refresh, the natural "back online" moment. */
    private val syncFlush: suspend () -> Unit = {},
    /** "your work changed, or the channel just (re)connected: read now". Empty in tests. */
    private val liveChanges: Flow<Unit> = emptyFlow(),
    private val now: () -> Long = ::nowEpochMillis,
    /** Check the current run's failed parcels back in at the hub. Null in tests that do not care. */
    private val returnToHub: (suspend (runId: String, changeId: String) -> WriteOutcome)? = null,
    /** The vehicle check: its state when the screen opens, how to answer it, and how to re-read it. */
    initialVehicleCheck: VehicleCheckStatus = VehicleCheckStatus.NONE,
    initialVehicleLabel: String? = null,
    private val submitCheck: (suspend (changeId: String, answers: List<VehicleCheckAnswer>) -> VehicleCheckStatus)? = null,
    private val readMe: (suspend () -> Driver)? = null,
    private val getHistory: (suspend () -> History)? = null,
    private val todayIso: () -> String = { localDateIso(nowEpochMillis()) },
) : ViewModel() {
    private val ids = ActionIds(newChangeId)
    private val _state = MutableStateFlow(
        TodayUiState(dutyStatus = initialDuty, vehicleCheck = initialVehicleCheck, vehicleLabel = initialVehicleLabel),
    )
    val state = _state.asStateFlow()

    init {
        if (initialDuty == DutyStatus.ON_DUTY) refresh()
        viewModelScope.launch { liveChanges.collect { refreshQuietly() } }
    }

    /**
     * Work was assigned, reassigned, withdrawn or re-ordered. Re-read without the loading state - the
     * driver did nothing, so nothing should appear to be happening - and without touching a message
     * they have not dismissed. Skipped while a visible load is already running.
     */
    private suspend fun refreshQuietly() {
        val now = _state.value
        if (now.dutyStatus != DutyStatus.ON_DUTY || now.isLoading) return
        // The channel also speaks when it reconnects - the moment queued writes can be sent.
        // Until now they waited for the driver to pull to refresh on this one screen.
        runCatching { syncFlush() }
        // A dispatcher clearing an unsafe check is announced as work changing: read it back.
        if (now.vehicleCheck == VehicleCheckStatus.UNSAFE) {
            readMe?.let { me -> runCatching { me() }.onSuccess { d -> _state.update { it.copy(vehicleCheck = d.vehicleCheck, vehicleLabel = d.vehicleLabel) } } }
        }
        runCatching { getToday() }.onSuccess { fresh ->
            _state.update {
                it.copy(
                    today = fresh, loadFailed = false, offline = fresh.stale,
                    syncedAtEpochMillis = if (fresh.stale) it.syncedAtEpochMillis else now(),
                )
            }
            readDoneToday(fresh)
        }
    }

    /** Nothing in hand: what was finished today, from the record. A failed read says nothing. */
    private suspend fun readDoneToday(fresh: Today) {
        if (fresh.activeRunId != null || fresh.loadStep != null || fresh.toReturn != null || fresh.stale) return
        val read = getHistory ?: return
        runCatching { read() }.onSuccess { h -> _state.update { it.copy(doneToday = h.days.firstOrNull { d -> d.date == todayIso() }) } }
    }

    /**
     * Rev 2 - the screen is showing (again). The first time it loads with its loading state; every
     * time after, it re-reads quietly. A fallback: the driver's own writes already re-read every
     * work screen through `WorkChanges` (the server never announces a driver's change back to them).
     * This catches what slips past that - a write made before the app last closed, a missed signal.
     */
    fun shown() {
        if (_state.value.today == null) refresh() else viewModelScope.launch { refreshQuietly() }
    }

    fun refresh() {
        if (_state.value.dutyStatus != DutyStatus.ON_DUTY) return
        _state.update { it.copy(isLoading = true, message = null) }
        viewModelScope.launch {
            runCatching { syncFlush() } // drain any queued offline writes before re-reading
            try {
                val fresh = getToday()
                _state.update {
                    it.copy(
                        today = fresh, isLoading = false, loadFailed = false, offline = fresh.stale,
                        syncedAtEpochMillis = if (fresh.stale) it.syncedAtEpochMillis else now(),
                    )
                }
                readDoneToday(fresh)
            } catch (e: AppException) {
                // With nothing to show, a failed read is the error screen. It used to fall through
                // to the idle body, which told a driver whose run did not load "You're all caught up".
                _state.update {
                    // With a round already on screen, no connection is the offline banner over it.
                    val offline = e.error == AppError.Network && it.today != null
                    it.copy(
                        isLoading = false,
                        message = if (offline) null else e.error.userMessage(),
                        loadFailed = it.today == null,
                        offline = offline,
                    )
                }
            }
        }
    }

    /**
     * The driver is at the hub with the parcels from failed drops: return them all in one action.
     * Saved with no signal, it is done as far as the driver is concerned and the step goes at once.
     */
    fun returnParcels() {
        val toReturn = _state.value.today?.toReturn ?: return
        val send = returnToHub ?: return
        if (_state.value.isReturning) return
        _state.update { it.copy(isReturning = true, message = null) }
        val action = "return:${toReturn.runId}"
        viewModelScope.launch {
            try {
                val outcome = send(toReturn.runId, ids.of(action))
                ids.settled(action)
                _state.update { it.copy(isReturning = false, today = it.today?.copy(toReturn = null)) }
                if (outcome == WriteOutcome.SENT) refresh()
            } catch (e: AppException) {
                if (e.error.isFinal()) ids.settled(action)
                _state.update { it.copy(isReturning = false, message = e.error.userMessage()) }
            }
        }
    }

    /** Today's vehicle check, every item answered. Work comes once it is in (and nothing is unsafe). */
    fun submitVehicleCheck(answers: List<VehicleCheckAnswer>) {
        val send = submitCheck ?: return
        if (_state.value.isSubmittingCheck) return
        _state.update { it.copy(isSubmittingCheck = true, message = null) }
        val action = "vehicle-check"
        viewModelScope.launch {
            try {
                val result = send(ids.of(action), answers)
                ids.settled(action)
                _state.update { it.copy(isSubmittingCheck = false, vehicleCheck = result) }
                refresh()
            } catch (e: AppException) {
                if (e.error.isFinal()) ids.settled(action)
                _state.update { it.copy(isSubmittingCheck = false, message = e.error.userMessage()) }
            }
        }
    }

    fun toggleDuty() {
        if (_state.value.isTogglingDuty) return
        val goingOn = _state.value.dutyStatus == DutyStatus.OFF_DUTY
        _state.update { it.copy(isTogglingDuty = true, message = null) }
        viewModelScope.launch {
            try {
                val driver: Driver = setDuty(goingOn, newChangeId())
                _state.update {
                    it.copy(
                        dutyStatus = driver.dutyStatus,
                        isTogglingDuty = false,
                        vehicleCheck = driver.vehicleCheck,
                        vehicleLabel = driver.vehicleLabel,
                    )
                }
                if (driver.dutyStatus == DutyStatus.ON_DUTY) refresh()
                else {
                    _state.update { it.copy(today = null, loadFailed = false) }
                    }
            } catch (e: AppException) {
                _state.update { it.copy(isTogglingDuty = false, message = e.error.userMessage()) }
            }
        }
    }
}
