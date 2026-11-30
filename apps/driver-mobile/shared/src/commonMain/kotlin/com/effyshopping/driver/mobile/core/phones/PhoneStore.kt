package com.effyshopping.driver.mobile.core.phones

import com.russhwolf.settings.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** This phone, once back-office has set it up as an Effy phone. */
data class RegisteredPhone(val id: String, val name: String)

/** The driver signed in on it. [endsAtMillis]: everyone is signed out overnight. */
data class PhoneSession(val id: String, val driverId: String, val endsAtMillis: Long)

/** What an Effy phone keeps about itself and its sign-in. No PIN, no name but the phone's own. */
class PhoneStore(private val settings: Settings) {
    private val _phone = MutableStateFlow(loadPhone())
    val phone: StateFlow<RegisteredPhone?> = _phone.asStateFlow()

    fun register(phone: RegisteredPhone) {
        settings.putString(PHONE_ID, phone.id)
        settings.putString(PHONE_NAME, phone.name)
        _phone.value = phone
    }

    fun rename(name: String) {
        val now = _phone.value ?: return
        if (now.name != name) register(now.copy(name = name))
    }

    /** No longer an Effy phone: nothing about it is kept. */
    fun unregister() {
        settings.remove(PHONE_ID)
        settings.remove(PHONE_NAME)
        clearSession()
        _phone.value = null
    }

    var session: PhoneSession?
        get() {
            val id = settings.getStringOrNull(SESSION) ?: return null
            val driver = settings.getStringOrNull(DRIVER) ?: return null
            return PhoneSession(id, driver, settings.getLong(ENDS_AT, 0L))
        }
        set(value) {
            if (value == null) return clearSession()
            settings.putString(SESSION, value.id)
            settings.putString(DRIVER, value.driverId)
            settings.putLong(ENDS_AT, value.endsAtMillis)
        }

    /** Kept, so closing the app never unlocks it. */
    var locked: Boolean
        get() = settings.getBoolean(LOCKED, false)
        set(value) = settings.putBoolean(LOCKED, value)

    /** When the app last left the screen; null while it is on it. */
    var awaySinceMillis: Long?
        get() = settings.getLongOrNull(AWAY)
        set(value) = if (value == null) settings.remove(AWAY) else settings.putLong(AWAY, value)

    /** A PIN still to be chosen or entered after an email code: kept, so closing the app does not skip it. */
    var needsPin: NeedsPin?
        get() = settings.getStringOrNull(NEEDS_PIN)?.let { v -> NeedsPin.entries.firstOrNull { it.name == v } }
        set(value) = if (value == null) settings.remove(NEEDS_PIN) else settings.putString(NEEDS_PIN, value.name)

    /** Wrong PINs at the lock with no server to ask. */
    var offlineMisses: Int
        get() = settings.getInt(MISSES, 0)
        set(value) = settings.putInt(MISSES, value)

    fun clearSession() = listOf(SESSION, DRIVER, ENDS_AT, LOCKED, AWAY, MISSES, NEEDS_PIN).forEach(settings::remove)

    private fun loadPhone(): RegisteredPhone? {
        val id = settings.getStringOrNull(PHONE_ID) ?: return null
        return RegisteredPhone(id, settings.getStringOrNull(PHONE_NAME).orEmpty())
    }

    private companion object {
        const val PHONE_ID = "driver.phone.id"
        const val PHONE_NAME = "driver.phone.name"
        const val SESSION = "driver.phone.session.id"
        const val DRIVER = "driver.phone.session.driver"
        const val ENDS_AT = "driver.phone.session.ends_at"
        const val LOCKED = "driver.phone.session.locked"
        const val AWAY = "driver.phone.session.away_since"
        const val MISSES = "driver.phone.session.misses"
        const val NEEDS_PIN = "driver.phone.session.needs_pin"
    }
}

/** What an email-code sign-in on an Effy phone still owes: a first PIN, or the one they have. */
enum class NeedsPin { CHOOSE, ENTER }

/** Ten minutes away locks an Effy phone; never while it is on screen. */
object LockPolicy {
    const val AWAY_MILLIS = 10 * 60_000L

    /**
     * Whether coming back locks. Unknown (the app was killed without saying it left) locks, and so does a clock set
     * back - so changing the phone's time never keeps it open.
     */
    fun locksOnReturn(awaySinceMillis: Long?, nowMillis: Long): Boolean =
        awaySinceMillis == null || nowMillis < awaySinceMillis || nowMillis - awaySinceMillis >= AWAY_MILLIS

    fun isOver(session: PhoneSession, nowMillis: Long): Boolean = nowMillis >= session.endsAtMillis
}
