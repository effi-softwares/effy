package com.effyshopping.customer.mobile.features.auth

import com.effyshopping.customer.mobile.features.auth.domain.emailTypoFix
import com.effyshopping.customer.mobile.features.auth.domain.looksLikeEmail
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class EmailHintsTest {
    @Test
    fun anAddressNeedsSomethingEitherSideOfTheAtAndADottedDomain() {
        assertTrue(looksLikeEmail("sam.lee@gmail.com"))
        assertTrue(looksLikeEmail("  sam+effy@mail.example.com.au "))
        assertFalse(looksLikeEmail("sam.lee"))
        assertFalse(looksLikeEmail("sam@gmail"))
        assertFalse(looksLikeEmail("@gmail.com"))
        assertFalse(looksLikeEmail("sam lee@gmail.com"))
    }

    @Test
    fun aKnownSlipIsPutRightAndTheNameIsKept() {
        assertEquals("Sam.Lee@gmail.com", emailTypoFix("Sam.Lee@gmial.com"))
        assertEquals("a@hotmail.com", emailTypoFix("a@HOTMIAL.com"))
    }

    @Test
    fun nothingIsOfferedForARightOrUnknownDomain() {
        assertNull(emailTypoFix("sam@gmail.com"))
        assertNull(emailTypoFix("sam@example.com.au"))
        assertNull(emailTypoFix("sam@"))
        assertNull(emailTypoFix("sam"))
    }
}
