package com.effyshopping.customer.mobile.features.notifications

import com.effyshopping.customer.mobile.features.notifications.settings.domain.CategoryChoice
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceAnswer
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceChannel
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferencesUpdate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** The twin of `preference-answer.test.ts` (123 R7): the same cases, the same answers. */
class PreferenceAnswerTest {
    private val both = setOf(PreferenceChannel.PUSH, PreferenceChannel.EMAIL)
    private val orders = CategoryChoice("orders", required = false, marketing = false, push = true, email = false, changeable = both)
    private val offers = CategoryChoice("offers", required = false, marketing = true, push = true, email = false, changeable = both)
    private fun c(category: String, channel: PreferenceChannel, on: Boolean) = PreferencesUpdate.Choice(category, channel, on)

    @Test
    fun says_what_is_on_now_and_offers_are_off_without_a_yes() {
        assertEquals(PreferenceAnswer.PUSH, PreferenceAnswer.of(orders, false))
        assertEquals(PreferenceAnswer.BOTH, PreferenceAnswer.of(orders.copy(email = true), false))
        assertEquals(PreferenceAnswer.OFF, PreferenceAnswer.of(orders.copy(push = false), false))
        assertEquals(PreferenceAnswer.OFF, PreferenceAnswer.of(offers, false))
        assertEquals(PreferenceAnswer.PUSH, PreferenceAnswer.of(offers, true))
    }

    @Test
    fun order_updates_change_only_the_channels_that_differ() {
        val ch = PreferenceAnswer.changes(orders, false, PreferenceAnswer.BOTH)
        assertEquals(listOf(c("orders", PreferenceChannel.EMAIL, true)), ch.choices)
        assertEquals(null, ch.consent)
    }

    @Test
    fun an_offers_answer_is_the_yes_and_off_is_the_no() {
        assertEquals(true, PreferenceAnswer.changes(offers, false, PreferenceAnswer.PUSH).consent)
        assertTrue(PreferenceAnswer.changes(offers, false, PreferenceAnswer.PUSH).choices.isEmpty())
        assertEquals(false, PreferenceAnswer.changes(offers, true, PreferenceAnswer.OFF).consent)
        val email = PreferenceAnswer.changes(offers, false, PreferenceAnswer.EMAIL)
        assertEquals(listOf(c("offers", PreferenceChannel.PUSH, false), c("offers", PreferenceChannel.EMAIL, true)), email.choices)
    }

    @Test
    fun applying_an_answer_gives_that_answer_from_every_state() {
        for (marketing in listOf(false, true)) for (granted in if (marketing) listOf(false, true) else listOf(false))
            for (push in listOf(true, false)) for (email in listOf(true, false)) for (answer in PreferenceAnswer.entries) {
                val choice = CategoryChoice("offers", false, marketing, push, email, both)
                val change = PreferenceAnswer.changes(choice, granted, answer)
                val after = change.choices.fold(choice) { now, ch -> now.with(ch.channel, ch.enabled) }
                assertEquals(answer, PreferenceAnswer.of(after, change.consent ?: granted), "$choice $granted $answer")
            }
    }

    @Test
    fun only_marketing_email_not_yet_on_needs_the_email_words() {
        assertFalse(PreferenceAnswer.needsEmailWords(orders, false, PreferenceAnswer.BOTH))
        assertFalse(PreferenceAnswer.needsEmailWords(offers, false, PreferenceAnswer.PUSH))
        assertTrue(PreferenceAnswer.needsEmailWords(offers, true, PreferenceAnswer.EMAIL))
        assertFalse(PreferenceAnswer.needsEmailWords(offers.copy(email = true), true, PreferenceAnswer.EMAIL))
    }
}
