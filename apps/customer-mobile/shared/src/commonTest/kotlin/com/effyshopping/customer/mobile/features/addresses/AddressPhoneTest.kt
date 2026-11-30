package com.effyshopping.customer.mobile.features.addresses

import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The app's phone rule is the shared fixture's table of cases. */
class AddressPhoneTest {
    private val root = Json.parseToJsonElement(ADDRESS_PHONE_FIXTURE).jsonObject
    private val cases = root.getValue("cases").jsonArray.map { it.jsonObject }

    @Test
    fun the_fixture_is_not_empty() {
        assertTrue(cases.size > 20)
    }

    @Test
    fun every_case_matches_the_fixture() {
        for (c in cases) {
            val input = c.getValue("input").let { if (it is JsonNull) null else it.jsonPrimitive.content }
            val expected = c.getValue("problem").let { if (it is JsonNull) null else it.jsonPrimitive.content }
            assertEquals(expected, AddressPhone.problem(input)?.name?.lowercase(), "input: $input")
            assertEquals(expected == null, AddressPhone.callable(input), "input: $input")
        }
    }

    @Test
    fun a_problem_is_said_in_the_fixture_words() {
        val words = root.getValue("words").jsonObject
        assertEquals(words.getValue("missing").jsonPrimitive.content, AddressPhone.words(AddressPhone.Problem.MISSING))
        assertEquals(words.getValue("invalid").jsonPrimitive.content, AddressPhone.words(AddressPhone.Problem.INVALID))
        assertEquals(root.getValue("code").jsonPrimitive.content, AddressPhone.CODE)
    }
}
