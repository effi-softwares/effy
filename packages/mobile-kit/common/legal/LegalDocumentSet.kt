package com.effyshopping.mobile.kit.legal

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * One audience's published documents (128, specs/128-in-app-documents/contracts/published-set.md): what `make legal-docs`
 * puts on the media CDN and, with `revision` 0, what `legal:gen` builds into each app. One format, one decoder.
 */
@Serializable
data class LegalDocumentSet(
    val format: Int,
    val audience: String,
    /** Higher wins between received sets; the built-in copy is 0. A Long: the publish uses Unix seconds as a floor. */
    val revision: Long,
    val commit: String? = null,
    val documents: List<LegalDoc>,
)

/** One document's current version. `body` is the constrained Markdown ([parseLegalMarkdown]). */
@Serializable
data class LegalDoc(
    val slug: String,
    val title: String,
    /** `legal` | `info` | `guide`; an app lists one it does not know under its last group, never drops it. */
    val category: String,
    val order: Int,
    val version: String,
    val effectiveDate: String,
    val body: String,
)

/** The format this app reads. A file in another format is someone else's - kept out, never guessed at. */
const val LEGAL_DOCUMENTS_FORMAT = 1

sealed interface DecodedLegalDocuments {
    data class Ok(val set: LegalDocumentSet) : DecodedLegalDocuments

    /** `unreadable` | `unknown_format` | `wrong_audience` - the words sent with `legal_documents_rejected`. */
    data class Rejected(val reason: String) : DecodedLegalDocuments
}

private val json = Json { ignoreUnknownKeys = true }

fun decodeLegalDocumentSet(text: String, audience: String): DecodedLegalDocuments {
    val set = try {
        json.decodeFromString(LegalDocumentSet.serializer(), text)
    } catch (_: Exception) {
        return DecodedLegalDocuments.Rejected("unreadable")
    }
    return when {
        set.format != LEGAL_DOCUMENTS_FORMAT -> DecodedLegalDocuments.Rejected("unknown_format")
        set.audience != audience -> DecodedLegalDocuments.Rejected("wrong_audience")
        set.documents.isEmpty() -> DecodedLegalDocuments.Rejected("unreadable")
        else -> DecodedLegalDocuments.Ok(set)
    }
}

/** `v12` → 12. Anything else is 0, so it never beats a real version. */
fun versionNumber(version: String): Int = Regex("^v(\\d+)$").find(version.trim())?.groupValues?.get(1)?.toIntOrNull() ?: 0

/** True when [a] is a newer wording than [b]: a higher version, or the same version from a later date. */
fun isNewerDocument(a: LegalDoc, b: LegalDoc): Boolean {
    val av = versionNumber(a.version)
    val bv = versionNumber(b.version)
    return av > bv || (av == bv && a.effectiveDate > b.effectiveDate)
}

/**
 * What the app shows (data-model.md, "The choice"): the held set, except where the copy built into the app is newer, plus
 * any document the app was built with that the held set predates. In production a wording change always moves the
 * version or the date (the publish refuses otherwise), so nothing older is ever shown after something newer.
 */
fun chooseDocuments(builtIn: LegalDocumentSet, held: LegalDocumentSet?): List<LegalDoc> {
    if (held == null) return builtIn.documents.sortedBy { it.order }
    val chosen = held.documents.associateBy { it.slug }.toMutableMap()
    for (b in builtIn.documents) {
        val h = chosen[b.slug]
        if (h == null || isNewerDocument(b, h)) chosen[b.slug] = b
    }
    return chosen.values.sortedBy { it.order }
}

/** "2026-12-08" → "8 Dec 2026". Anything not in that shape is shown as given. */
fun legalDate(iso: String): String {
    val parts = iso.split("-")
    val month = parts.getOrNull(1)?.toIntOrNull()
    val day = parts.getOrNull(2)?.toIntOrNull()
    if (parts.size != 3 || month == null || day == null || month !in 1..12) return iso
    val names = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    return "$day ${names[month - 1]} ${parts[0]}"
}
