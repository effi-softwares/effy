package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.auth.AuthDriver
import com.effyshopping.driver.mobile.core.auth.AuthError
import com.effyshopping.driver.mobile.core.auth.AuthStep
import com.effyshopping.driver.mobile.core.auth.Session
import com.russhwolf.settings.MapSettings
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

internal class FakeAuth(var step: AuthStep = AuthStep.Done(Session("s", "a", "i"))) : AuthDriver {
    var tickets = 0
    override val sessionChanges: Flow<Unit> = emptyFlow()
    override suspend fun currentSession(forceRefresh: Boolean): Session? = null
    override suspend fun signInWithEmailOtp(email: String): AuthStep = error("a PIN sign-in must never ask for an email code")
    override suspend fun confirmOtp(code: String): AuthStep = error("a PIN sign-in must never ask for an email code")
    override suspend fun signInWithTicket(username: String, ticket: String): AuthStep { tickets++; return step }
    var signOuts = 0
    override suspend fun signOut() { signOuts++ }
}

internal class FakeKey : PhoneKey {
    var made = 0
    var deleted = 0
    override fun create(): ByteArray { made++; return byteArrayOf(1) }
    override fun sign(data: ByteArray): ByteArray = byteArrayOf(2)
    override fun delete() { deleted++ }
}

internal class FakeVerifier : PinVerifier {
    var pin: String? = null
    override fun remember(pin: String) { this.pin = pin }
    override fun matches(pin: String): Boolean? = this.pin?.let { it == pin }
    override fun forget() { pin = null }
}

internal class FakeApi : PhoneApi {
    var register: PhoneAnswer<RegisteredPhone> = PhoneAnswer.Ok(RegisteredPhone("p1", "Van 3 phone"))
    var roster: PhoneAnswer<Roster> = PhoneAnswer.Ok(Roster(RosterPhone("p1", "Van 3 phone")))
    var signIn: PhoneAnswer<SignInTicket> = PhoneAnswer.Ok(SignInTicket("u", "t"))
    var start: PhoneAnswer<StartedSession> = PhoneAnswer.Ok(StartedSession("s1", "2026-12-04T16:00:00Z", null))
    var check: PhoneAnswer<Unit> = PhoneAnswer.Ok(Unit)
    var write: PhoneAnswer<Unit> = PhoneAnswer.Ok(Unit)
    var starts = 0
    var checks = 0
    override suspend fun register(code: String, publicKey: ByteArray, about: PhoneFacts) = register
    override suspend fun roster(phoneId: String) = roster
    override suspend fun signIn(phoneId: String, driverId: String, pin: String) = signIn
    override suspend fun startSession(phoneId: String, appVersion: String?): PhoneAnswer<StartedSession> { starts++; return start }
    override suspend fun endSession(phoneId: String, sessionId: String, reason: String, fcmToken: String?) = PhoneAnswer.Ok(Unit)
    override suspend fun checkPin(phoneId: String, pin: String): PhoneAnswer<Unit> { checks++; return check }
    override suspend fun writePin(next: String, current: String?) = write
}

class PhoneManagerTest {
    private var clock = 1_796_300_000_000L
    private val settings = MapSettings()
    private val store = PhoneStore(settings)
    private val key = FakeKey()
    private val verifier = FakeVerifier()
    private val api = FakeApi()
    private val auth = FakeAuth()
    private fun manager(store: PhoneStore = this.store) =
        PhoneManager(store, key, verifier, api, auth, { PhoneFacts("android", null, null, "2.4.0") }, { clock })

    private fun minutes(n: Int) = n * 60_000L
    private fun registered() = store.register(RegisteredPhone("p1", "Van 3 phone"))

    /** Signed in by PIN, working. */
    private suspend fun working(): PhoneManager {
        registered()
        return manager().also {
            assertIs<PinSignIn.SignedIn>(it.signIn("d1", "482913"))
            it.onSignedIn("d1")
            assertEquals(Gate.Open, it.gate.value)
        }
    }

    // ---- set-up ----

    @Test fun a_phone_is_an_effy_phone_only_once_the_platform_says_so() = runTest {
        val m = manager()
        api.register = PhoneAnswer.CodeInvalid
        assertEquals(PhoneAnswer.CodeInvalid, m.register("K7P4QX2MN"))
        assertNull(m.phone.value)
        assertEquals(1, key.deleted) // no key is kept for a phone that is not one
        api.register = PhoneAnswer.Ok(RegisteredPhone("p1", "Van 3 phone"))
        m.register("K7P4QX2MN")
        assertEquals("Van 3 phone", m.phone.value?.name)
        assertEquals("Van 3 phone", PhoneStore(settings).phone.value?.name) // and stays one when reopened
    }

    @Test fun a_personal_phone_is_untouched() = runTest {
        val m = manager()
        m.onSignedIn("d1"); m.lock(); m.onAway(); clock += minutes(60); m.onBack()
        assertEquals(0, api.starts)
        assertEquals(Gate.Starting, m.gate.value) // never read: the app shows no gate on a personal phone
        assertFalse(m.isShared)
    }

    @Test fun a_renamed_phone_takes_its_new_name_from_the_roster() = runTest {
        registered()
        api.roster = PhoneAnswer.Ok(Roster(RosterPhone("p1", "Van 9 phone")))
        manager().roster()
        assertEquals("Van 9 phone", store.phone.value?.name)
    }

    @Test fun a_removed_phone_keeps_nothing_and_says_so_once() = runTest {
        val m = working()
        api.roster = PhoneAnswer.Removed
        m.roster()
        assertNull(m.phone.value)
        assertTrue(m.removed.value)
        assertNull(verifier.pin)
        assertNull(m.session)
        m.dismissRemoved()
        assertFalse(m.removed.value)
    }

    /** A wrong clock, or a hiccup, must never turn an Effy phone back into a personal one. */
    @Test fun an_unrecognised_phone_stays_an_effy_phone() = runTest {
        registered()
        val m = manager()
        for (a in listOf(PhoneAnswer.Unrecognised, PhoneAnswer.Offline, PhoneAnswer.Failed)) { api.roster = a; m.roster() }
        assertEquals("p1", m.phone.value?.id)
        assertFalse(m.removed.value)
    }

    // ---- signing in ----

    @Test fun a_right_pin_signs_in_with_its_ticket_and_is_remembered_for_the_lock() = runTest {
        working()
        assertEquals(1, auth.tickets)
        assertEquals("482913", verifier.pin)
    }

    @Test fun a_refused_pin_asks_cognito_nothing() = runTest {
        registered()
        api.signIn = PhoneAnswer.PinWrong(3)
        val r = assertIs<PinSignIn.Refused>(manager().signIn("d1", "000001"))
        assertEquals(PhoneAnswer.PinWrong(3), r.answer)
        assertEquals(0, auth.tickets)
    }

    @Test fun a_ticket_cognito_does_not_take_is_tried_again_never_a_code() = runTest {
        registered()
        for (e in listOf(AuthError.CodeExpired, AuthError.CodeIncorrect, AuthError.InvalidCredentials)) {
            auth.step = AuthStep.Failed(e)
            assertIs<PinSignIn.NotFinished>(manager().signIn("d1", "482913"))
        }
        auth.step = AuthStep.Failed(AuthError.Network)
        assertEquals(PhoneAnswer.Offline, assertIs<PinSignIn.Refused>(manager().signIn("d1", "482913")).answer)
        assertNull(verifier.pin)
    }

    @Test fun an_email_code_owes_a_pin_and_closing_the_app_does_not_skip_it() = runTest {
        registered()
        api.start = PhoneAnswer.Ok(StartedSession("s1", "2026-12-04T16:00:00Z", "choose"))
        val m = manager()
        m.onSignedIn("d1")
        assertEquals(Gate.Pin(NeedsPin.CHOOSE), m.gate.value)
        val reopened = manager(PhoneStore(settings))
        reopened.onSignedIn("d1")
        assertEquals(Gate.Pin(NeedsPin.CHOOSE), reopened.gate.value)
        api.write = PhoneAnswer.TooEasy(PinProblem.SEQUENCE)
        reopened.choosePin("123456", null)
        assertEquals(Gate.Pin(NeedsPin.CHOOSE), reopened.gate.value)
        api.write = PhoneAnswer.Ok(Unit)
        reopened.choosePin("482913", null)
        assertEquals(Gate.Open, reopened.gate.value)
        assertEquals("482913", verifier.pin)
    }

    @Test fun a_sign_in_that_was_cut_short_asks_for_the_pin_again() = runTest {
        registered()
        // The PIN was typed, then the app closed before its record was read: tokens, but no session on this phone.
        val m = manager()
        m.onSignedIn("d1")
        assertEquals(Gate.Locked, m.gate.value)
    }

    @Test fun tokens_left_by_one_driver_never_stand_in_the_next_ones_way() = runTest {
        registered()
        manager().signIn("d1", "482913")
        assertEquals(1, auth.signOuts)
    }

    @Test fun only_a_driver_who_asked_may_go_back_to_work() {
        assertEquals(listOf(HandOverReason.END_SHIFT, HandOverReason.SWITCH_DRIVER), HandOverReason.entries.filter { it.canWait })
    }

    @Test fun nothing_is_shown_until_the_platform_knows_who_is_on_the_phone() = runTest {
        registered()
        api.start = PhoneAnswer.Offline
        val m = manager()
        m.signIn("d1", "482913")
        m.onSignedIn("d1")
        assertEquals(Gate.StartFailed(offline = true), m.gate.value)
        api.start = PhoneAnswer.Ok(StartedSession("s1", "2026-12-04T16:00:00Z", null))
        m.onSignedIn("d1")
        assertEquals(Gate.Open, m.gate.value)
    }

    // ---- the lock ----

    @Test fun ten_minutes_away_locks_and_less_does_not() = runTest {
        val m = working()
        m.onAway()
        assertEquals(Gate.Covered, m.gate.value) // nothing is drawn while away
        clock += minutes(10) - 1; m.onBack()
        assertEquals(Gate.Open, m.gate.value)
        m.onAway(); clock += minutes(10); m.onBack()
        assertEquals(Gate.Locked, m.gate.value)
    }

    @Test fun it_never_locks_while_on_screen() = runTest {
        val m = working()
        clock += minutes(600)
        m.onSignedIn("d1") // the record was re-read mid-shift
        assertEquals(Gate.Open, m.gate.value)
    }

    @Test fun setting_the_clock_back_locks() = runTest {
        val m = working()
        m.onAway(); clock -= minutes(30); m.onBack()
        assertEquals(Gate.Locked, m.gate.value)
    }

    @Test fun closing_the_app_never_unlocks_it() = runTest {
        val m = working()
        m.lock()
        val reopened = manager(PhoneStore(settings))
        reopened.onSignedIn("d1")
        assertEquals(Gate.Locked, reopened.gate.value)
        assertEquals(1, api.starts) // the same sign-in, not a new one
    }

    @Test fun killed_while_open_locks_too() = runTest {
        working()
        val reopened = manager(PhoneStore(settings))
        reopened.onSignedIn("d1")
        assertEquals(Gate.Locked, reopened.gate.value)
    }

    @Test fun the_pin_unlocks_with_no_signal() = runTest {
        val m = working()
        m.lock()
        api.check = PhoneAnswer.Offline
        assertEquals(Unlock.Wrong(4), m.unlock("000001"))
        assertEquals(Unlock.Opened, m.unlock("482913"))
        assertEquals(Gate.Open, m.gate.value)
        assertEquals(0, api.checks)
    }

    @Test fun five_misses_stop_the_phone_deciding_and_closing_the_app_does_not_reset_them() = runTest {
        val m = working()
        m.lock()
        api.check = PhoneAnswer.Offline
        for (left in 4 downTo 1) assertEquals(Unlock.Wrong(left), m.unlock("000001"))
        assertEquals(Unlock.NeedsSignal, m.unlock("000001"))
        val reopened = manager(PhoneStore(settings))
        reopened.onSignedIn("d1")
        assertEquals(Unlock.NeedsSignal, reopened.unlock("482913")) // even the right one
        api.check = PhoneAnswer.Ok(Unit)
        assertEquals(Unlock.Opened, reopened.unlock("482913"))
    }

    @Test fun a_pin_the_platform_has_locked_ends_the_sign_in() = runTest {
        val m = working()
        m.lock()
        repeat(5) { m.unlock("000001") }
        for (a in listOf(PhoneAnswer.PinLocked, PhoneAnswer.PinNotSet, PhoneAnswer.SignedOut)) { api.check = a; assertEquals(Unlock.Ended, m.unlock("482913")) }
    }

    @Test fun switching_driver_starts_again_and_forgets_the_last_ones_pin() = runTest {
        val m = working()
        m.forgetSignIn()
        assertNull(verifier.pin)
        api.start = PhoneAnswer.Ok(StartedSession("s2", "2026-12-04T16:00:00Z", "enter"))
        m.onSignedIn("d2")
        assertEquals(Gate.Pin(NeedsPin.ENTER), m.gate.value)
        assertEquals("d2", m.session?.driverId)
    }

    @Test fun everyone_is_signed_out_overnight() = runTest {
        val m = working()
        assertFalse(m.isOver())
        clock = m.session!!.endsAtMillis
        assertTrue(m.isOver())
    }
}

class PhoneRefusalTest {
    private fun body(reason: String, extra: String = "") = """{"type":"https://effyshopping.com/problems/$reason","title":"x"$extra}"""

    @Test fun the_servers_word_decides_not_its_status() {
        assertEquals(PhoneAnswer.PinWrong(3), phoneRefusal(422, body("pin-wrong", ""","triesLeft":3""")))
        assertEquals(PhoneAnswer.PinLocked, phoneRefusal(423, body("pin-locked")))
        assertEquals(PhoneAnswer.Paused("2026-12-03T02:00:00Z"), phoneRefusal(429, body("phone-paused", ""","until":"2026-12-03T02:00:00Z"""")))
        assertEquals(PhoneAnswer.TooEasy(PinProblem.SEQUENCE), phoneRefusal(422, body("pin-too-easy", ""","problem":"sequence"""")))
        assertEquals(PhoneAnswer.Removed, phoneRefusal(410, body("phone-removed")))
        assertEquals(PhoneAnswer.Unrecognised, phoneRefusal(412, body("phone-unrecognised")))
        assertEquals(PhoneAnswer.SignedOut, phoneRefusal(401, body("signed-out")))
    }

    /** A 410 from anything but Effy must not wipe a phone's registration. */
    @Test fun an_answer_effy_did_not_write_means_nothing() {
        assertEquals(PhoneAnswer.Failed, phoneRefusal(410, "<html>Gone</html>"))
        assertEquals(PhoneAnswer.Failed, phoneRefusal(502, ""))
        assertEquals(PhoneAnswer.SignedOut, phoneRefusal(401, ""))
    }
}
