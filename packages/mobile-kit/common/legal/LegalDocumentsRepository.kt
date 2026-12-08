package com.effyshopping.mobile.kit.legal

import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json

/** What a documents screen draws: its skeleton while the phone's copies are read, then the chosen documents. */
sealed interface LegalDocsState {
    data object Loading : LegalDocsState

    data class Ready(val documents: List<LegalDoc>) : LegalDocsState
}

/**
 * The phone's documents (128). It holds the newest set received from `https://media.<zone>/legal-documents/<audience>.json`
 * and offers [chooseDocuments] of that and the copy built into the app ([builtIn]).
 *
 * [client] MUST be the app's plain client (`HttpClient(httpEngine()) { expectSuccess = false }`, as 121's update check
 * uses) - never the signed-in one: documents are public and read before sign-in, and the request carries nothing about
 * the person (FR-015).
 *
 * Never throws (a cancelled caller is let go). A file it cannot use is reported through [onRejected] with one word -
 * `unreadable`, `unknown_format`, `wrong_audience` or `too_old` - and the phone keeps what it holds (FR-016).
 */
class LegalDocumentsRepository(
    private val client: HttpClient,
    private val url: String,
    private val audience: String,
    private val builtIn: suspend () -> String,
    private val store: LegalDocumentsStore,
    private val now: () -> Long,
    private val onRejected: (String) -> Unit,
    private val minIntervalMs: Long = 300_000,
    private val timeoutMs: Long = 10_000,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val mutex = Mutex()
    private val state = MutableStateFlow<LegalDocsState>(LegalDocsState.Loading)
    private var builtInSet: LegalDocumentSet? = null

    /** When a check last COMPLETED (200 or 304). A failed or offline attempt leaves it, so the next one goes out. */
    private var lastCompletedAt: Long? = null

    val documents: StateFlow<LegalDocsState> = state.asStateFlow()

    /** Reads the built-in copy (once) and the held one, and publishes the choice. Safe to call again. */
    suspend fun load() {
        mutex.withLock { if (state.value is LegalDocsState.Loading) publishLocked() }
    }

    /**
     * Asks for a newer set, at most once per [minIntervalMs] of completed checks unless [force]d. A newer set replaces
     * the state for screens opened afterwards; an open screen keeps what it took (FR-012).
     */
    suspend fun refresh(force: Boolean = false) {
        if (url.isBlank()) return
        mutex.withLock {
            val last = lastCompletedAt
            if (!force && last != null && now() - last < minIntervalMs) return
            if (state.value is LegalDocsState.Loading) publishLocked()
            val held = heldLocked()
            try {
                withTimeoutOrNull(timeoutMs) {
                    val response = client.get(url) { held?.etag?.let { header(HttpHeaders.IfNoneMatch, it) } }
                    when (response.status) {
                        HttpStatusCode.NotModified -> lastCompletedAt = now()
                        HttpStatusCode.OK -> {
                            lastCompletedAt = now()
                            receivedLocked(response.bodyAsText(), response.headers[HttpHeaders.ETag], held)
                        }
                        else -> Unit
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                // Offline, a timeout or a broken connection: keep what the phone holds; the next check tries again.
            }
        }
    }

    private fun receivedLocked(body: String, etag: String?, held: HeldDocuments?) {
        when (val decoded = decodeLegalDocumentSet(body, audience)) {
            is DecodedLegalDocuments.Rejected -> onRejected(decoded.reason)
            is DecodedLegalDocuments.Ok -> {
                val heldRevision = held?.revision ?: 0L
                when {
                    decoded.set.revision < heldRevision -> onRejected("too_old")
                    decoded.set.revision == heldRevision && held != null -> Unit
                    else -> {
                        store.putString(
                            LegalDocumentsKeys.HELD,
                            json.encodeToString(HeldDocuments.serializer(), HeldDocuments(body, etag, decoded.set.revision)),
                        )
                        state.value = LegalDocsState.Ready(chooseDocuments(builtInLocked(), decoded.set))
                    }
                }
            }
        }
    }

    private suspend fun publishLocked() {
        val builtInSet = loadBuiltInLocked()
        val heldSet = heldLocked()?.let { (decodeLegalDocumentSet(it.body, audience) as? DecodedLegalDocuments.Ok)?.set }
        state.value = LegalDocsState.Ready(chooseDocuments(builtInSet, heldSet))
    }

    private suspend fun loadBuiltInLocked(): LegalDocumentSet {
        builtInSet?.let { return it }
        val text = try {
            builtIn()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        // The built-in copy is generated and tested (legal:gen / legal:check); an empty set only stands in for a broken build.
        val set = text?.let { (decodeLegalDocumentSet(it, audience) as? DecodedLegalDocuments.Ok)?.set }
            ?: LegalDocumentSet(LEGAL_DOCUMENTS_FORMAT, audience, 0, null, emptyList())
        builtInSet = set
        return set
    }

    private fun builtInLocked(): LegalDocumentSet = builtInSet ?: LegalDocumentSet(LEGAL_DOCUMENTS_FORMAT, audience, 0, null, emptyList())

    private fun heldLocked(): HeldDocuments? =
        store.getString(LegalDocumentsKeys.HELD)?.let { runCatching { json.decodeFromString(HeldDocuments.serializer(), it) }.getOrNull() }
}
