package com.effyshopping.driver.mobile.guards

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * An Effy phone is shared (124): what the app keeps is either the PHONE'S or a DRIVER'S, and a driver's is cleared on
 * every way out (`AppContainer.clearDriver`) or marked with whose it is. A new store is put in one of these lists.
 */
class DriverStoresGuardTest {
    private val phones = setOf("SettingsAppUpdateStore", "SettingsLegalDocumentsStore", "AppearancePreferenceStore", "PhoneStore", "prefs")
    private val cleared = mapOf("LastCopies" to "lastCopies.clear()", "SettingsStopDrafts" to "stopDrafts.clear()")
    /** Unsent work: kept until its driver signs in here again, sent by nobody else. */
    private val owned = setOf("OfflineQueue", "ProofOutbox")

    private val src: File = generateSequence(File(System.getProperty("user.dir")!!)) { it.parentFile }
        .map { if (File(it, "src/commonMain").isDirectory) File(it, "src") else File(it, "shared/src") }
        .first { File(it, "commonMain").isDirectory }

    @Test
    fun `every store is the phone's, cleared, or owned`() {
        val lines = listOf("commonMain", "androidMain", "iosMain").flatMap { set ->
            File(src, set).walkTopDown().filter { it.extension == "kt" }.flatMap { it.readLines() }.toList()
        }.filter { Regex("""(?<![A-Za-z])Settings\(\)""").containsMatchIn(it) && !it.trim().startsWith("import") }
        val names = lines.map { line ->
            Regex("""([A-Za-z]+)\(Settings\(\)""").find(line)?.groupValues?.get(1) ?: Regex("""val ([a-z]+) by""").find(line)?.groupValues?.get(1) ?: line
        }.toSet()
        assertEquals(phones + cleared.keys + owned, names, "a store of this app is in none of the lists above")
    }

    @Test
    fun `what is a driver's is cleared on the way out`() {
        val container = File(src, "commonMain/kotlin/com/effyshopping/driver/mobile/app/AppContainer.kt").readText()
        val body = container.substringAfter("private fun clearDriver() {").substringBefore("\n    }")
        (cleared.values + listOf("phones.forgetSignIn()", "offlineQueue.clearRefused()", "pendingOpen.value = null")).forEach {
            assertTrue(it in body, "clearDriver() no longer calls $it")
        }
        owned.forEach { assertTrue(Regex("$it\\(Settings\\(\\).*owner = ").containsMatchIn(container), "$it must be given whose work it holds") }
        assertTrue("onSignedOut = ::clearDriver" in container)
    }
}
