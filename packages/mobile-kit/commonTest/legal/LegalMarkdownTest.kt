package com.effyshopping.mobile.kit.legal

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 128: the Kotlin parser gives the fixtures' blocks - the same as the website's TypeScript parser. */
class LegalMarkdownTest {
    private val cases = Json.parseToJsonElement(LEGAL_MARKDOWN_FIXTURE).jsonObject["cases"]!!.jsonArray

    @Test
    fun `every fixture parses to exactly its blocks`() {
        assertTrue(cases.size > 10)
        for (case in cases) {
            val c = case.jsonObject
            val name = c["name"]!!.jsonPrimitive.content
            val input = c["input"]!!.jsonPrimitive.content
            assertEquals(c["blocks"], JsonArray(parseLegalMarkdown(input).map(::toJson)), name)
        }
    }

    // The TypeScript shapes (packages/legal-content/src/types.ts): a run leaves out what it is not.
    private fun toJson(block: LegalBlock): JsonElement = when (block) {
        is LegalBlock.Heading -> obj("kind" to JsonPrimitive("heading"), "level" to JsonPrimitive(block.level), "runs" to runs(block.runs))
        is LegalBlock.Paragraph -> obj("kind" to JsonPrimitive("paragraph"), "runs" to runs(block.runs))
        is LegalBlock.ListBlock -> obj(
            "kind" to JsonPrimitive("list"),
            "ordered" to JsonPrimitive(block.ordered),
            "items" to JsonArray(block.items.map(::runs)),
        )
        is LegalBlock.Table -> obj(
            "kind" to JsonPrimitive("table"),
            "header" to JsonArray(block.header.map(::runs)),
            "rows" to JsonArray(block.rows.map { row -> JsonArray(row.map(::runs)) }),
        )
    }

    private fun runs(runs: List<LegalRun>) = JsonArray(
        runs.map { r ->
            JsonObject(
                buildMap {
                    put("text", JsonPrimitive(r.text))
                    if (r.bold) put("bold", JsonPrimitive(true))
                    if (r.italic) put("italic", JsonPrimitive(true))
                    r.href?.let { put("href", JsonPrimitive(it)) }
                },
            )
        },
    )

    private fun obj(vararg pairs: Pair<String, JsonElement>) = JsonObject(mapOf(*pairs))
}
