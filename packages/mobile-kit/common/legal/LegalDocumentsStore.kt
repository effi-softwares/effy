package com.effyshopping.mobile.kit.legal

import kotlinx.serialization.Serializable

/**
 * Where the documents are kept on the phone (128). Each app adapts its own key-value store - the customer app's
 * `DevicePreferences`, the driver app's multiplatform-settings `Settings` - so mobile-kit depends on neither. Documents
 * are not personal: the value is the phone's, kept across sign-out and a change of driver.
 */
interface LegalDocumentsStore {
    fun getString(key: String): String?

    fun putString(key: String, value: String)
}

/** The newest set received, exactly as sent, with its ETag (for If-None-Match) and its revision. */
@Serializable
data class HeldDocuments(val body: String, val etag: String? = null, val revision: Long)

object LegalDocumentsKeys {
    const val HELD = "legal_documents.held"
}

/** An in-memory store, for tests and previews. */
class InMemoryLegalDocumentsStore : LegalDocumentsStore {
    private val values = mutableMapOf<String, String>()

    override fun getString(key: String): String? = values[key]

    override fun putString(key: String, value: String) {
        values[key] = value
    }
}
