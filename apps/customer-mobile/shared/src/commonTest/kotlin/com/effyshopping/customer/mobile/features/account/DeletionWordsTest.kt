package com.effyshopping.customer.mobile.features.account

import com.effyshopping.customer.mobile.features.account.domain.DeletionStage
import com.effyshopping.customer.mobile.features.account.domain.daysLeftSpoken
import com.effyshopping.customer.mobile.features.account.domain.daysLeftWords
import com.effyshopping.customer.mobile.features.account.domain.deletionDate
import com.effyshopping.customer.mobile.features.account.domain.deletionTimeline
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals

/** 122: the same words as the website and the emails, held to the same fixtures. */
class DeletionWordsTest {
    private val fixtures = Json.parseToJsonElement(DELETION_FIXTURES).jsonObject
    private fun rows(key: String) = fixtures.getValue(key).jsonArray.map { it.jsonObject }
    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content
    private fun pairs(key: String) =
        fixtures.getValue(key).jsonArray.map { p -> p.jsonArray.map { it.jsonPrimitive.content } }

    @Test
    fun `dates say the year only when it changes`() {
        rows("dates").forEach { assertEquals(it.text("words"), deletionDate(it.text("date"), it.text("reference"))) }
    }

    @Test
    fun `the timeline says the same at both stages`() {
        rows("timelines").forEach { row ->
            val review = row.text("stage") == "review"
            val steps = deletionTimeline(if (review) DeletionStage.REVIEW else DeletionStage.CLOSED, row.text("closesOn"), row.text("eraseOn"))
            val expected = row.getValue("steps").jsonArray.map { it.jsonObject }
            assertEquals(expected.map { it.text("state") to it.text("when") }, steps.map { it.state.name.lowercase() to it.whenWords })
            assertEquals(pairs(if (review) "reviewText" else "closedText"), steps.map { listOf(it.title, it.detail) })
        }
    }

    @Test
    fun `the countdown counts, and the last day is a sentence`() {
        rows("words").forEach {
            val days = it.getValue("days").jsonPrimitive.int
            assertEquals(it.text("words"), daysLeftWords(days))
            assertEquals(it.text("spoken"), daysLeftSpoken(days))
        }
    }
}
