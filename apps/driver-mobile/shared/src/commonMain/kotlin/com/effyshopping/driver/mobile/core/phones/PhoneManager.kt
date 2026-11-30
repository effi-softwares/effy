package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.auth.AuthDriver
import com.effyshopping.driver.mobile.core.auth.AuthError
import com.effyshopping.driver.mobile.core.auth.AuthStep
import com.effyshopping.driver.mobile.core.presentation.isoToMillis
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** What stands between a signed-in driver and their work on an Effy phone. */
sealed interface Gate {
    /** Telling the platform who is on this phone. */
    data object Starting : Gate
    /** That could not be done; nothing of the driver's is shown until it is. */
    data class StartFailed(val offline: Boolean) : Gate
    /** After an email code: a first PIN, or the one they have. */
    data class Pin(val needs: NeedsPin) : Gate
    data object Locked : Gate
    /** Off the screen: nothing is drawn until we know whether to lock. */
    data object Covered : Gate
    data object Open : Gate
}

/** How a PIN typed at the lock was answered. */
sealed interface Unlock {
    data object Opened : Unlock
    data class Wrong(val triesLeft: Int) : Unlock
    /** Offline tries are used up: only the platform can say now. */
    data object NeedsSignal : Unlock
    /** The PIN is locked (or the sign-in is over): the phone must be handed over. */
    data object Ended : Unlock
    data object Failed : Unlock
}

/** How a PIN sign-in was answered. */
sealed interface PinSignIn {
    data object SignedIn : PinSignIn
    data class Refused(val answer: PhoneAnswer<Nothing>) : PinSignIn
    /** The PIN was right and Cognito did not finish: try again. */
    data object NotFinished : PinSignIn
}

/**
 * An Effy phone (124): set up once by back-office, then shared. Owns the sign-in by PIN, the lock and the session on this
 * phone; [HandOver] owns every way out. On a personal phone ([phone] null) it does nothing at all.
 */
class PhoneManager(
    private val store: PhoneStore,
    private val key: PhoneKey,
    private val verifier: PinVerifier,
    private val api: PhoneApi,
    private val auth: AuthDriver,
    private val facts: () -> PhoneFacts,
    private val now: () -> Long,
) {
    val phone: StateFlow<RegisteredPhone?> = store.phone

    private val _removed = MutableStateFlow(false)
    /** This phone was just removed: the screen says so once, until the driver moves on. */
    val removed: StateFlow<Boolean> = _removed.asStateFlow()

    private val _gate = MutableStateFlow<Gate>(Gate.Starting)
    val gate: StateFlow<Gate> = _gate.asStateFlow()

    /** The PIN just used to sign in, until the session has started and it can be remembered. Memory only. */
    private var typedPin: String? = null
    /** The driver whose gate is already decided in this run of the app: hearing of them again changes nothing. */
    private var decidedFor: String? = null
    private val starting = Mutex()

    val isShared: Boolean get() = store.phone.value != null

    // ---- setting up -----------------------------------------------------------------------------------------

    suspend fun register(code: String): PhoneAnswer<RegisteredPhone> {
        val publicKey = key.create() ?: return PhoneAnswer.Failed
        val answer = api.register(code, publicKey, facts())
        if (answer is PhoneAnswer.Ok) {
            store.register(answer.value)
            _removed.value = false
        } else {
            key.delete()
        }
        return answer
    }

    fun dismissRemoved() {
        _removed.value = false
    }

    /** Back-office removed this phone. It keeps nothing of having been one. */
    fun onRemoved() {
        key.delete()
        verifier.forget()
        typedPin = null
        decidedFor = null
        store.unregister()
        _removed.value = true
    }

    private fun <T> noticing(answer: PhoneAnswer<T>): PhoneAnswer<T> {
        if (answer is PhoneAnswer.Removed) onRemoved()
        return answer
    }

    // ---- signing in -----------------------------------------------------------------------------------------

    suspend fun roster(): PhoneAnswer<Roster> {
        val p = store.phone.value ?: return PhoneAnswer.Removed
        return noticing(api.roster(p.id)).also { if (it is PhoneAnswer.Ok) store.rename(it.value.phone.name) }
    }

    suspend fun signIn(driverId: String, pin: String): PinSignIn {
        val p = store.phone.value ?: return PinSignIn.Refused(PhoneAnswer.Removed)
        val answer = noticing(api.signIn(p.id, driverId, pin))
        if (answer !is PhoneAnswer.Ok) {
            @Suppress("UNCHECKED_CAST")
            return PinSignIn.Refused(answer as PhoneAnswer<Nothing>)
        }
        // A sign-in that never reached their record may have left its tokens; Cognito refuses a second one on top.
        runCatching { auth.signOut() }
        return when (val step = auth.signInWithTicket(answer.value.username, answer.value.ticket)) {
            is AuthStep.Done -> PinSignIn.SignedIn.also { typedPin = pin }
            is AuthStep.Failed -> if (step.error == AuthError.Network) PinSignIn.Refused(PhoneAnswer.Offline) else PinSignIn.NotFinished
            is AuthStep.NeedsOtp -> PinSignIn.NotFinished
        }
    }

    /**
     * A driver is signed in on this phone: the one it knows (opened again: locked, unless it was away only a moment) or a
     * new one (tell the platform, and find out whether a PIN is owed).
     */
    suspend fun onSignedIn(driverId: String) {
        val p = store.phone.value ?: return
        starting.withLock {
            if (decidedFor == driverId && typedPin == null) return
            val known = store.session
            if (known != null && known.driverId == driverId && typedPin == null) {
                val owed = store.needsPin
                _gate.value = when {
                    owed != null -> Gate.Pin(owed)
                    store.locked || LockPolicy.locksOnReturn(store.awaySinceMillis, now()) -> lockNow()
                    else -> Gate.Open
                }
                store.awaySinceMillis = null
                decidedFor = driverId
                return
            }
            _gate.value = Gate.Starting
            when (val a = noticing(api.startSession(p.id, facts().appVersion))) {
                is PhoneAnswer.Ok -> {
                    store.clearSession()
                    store.session = PhoneSession(a.value.sessionId, driverId, isoToMillis(a.value.endsAt) ?: (now() + FALLBACK_MILLIS))
                    val owed = when (a.value.needsPin) {
                        "choose" -> NeedsPin.CHOOSE
                        "enter" -> NeedsPin.ENTER
                        else -> null
                    }
                    store.needsPin = owed
                    val typed = typedPin
                    typedPin = null
                    if (owed == null && typed != null) verifier.remember(typed) else verifier.forget()
                    // No PIN owed but none typed in this run of the app: a sign-in that was cut short. Whoever holds the
                    // phone now types it - the platform's word that it was typed once is not that person.
                    _gate.value = when {
                        owed != null -> Gate.Pin(owed)
                        typed == null -> lockNow()
                        else -> Gate.Open
                    }
                    decidedFor = driverId
                }
                PhoneAnswer.Offline -> _gate.value = Gate.StartFailed(offline = true)
                else -> _gate.value = Gate.StartFailed(offline = false)
            }
        }
    }

    // ---- the PIN --------------------------------------------------------------------------------------------

    /** The PIN owed after an email code, checked by the platform. */
    suspend fun enterOwedPin(pin: String): PhoneAnswer<Unit> {
        val p = store.phone.value ?: return PhoneAnswer.Removed
        return noticing(api.checkPin(p.id, pin)).also { if (it is PhoneAnswer.Ok) pinKnown(pin) }
    }

    /** Account → Change your PIN: is this the one they have? Asked first, so a new one is not chosen for nothing. */
    suspend fun checkCurrentPin(pin: String): PhoneAnswer<Unit> {
        val p = store.phone.value ?: return PhoneAnswer.Removed
        return noticing(api.checkPin(p.id, pin))
    }

    /** A first PIN, a forgotten one replaced straight after an email code ([current] null), or a change in Account. */
    suspend fun choosePin(next: String, current: String?): PhoneAnswer<Unit> =
        noticing(api.writePin(next, current)).also { if (it is PhoneAnswer.Ok) pinKnown(next) }

    private fun pinKnown(pin: String) {
        if (!isShared) return
        verifier.remember(pin)
        store.needsPin = null
        store.offlineMisses = 0
        if (_gate.value is Gate.Pin) _gate.value = Gate.Open
    }

    // ---- the lock -------------------------------------------------------------------------------------------

    private fun lockNow(): Gate {
        store.locked = true
        return Gate.Locked
    }

    fun lock() {
        if (isShared && _gate.value == Gate.Open) _gate.value = lockNow()
    }

    /** The app has left the screen. */
    fun onAway() {
        if (!isShared || store.session == null) return
        if (store.awaySinceMillis == null) store.awaySinceMillis = now()
        if (_gate.value == Gate.Open) _gate.value = Gate.Covered
    }

    /** The app is back on screen. */
    fun onBack() {
        if (!isShared || store.session == null) return
        val away = store.awaySinceMillis
        store.awaySinceMillis = null
        if (_gate.value == Gate.Covered) _gate.value = if (LockPolicy.locksOnReturn(away, now())) lockNow() else Gate.Open
    }

    /** Whether this sign-in has run out overnight. */
    fun isOver(): Boolean = store.session?.let { LockPolicy.isOver(it, now()) } == true

    /** How long until it does, or null. */
    fun millisLeft(): Long? = store.session?.let { (it.endsAtMillis - now()).coerceAtLeast(0) }

    /**
     * A PIN at the lock. Checked on the phone, with or without signal, for five misses; then only the platform is asked,
     * which counts as at sign-in. A verifier that is missing asks the platform from the start.
     */
    suspend fun unlock(pin: String): Unlock {
        val p = store.phone.value ?: return Unlock.Ended
        if (store.offlineMisses < OFFLINE_TRIES) {
            when (verifier.matches(pin)) {
                true -> return opened()
                false -> {
                    store.offlineMisses += 1
                    val left = OFFLINE_TRIES - store.offlineMisses
                    return if (left > 0) Unlock.Wrong(left) else Unlock.NeedsSignal
                }
                null -> Unit
            }
        }
        return when (val a = noticing(api.checkPin(p.id, pin))) {
            is PhoneAnswer.Ok -> opened().also { verifier.remember(pin) }
            is PhoneAnswer.PinWrong -> Unlock.Wrong(a.triesLeft)
            PhoneAnswer.PinLocked, PhoneAnswer.PinNotSet, PhoneAnswer.SignedOut, PhoneAnswer.Removed -> Unlock.Ended
            PhoneAnswer.Offline -> Unlock.NeedsSignal
            else -> Unlock.Failed
        }
    }

    private fun opened(): Unlock {
        store.locked = false
        store.offlineMisses = 0
        _gate.value = Gate.Open
        return Unlock.Opened
    }

    // ---- leaving --------------------------------------------------------------------------------------------

    val session: PhoneSession? get() = store.session

    /** Nothing of this sign-in stays: the verifier, the session, the lock. Called on every way out. */
    fun forgetSignIn() {
        typedPin = null
        decidedFor = null
        verifier.forget()
        store.clearSession()
        _gate.value = Gate.Starting
    }

    suspend fun endSession(reason: String, fcmToken: String?): PhoneAnswer<Unit> {
        val p = store.phone.value ?: return PhoneAnswer.Ok(Unit)
        val s = store.session ?: return PhoneAnswer.Ok(Unit)
        return noticing(api.endSession(p.id, s.id, reason, fcmToken))
    }

    private companion object {
        const val OFFLINE_TRIES = 5
        /** Only if the platform's time could not be read. */
        const val FALLBACK_MILLIS = 12 * 60 * 60_000L
    }
}
