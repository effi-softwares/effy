package com.effyshopping.mobile.kit.legal

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

/** 128: the published set's decoder and the per-document choice (data-model.md, "The choice"). */
class LegalDocumentSetTest {
    @Test
    fun `a set decodes - unknown fields are ignored and a revision past Int is a Long`() {
        val decoded = decodeLegalDocumentSet(setJson("driver", 4_000_000_000L, docJson("driver-terms", "v1"), extra = """, "later": true"""), "driver")
        val ok = assertIs<DecodedLegalDocuments.Ok>(decoded)
        assertEquals(4_000_000_000L, ok.set.revision)
        assertEquals(listOf("driver-terms"), ok.set.documents.map { it.slug })
    }

    @Test
    fun `a file the app cannot use is rejected with its reason`() {
        assertEquals("unreadable", (decodeLegalDocumentSet("<html>", "driver") as DecodedLegalDocuments.Rejected).reason)
        assertEquals("unreadable", (decodeLegalDocumentSet("""{"format":1,"audience":"driver","revision":1,"documents":[]}""", "driver") as DecodedLegalDocuments.Rejected).reason)
        assertEquals("unknown_format", (decodeLegalDocumentSet(setJson("driver", 1, docJson("a", "v1"), format = 2), "driver") as DecodedLegalDocuments.Rejected).reason)
        assertEquals("wrong_audience", (decodeLegalDocumentSet(setJson("customer", 1, docJson("a", "v1")), "driver") as DecodedLegalDocuments.Rejected).reason)
    }

    @Test
    fun `version numbers and dates`() {
        assertEquals(12, versionNumber("v12"))
        assertEquals(0, versionNumber("draft"))
        assertEquals("8 Dec 2026", legalDate("2026-12-08"))
        assertEquals("soon", legalDate("soon"))
    }

    @Test
    fun `with nothing received the built-in copy is shown, in order`() {
        val builtIn = parsed(setJson("driver", 0, docJson("b", "v1", order = 2), docJson("a", "v1", order = 1)))
        assertEquals(listOf("a", "b"), chooseDocuments(builtIn, null).map { it.slug })
    }

    @Test
    fun `the held copy wins unless the built-in one is newer`() {
        val builtIn = parsed(
            setJson(
                "driver", 0,
                docJson("same", "v1", body = "built-in"),
                docJson("higher", "v3", body = "built-in"),
                docJson("later", "v2", date = "2026-12-20", body = "built-in"),
                docJson("older", "v1", body = "built-in"),
                docJson("only-built-in", "v1", order = 9, body = "built-in"),
            ),
        )
        val held = parsed(
            setJson(
                "driver", 7,
                docJson("same", "v1", body = "held"),
                docJson("higher", "v2", body = "held"),
                docJson("later", "v2", date = "2026-12-08", body = "held"),
                docJson("older", "v2", body = "held"),
            ),
        )
        val chosen = chooseDocuments(builtIn, held).associate { it.slug to it.body }
        assertEquals("held", chosen["same"], "equal version and date: the held copy")
        assertEquals("built-in", chosen["higher"])
        assertEquals("built-in", chosen["later"])
        assertEquals("held", chosen["older"])
        assertEquals("built-in", chosen["only-built-in"], "a document the held set predates")
    }

    private fun parsed(text: String) = (decodeLegalDocumentSet(text, "driver") as DecodedLegalDocuments.Ok).set
}

internal fun docJson(slug: String, version: String, order: Int = 1, date: String = "2026-12-08", body: String = "Words.") =
    """{"slug":"$slug","title":"T $slug","category":"legal","order":$order,"version":"$version","effectiveDate":"$date","body":"$body"}"""

internal fun setJson(audience: String, revision: Long, vararg docs: String, format: Int = 1, extra: String = "") =
    """{"format":$format,"audience":"$audience","revision":$revision,"commit":null,"documents":[${docs.joinToString(",")}]$extra}"""
