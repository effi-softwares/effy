package com.effyshopping.mobile.kit.legal

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 128 A: the Kotlin splitter gives the fixtures' groups - the same as the website's `questionGroups`. */
class LegalQuestionsTest {
    private val cases = Json.parseToJsonElement(LEGAL_MARKDOWN_FIXTURE).jsonObject["questions"]!!.jsonArray

    @Test
    fun `every questions fixture splits to exactly its groups`() {
        assertTrue(cases.size > 2)
        for (case in cases) {
            val c = case.jsonObject
            val name = c["name"]!!.jsonPrimitive.content
            val groups = legalQuestionGroups(c["input"]!!.jsonPrimitive.content).map { g ->
                JsonObject(
                    mapOf(
                        "title" to JsonPrimitive(g.title),
                        "questions" to JsonArray(
                            g.questions.map { q -> JsonObject(mapOf("question" to JsonPrimitive(q.question), "answer" to JsonPrimitive(q.answer))) },
                        ),
                    ),
                )
            }
            assertEquals(c["groups"], JsonArray(groups), name)
        }
    }
}
