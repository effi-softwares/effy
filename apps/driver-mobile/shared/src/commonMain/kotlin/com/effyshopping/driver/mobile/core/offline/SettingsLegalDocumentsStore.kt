package com.effyshopping.driver.mobile.core.offline

import com.effyshopping.mobile.kit.legal.LegalDocumentsStore
import com.russhwolf.settings.Settings

/**
 * 128: the newest documents set received, in the app's settings store. The PHONE'S, not a driver's: documents are not
 * personal, so they stay through sign-out, Switch driver and [com.effyshopping.driver.mobile.app.AppContainer]'s
 * clearDriver (DriverStoresGuardTest lists this store with the phone's).
 */
class SettingsLegalDocumentsStore(private val settings: Settings) : LegalDocumentsStore {
    override fun getString(key: String): String? = settings.getStringOrNull(key)

    override fun putString(key: String, value: String) = settings.putString(key, value)
}
