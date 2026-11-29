package com.effyshopping.customer.mobile.features.notifications.settings.domain

/**
 * The shopper's say over what Effy sends them (111): a choice per category and channel, and their yes or no to offers
 * and news. `ViewModel → UseCase → Repository` (Principle VI); the DTOs stay in the data layer. Words come from
 * `NotificationCategoryPolicy` and `MarketingConsent`, never the wire.
 */
enum class PreferenceChannel(val wire: String) { PUSH("push"), EMAIL("email") }

enum class ConsentVia(val wire: String) { SETTINGS("settings"), PROMPT("prompt"), INBOX("inbox") }

data class CategoryChoice(
    val category: String,
    val required: Boolean,
    val marketing: Boolean,
    /** For a marketing category, the push choice; it takes effect only while consent is granted. */
    val push: Boolean,
    val email: Boolean,
    val changeable: Set<PreferenceChannel>,
) {
    fun isOn(channel: PreferenceChannel): Boolean = if (channel == PreferenceChannel.PUSH) push else email
    fun with(channel: PreferenceChannel, enabled: Boolean): CategoryChoice =
        if (channel == PreferenceChannel.PUSH) copy(push = enabled) else copy(email = enabled)
}

data class ConsentState(val granted: Boolean, val answeredAt: String?)

data class NotificationPreferences(
    val categories: List<CategoryChoice>,
    val offers: ConsentState,
    val news: ConsentState,
    /** Show the one-time offers ask on an order confirmation. */
    val askForOffers: Boolean,
    val wordingVersion: String,
    /** 115: the marketing-email wording current now (`MarketingEmailConsent`); a build showing older words is refused. */
    val emailWordingVersion: String = "",
) {
    fun consent(category: String): ConsentState? = when (category) {
        "offers" -> offers
        "news" -> news
        else -> null
    }
}

/**
 * The one answer a shopper gives per kind (123) - settings shows it in words and offers these four, never switches. The
 * Kotlin twin of `PreferenceAnswer`, `preferenceAnswer`, `answerNeedsEmailWords` and `answerChanges` in
 * `@effy/shared-types`; `PreferenceAnswerTest` holds the same cases.
 */
enum class PreferenceAnswer(val wire: String, val words: String, val push: Boolean, val email: Boolean) {
    BOTH("both", "Phone and email", push = true, email = true),
    PUSH("push", "Phone", push = true, email = false),
    EMAIL("email", "Email", push = false, email = true),
    OFF("off", "Off", push = false, email = false),
    ;

    companion object {
        /** The answer a kind has now. Offers and news are off without their yes, whatever the channels hold. */
        fun of(choice: CategoryChoice, granted: Boolean): PreferenceAnswer =
            if (choice.marketing && !granted) OFF else entries.first { it.push == choice.push && it.email == choice.email }

        /** Email for offers or news that is not on already needs Effy's email words first (115). */
        fun needsEmailWords(choice: CategoryChoice, granted: Boolean, answer: PreferenceAnswer): Boolean =
            choice.marketing && answer.email && !of(choice, granted).email

        /** The channels that differ, and for offers and news the yes or no itself (null = unchanged). */
        fun changes(choice: CategoryChoice, granted: Boolean, answer: PreferenceAnswer): AnswerChanges {
            if (choice.marketing && answer == OFF) return AnswerChanges(emptyList(), if (granted) false else null)
            val out = mutableListOf<PreferencesUpdate.Choice>()
            if (choice.push != answer.push) out += PreferencesUpdate.Choice(choice.category, PreferenceChannel.PUSH, answer.push)
            // A yes to marketing email is always said again when the kind itself was off: it is part of this answer.
            if (choice.email != answer.email || (choice.marketing && !granted && answer.email)) {
                out += PreferencesUpdate.Choice(choice.category, PreferenceChannel.EMAIL, answer.email)
            }
            return AnswerChanges(out, if (choice.marketing && !granted) true else null)
        }
    }
}

data class AnswerChanges(val choices: List<PreferencesUpdate.Choice>, val consent: Boolean?) {
    val isEmpty: Boolean get() = choices.isEmpty() && consent == null
}

/** One change, all or nothing. A consent answer must carry where it was given and the wording shown. */
data class PreferencesUpdate(
    val choices: List<Choice> = emptyList(),
    val consent: Map<String, Boolean> = emptyMap(),
    val via: ConsentVia? = null,
    val wordingVersion: String? = null,
    /** 115: the marketing-email wording shown, required when email is turned on for Offers or News. */
    val emailWordingVersion: String? = null,
) {
    data class Choice(val category: String, val channel: PreferenceChannel, val enabled: Boolean)
}

/** The server holds newer consent wording than this build showed: read again and show it. */
class ConsentWordingChanged : Exception()

interface NotificationPreferencesRepository {
    suspend fun read(): NotificationPreferences
    /** Returns the preferences after the change. A refusal throws (an `AppException`, or [ConsentWordingChanged]). */
    suspend fun update(change: PreferencesUpdate): NotificationPreferences
}
