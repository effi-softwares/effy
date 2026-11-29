package com.effyshopping.customer.mobile.features.notifications.settings.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.legal.generated.MarketingConsent
import com.effyshopping.customer.mobile.features.legal.generated.MarketingEmailConsent
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentState
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentVia
import com.effyshopping.customer.mobile.features.notifications.settings.domain.ConsentWordingChanged
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferences
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferencesRepository
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceAnswer
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceChannel
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferencesUpdate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Notification settings (123 US2) - `ViewModel → Repository`. One answer per kind; it shows at once and is put back if
 * Effy refuses. For Offers and News the answer is the yes or no in Effy's words (`MarketingConsent`), and email for them
 * needs Effy's email words first (`MarketingEmailConsent`, 115).
 */
data class NotificationSettingsUiState(
    val loading: Boolean = true,
    val loadFailed: Boolean = false,
    val prefs: NotificationPreferences? = null,
    /** A one-line message after a refused change ("We couldn't save that…"); cleared by [NotificationSettingsViewModel.messageShown]. */
    val message: String? = null,
    /** An answer waiting for the shopper's yes to email, in Effy's words (a sheet); null when none. */
    val emailAsk: EmailAsk? = null,
) {
    data class EmailAsk(val category: String, val answer: PreferenceAnswer)
}

class NotificationSettingsViewModel(
    private val repo: NotificationPreferencesRepository,
    private val track: (AnalyticsEvent) -> Unit,
) : ViewModel() {

    private val _state = MutableStateFlow(NotificationSettingsUiState())
    val state: StateFlow<NotificationSettingsUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.value = _state.value.copy(loading = true, loadFailed = false)
        viewModelScope.launch {
            try {
                _state.value = _state.value.copy(loading = false, prefs = repo.read())
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _state.value = _state.value.copy(loading = false, loadFailed = true)
            }
        }
    }

    /** The answer for a kind the shopper may change. */
    fun choose(category: String, answer: PreferenceAnswer) {
        val prefs = _state.value.prefs ?: return
        val choice = prefs.categories.firstOrNull { it.category == category } ?: return
        if (choice.required) return
        if (PreferenceAnswer.needsEmailWords(choice, granted(prefs, category), answer)) {
            _state.value = _state.value.copy(emailAsk = NotificationSettingsUiState.EmailAsk(category, answer))
            return
        }
        saveAnswer(category, answer)
    }

    /** The yes on the email sheet. */
    fun confirmMarketingEmail() {
        val ask = _state.value.emailAsk ?: return
        _state.value = _state.value.copy(emailAsk = null)
        saveAnswer(ask.category, ask.answer)
    }

    /** "Not now" to email: the phone half of "Phone and email" still stands; "Email" alone changes nothing. */
    fun declineMarketingEmail() {
        val ask = _state.value.emailAsk ?: return
        _state.value = _state.value.copy(emailAsk = null)
        if (ask.answer == PreferenceAnswer.BOTH) saveAnswer(ask.category, PreferenceAnswer.PUSH)
    }

    /** The sheet closed without an answer: nothing is saved. */
    fun dismissMarketingEmail() {
        _state.value = _state.value.copy(emailAsk = null)
    }

    private fun granted(prefs: NotificationPreferences, category: String) = prefs.consent(category)?.granted == true

    private fun saveAnswer(category: String, answer: PreferenceAnswer) {
        val prefs = _state.value.prefs ?: return
        val choice = prefs.categories.firstOrNull { it.category == category } ?: return
        val change = PreferenceAnswer.changes(choice, granted(prefs, category), answer)
        if (change.isEmpty) return
        var optimistic = prefs.copy(
            categories = prefs.categories.map { c ->
                if (c.category == category) change.choices.fold(c) { now, ch -> now.with(ch.channel, ch.enabled) } else c
            },
        )
        change.consent?.let { yes ->
            val said = ConsentState(yes, prefs.consent(category)?.answeredAt)
            optimistic = if (category == "offers") optimistic.copy(offers = said, askForOffers = false) else optimistic.copy(news = said, askForOffers = false)
        }
        save(
            prefs,
            optimistic,
            PreferencesUpdate(
                choices = change.choices,
                consent = change.consent?.let { mapOf(category to it) } ?: emptyMap(),
                via = if (choice.marketing) ConsentVia.SETTINGS else null,
                wordingVersion = if (change.consent != null) MarketingConsent.version else null,
                emailWordingVersion = if (choice.marketing && change.choices.any { it.channel == PreferenceChannel.EMAIL && it.enabled }) MarketingEmailConsent.version else null,
            ),
        )
        track(AnalyticsEvent.NotificationAnswerChosen(category, answer.wire))
    }

    fun messageShown() {
        _state.value = _state.value.copy(message = null)
    }

    private fun save(before: NotificationPreferences, optimistic: NotificationPreferences, change: PreferencesUpdate) {
        _state.value = _state.value.copy(prefs = optimistic)
        viewModelScope.launch {
            try {
                _state.value = _state.value.copy(prefs = repo.update(change))
            } catch (e: CancellationException) {
                throw e
            } catch (_: ConsentWordingChanged) {
                // The words changed under us: show what Effy says now, and ask again by not saving.
                _state.value = _state.value.copy(prefs = before, message = "Our wording has changed. Please check it and try again.")
                load()
            } catch (_: Throwable) {
                _state.value = _state.value.copy(prefs = before, message = "We couldn't save that. Check your connection and try again.")
            }
        }
    }
}
