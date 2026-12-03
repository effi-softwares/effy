package com.effyshopping.customer.mobile.core.phone

import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The country picked beside a phone number: a saved number splits back into its country and the rest, and joins to one the phone rule accepts. */
class PhoneCountriesTest {
    private fun country(iso: String) = PHONE_COUNTRIES.first { it.iso == iso }

    @Test
    fun aNumberWithoutAPlusIsAustralianAndLosesItsLeadingZero() {
        assertEquals(HOME_PHONE_COUNTRY to "412 345 678", splitPhone("0412 345 678"))
        assertEquals(HOME_PHONE_COUNTRY to "", splitPhone(""))
    }

    @Test
    fun aNumberWithACodeSplitsIntoItsCountryAndTheRest() {
        assertEquals(country("AU") to "412 345 678", splitPhone("+61 412 345 678"))
        assertEquals(country("LK") to "77 123 4567", splitPhone("+94 77 123 4567"))
        assertEquals(country("GB") to "7911 123456", splitPhone("+447911 123456"))
        // The longest code wins (Anguilla's +1 264 over +1), and a shared code reads as its main country.
        assertEquals(country("AI") to "497 1234", splitPhone("+1 264 497 1234"))
        assertEquals(country("US") to "212 555 0100", splitPhone("+1 212 555 0100"))
    }

    @Test
    fun joiningDropsTheHomeZeroAndEmptyStaysEmpty() {
        assertEquals("+61 412 345 678", joinPhone(HOME_PHONE_COUNTRY, "0412 345 678"))
        assertEquals("+61 412 345 678", joinPhone(HOME_PHONE_COUNTRY, "412 345 678"))
        assertEquals("+39 06 1234 5678", joinPhone(country("IT"), "06 1234 5678"))
        assertEquals("", joinPhone(HOME_PHONE_COUNTRY, "  "))
    }

    @Test
    fun aJoinedNumberPassesThePhoneRule() {
        assertNull(AddressPhone.problem(joinPhone(HOME_PHONE_COUNTRY, "0412 345 678")))
        assertNull(AddressPhone.problem(joinPhone(country("LK"), "077 123 4567")))
    }

    @Test
    fun theFlagIsTheCountrysLetters() {
        assertEquals("🇦🇺", HOME_PHONE_COUNTRY.flag)
        assertEquals("🇱🇰", country("LK").flag)
    }

    @Test
    fun everyCountryIsListedOnceWithACode() {
        assertEquals(PHONE_COUNTRIES.size, PHONE_COUNTRIES.map { it.iso }.toSet().size)
        assertEquals(emptyList(), PHONE_COUNTRIES.filter { it.dial.isEmpty() || !it.dial.all(Char::isDigit) })
    }
}
