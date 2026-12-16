package com.effyshopping.customer.mobile.features.auth

import com.effyshopping.customer.mobile.features.auth.domain.SignInProvider
import com.effyshopping.customer.mobile.features.auth.domain.SignInWords
import com.effyshopping.customer.mobile.features.auth.domain.offeredProviders
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals

/** 132 - the app says Google and Apple sign-in in the website's words, and offers them by the same rule. */
class SignInWordsTest {
    private val fixture = Json.parseToJsonElement(SIGN_IN_WORDS_FIXTURE).jsonObject

    @Test
    fun `the words are the shared ones`() {
        val words = fixture.getValue("words").jsonObject.mapValues { it.value.jsonPrimitive.content }
        assertEquals(
            words,
            mapOf(
                "continueWithGoogle" to SignInWords.CONTINUE_WITH_GOOGLE,
                "continueWithApple" to SignInWords.CONTINUE_WITH_APPLE,
                "googleUnverified" to SignInWords.GOOGLE_UNVERIFIED,
                "appleUnverified" to SignInWords.APPLE_UNVERIFIED,
                "googleUnavailable" to SignInWords.GOOGLE_UNAVAILABLE,
                "appleUnavailable" to SignInWords.APPLE_UNAVAILABLE,
            ),
        )
    }

    @Test
    fun `the buttons offered are the shared rule's`() {
        fixture.getValue("offered").jsonArray.forEach { case ->
            val c = case.jsonObject
            val expected = c.getValue("providers").jsonArray.map {
                if (it.jsonPrimitive.content == "google") SignInProvider.Google else SignInProvider.Apple
            }
            val google = c.getValue("google").jsonPrimitive.boolean
            val apple = c.getValue("apple").jsonPrimitive.boolean
            val platform = c.getValue("platform").jsonPrimitive.content
            assertEquals(expected, offeredProviders(google, apple, platform), "$c")
        }
    }
}
