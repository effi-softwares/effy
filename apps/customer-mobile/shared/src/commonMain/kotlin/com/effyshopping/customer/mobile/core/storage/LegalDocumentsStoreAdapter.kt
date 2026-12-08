package com.effyshopping.customer.mobile.core.storage

import com.effyshopping.mobile.kit.legal.LegalDocumentsStore

/**
 * 128: the newest documents set received, in this app's own preference store. The DEVICE'S, not a shopper's: documents
 * are public words, so they stay through sign-out and are read before sign-in.
 */
class DevicePreferencesLegalDocumentsStore(private val preferences: DevicePreferences) : LegalDocumentsStore {
    override fun getString(key: String): String? = preferences.getString(key)

    override fun putString(key: String, value: String) = preferences.putString(key, value)
}
