package com.effyshopping.driver.mobile.features.phone

import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.phones.FakeApi
import com.effyshopping.driver.mobile.core.phones.FakeAuth
import com.effyshopping.driver.mobile.core.phones.FakeKey
import com.effyshopping.driver.mobile.core.phones.FakeVerifier
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.PhoneFacts
import com.effyshopping.driver.mobile.core.phones.PhoneManager
import com.effyshopping.driver.mobile.core.phones.PhoneStore
import com.effyshopping.driver.mobile.core.phones.RegisteredPhone
import com.effyshopping.driver.mobile.core.phones.Roster
import com.effyshopping.driver.mobile.core.phones.RosterPerson
import com.effyshopping.driver.mobile.core.phones.RosterPhone
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneSetupViewModel
import com.effyshopping.driver.mobile.features.phone.presentation.RosterViewModel
import com.effyshopping.driver.mobile.features.phone.presentation.countdown
import com.russhwolf.settings.MapSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class PhoneViewModelsTest {
    private val api = FakeApi()
    private val store = PhoneStore(MapSettings())
    private val phones = PhoneManager(store, FakeKey(), FakeVerifier(), api, FakeAuth(), { PhoneFacts("android", null, null, "2.4.0") }, { 0L })
    private val told = mutableListOf<AnalyticsEvent>()
    private var signedIn = 0
    private val sam = RosterPerson("d1", "Sam R.", "SR", "On a run today", hasPin = true, pinLocked = false, group = "today")

    @BeforeTest fun main() = Dispatchers.setMain(UnconfinedTestDispatcher())
    @AfterTest fun done() = Dispatchers.resetMain()

    private fun roster(): RosterViewModel {
        store.register(RegisteredPhone("p1", "Van 3 phone"))
        api.roster = PhoneAnswer.Ok(Roster(RosterPhone("p1", "Van 3 phone"), null, listOf(sam)))
        return RosterViewModel(phones, { signedIn++ }, told::add).also { it.load() }
    }

    @Test fun a_right_pin_signs_in_and_leaves_nothing_typed() = runTest {
        val vm = roster()
        vm.choose(sam); vm.onPin("482913"); vm.submit("482913")
        assertEquals(1, signedIn)
        assertTrue(told.single() is AnalyticsEvent.PhoneSignedIn)
        assertEquals("", vm.state.value.pin)
        assertNull(vm.state.value.person)
        // Their record could not be read: the list is there again, never a skeleton for good.
        assertNotNull(vm.state.value.roster)
    }

    @Test fun a_wrong_pin_says_how_many_tries_are_left_and_clears_itself() = runTest {
        val vm = roster()
        api.signIn = PhoneAnswer.PinWrong(3)
        vm.choose(sam); vm.onPin("482913"); vm.submit("482913")
        assertEquals(SharedPhoneWords.triesLeft(3), vm.state.value.problem)
        assertEquals("", vm.state.value.pin)
        assertEquals(1, vm.state.value.wrongTimes)
        assertFalse(vm.state.value.busy)
        assertEquals(0, signedIn)
    }

    @Test fun a_locked_pin_and_a_paused_phone_stop_the_keypad() = runTest {
        val vm = roster()
        vm.choose(sam)
        api.signIn = PhoneAnswer.PinLocked
        vm.submit("482913")
        assertTrue(vm.state.value.locked)
        vm.back(); vm.choose(sam)
        assertFalse(vm.state.value.locked)
        api.signIn = PhoneAnswer.Paused("2026-12-03T03:15:00Z")
        vm.submit("482913")
        assertNotNull(vm.state.value.pausedUntilMillis)
    }

    @Test fun the_roster_that_cannot_be_read_says_why() = runTest {
        val vm = roster()
        api.roster = PhoneAnswer.Offline
        vm.load()
        assertEquals(SharedPhoneWords.of("error.offline"), vm.state.value.failed)
        // What was read stays: a list is not taken away by a lost signal.
        assertNotNull(vm.state.value.roster)
    }

    @Test fun a_set_up_code_is_checked_before_it_is_sent() = runTest {
        val vm = PhoneSetupViewModel(phones)
        vm.use("not a code")
        assertEquals(SharedPhoneWords.of("scan.invalid"), vm.state.value.problem)
        api.register = PhoneAnswer.NameTaken
        vm.use("K7P 4QX 2MN")
        assertEquals(SharedPhoneWords.of("scan.nameTaken"), vm.state.value.problem)
        api.register = PhoneAnswer.Ok(RegisteredPhone("p1", "Van 3 phone"))
        vm.use("k7p4qx2mn")
        assertEquals("Van 3 phone", vm.state.value.ready?.name)
        assertEquals("p1", store.phone.value?.id)
    }

    @Test fun the_pause_counts_down_in_minutes_and_seconds() {
        assertEquals("15:00", countdown(900_000, 0))
        assertEquals("0:01", countdown(900_000, 899_500))
        assertEquals("0:00", countdown(900_000, 900_001))
    }
}
