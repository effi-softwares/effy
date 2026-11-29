package com.effyshopping.customer.mobile.features.notifications

import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.legal.generated.MarketingConsent
import com.effyshopping.customer.mobile.features.legal.generated.MarketingEmailConsent
import com.effyshopping.customer.mobile.features.notifications.settings.domain.CategoryChoice
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentState
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentVia
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentWordingChanged
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferences
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferencesRepository
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceAnswer
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceChannel
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferencesUpdate
import com.effyshopping.customer.mobile.features.notifications.settings.presentation.NotificationSettingsViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Notification settings (123 US2): load, an answer that shows at once and comes back on refusal, consent in Effy's words. */
@OptIn(ExperimentalCoroutinesApi::class)
class NotificationSettingsViewModelTest {

    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private class FakeRepo : NotificationPreferencesRepository {
        var prefs = NotificationPreferences(
            categories = listOf(
                CategoryChoice("orders", required = false, marketing = false, push = true, email = true, changeable = setOf(PreferenceChannel.PUSH, PreferenceChannel.EMAIL)),
                CategoryChoice("offers", required = false, marketing = true, push = true, email = false, changeable = setOf(PreferenceChannel.PUSH)),
                CategoryChoice("important", required = true, marketing = false, push = true, email = true, changeable = emptySet()),
            ),
            offers = ConsentState(false, null),
            news = ConsentState(false, null),
            askForOffers = true,
            wordingVersion = MarketingConsent.version,
        )
        var failRead = false
        var refuse: Throwable? = null
        var gate: CompletableDeferred<Unit>? = null
        val updates = mutableListOf<PreferencesUpdate>()
        override suspend fun read(): NotificationPreferences {
            if (failRead) throw AppException(AppError.Network)
            return prefs
        }
        override suspend fun update(change: PreferencesUpdate): NotificationPreferences {
            updates += change
            gate?.await()
            refuse?.let { throw it }
            change.choices.forEach { c -> prefs = prefs.copy(categories = prefs.categories.map { if (it.category == c.category) it.with(c.channel, c.enabled) else it }) }
            change.consent["offers"]?.let { prefs = prefs.copy(offers = ConsentState(it, "2026-11-10T00:00:00Z"), askForOffers = false) }
            change.consent["news"]?.let { prefs = prefs.copy(news = ConsentState(it, "2026-11-10T00:00:00Z")) }
            return prefs
        }
    }

    private val events = mutableListOf<AnalyticsEvent>()

    @Test
    fun loads_the_choices() {
        val vm = NotificationSettingsViewModel(FakeRepo(), events::add)
        val s = vm.state.value
        assertFalse(s.loading)
        assertEquals(3, s.prefs!!.categories.size)
    }

    @Test
    fun a_failed_load_offers_a_retry() {
        val repo = FakeRepo().apply { failRead = true }
        val vm = NotificationSettingsViewModel(repo, events::add)
        assertTrue(vm.state.value.loadFailed)
        repo.failRead = false
        vm.load()
        assertNotNull(vm.state.value.prefs)
    }

    @Test
    fun an_answer_shows_at_once_and_sends_only_what_differs() {
        val repo = FakeRepo().apply { gate = CompletableDeferred() }
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("orders", PreferenceAnswer.EMAIL)
        assertFalse(vm.state.value.prefs!!.categories.first { it.category == "orders" }.push, "optimistic")
        repo.gate!!.complete(Unit)
        assertEquals(listOf(PreferencesUpdate.Choice("orders", PreferenceChannel.PUSH, false)), repo.updates.single().choices)
        assertEquals(null, repo.updates.single().via)
        assertEquals("notification_answer_chosen", events.single().name)
        assertEquals("email", events.single().props["answer"])
    }

    @Test
    fun the_same_answer_or_a_fixed_kind_never_reaches_the_server() {
        val repo = FakeRepo()
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("orders", PreferenceAnswer.BOTH)
        vm.choose("important", PreferenceAnswer.OFF)
        assertTrue(repo.updates.isEmpty())
    }

    @Test
    fun a_refused_answer_comes_back_with_a_message() {
        val repo = FakeRepo().apply { refuse = AppException(AppError.Network) }
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("orders", PreferenceAnswer.OFF)
        assertTrue(vm.state.value.prefs!!.categories.first { it.category == "orders" }.email)
        assertNotNull(vm.state.value.message)
        vm.messageShown()
        assertEquals(null, vm.state.value.message)
    }

    @Test
    fun phone_for_offers_is_a_yes_in_effys_current_words_and_off_is_the_no() {
        val repo = FakeRepo()
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("offers", PreferenceAnswer.PUSH)
        val yes = repo.updates.single()
        assertEquals(mapOf("offers" to true), yes.consent)
        assertEquals(ConsentVia.SETTINGS, yes.via)
        assertEquals(MarketingConsent.version, yes.wordingVersion)
        assertTrue(vm.state.value.prefs!!.offers.granted)
        vm.choose("offers", PreferenceAnswer.OFF)
        assertEquals(mapOf("offers" to false), repo.updates.last().consent)
    }

    @Test
    fun changed_wording_puts_the_answer_back_and_reads_again() {
        val repo = FakeRepo().apply { refuse = ConsentWordingChanged() }
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("offers", PreferenceAnswer.PUSH)
        assertFalse(vm.state.value.prefs!!.offers.granted)
        assertNotNull(vm.state.value.message)
    }

    // ---- 115: offers and news by email ----

    private fun newsByEmail(granted: Boolean) = FakeRepo().apply {
        prefs = prefs.copy(
            categories = prefs.categories + CategoryChoice("news", required = false, marketing = true, push = true, email = false, changeable = setOf(PreferenceChannel.PUSH, PreferenceChannel.EMAIL)),
            news = ConsentState(granted, if (granted) "2026-11-10T00:00:00Z" else null),
        )
    }

    @Test
    fun email_asks_in_effys_email_words_and_saves_only_on_the_yes() {
        val repo = newsByEmail(granted = true)
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("news", PreferenceAnswer.BOTH)
        assertEquals("news", vm.state.value.emailAsk?.category, "the sheet is shown")
        assertTrue(repo.updates.isEmpty(), "nothing saved before the yes")
        vm.confirmMarketingEmail()
        val sent = repo.updates.single()
        assertEquals(listOf(PreferencesUpdate.Choice("news", PreferenceChannel.EMAIL, true)), sent.choices)
        assertEquals(MarketingEmailConsent.version, sent.emailWordingVersion)
        assertEquals(null, vm.state.value.emailAsk)
    }

    @Test
    fun not_now_keeps_the_phone_half_and_email_alone_changes_nothing() {
        val repo = newsByEmail(granted = false)
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("news", PreferenceAnswer.EMAIL)
        vm.declineMarketingEmail()
        assertTrue(repo.updates.isEmpty())
        vm.choose("news", PreferenceAnswer.BOTH)
        vm.declineMarketingEmail()
        val sent = repo.updates.single()
        assertEquals(mapOf("news" to true), sent.consent)
        assertTrue(sent.choices.isEmpty())
    }

    @Test
    fun closing_the_email_sheet_saves_nothing() {
        val repo = newsByEmail(granted = true)
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("news", PreferenceAnswer.EMAIL)
        vm.dismissMarketingEmail()
        assertEquals(null, vm.state.value.emailAsk)
        assertTrue(repo.updates.isEmpty())
    }

    @Test
    fun turning_email_off_saves_at_once_without_wording() {
        val repo = newsByEmail(granted = true).apply {
            prefs = prefs.copy(categories = prefs.categories.map { if (it.category == "news") it.copy(email = true) else it })
        }
        val vm = NotificationSettingsViewModel(repo, events::add)
        vm.choose("news", PreferenceAnswer.PUSH)
        assertEquals(null, vm.state.value.emailAsk)
        val sent = repo.updates.single()
        assertEquals(listOf(PreferencesUpdate.Choice("news", PreferenceChannel.EMAIL, false)), sent.choices)
        assertEquals(null, sent.emailWordingVersion)
    }
}
