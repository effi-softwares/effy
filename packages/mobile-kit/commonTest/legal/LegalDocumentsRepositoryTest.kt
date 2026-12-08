package com.effyshopping.mobile.kit.legal

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.TestResult
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 128: the phone's documents - built-in first, a newer published set after, never older, never a signed-in request. */
class LegalDocumentsRepositoryTest {
    private val builtIn = setJson("driver", 0, docJson("driver-terms", "v1", body = "built-in"))
    private var clock = 1_000_000L
    private val rejected = mutableListOf<String>()
    private val requests = mutableListOf<Map<String, String?>>()

    private fun repo(store: LegalDocumentsStore = InMemoryLegalDocumentsStore(), answer: () -> Answer): LegalDocumentsRepository {
        val engine = MockEngine { request ->
            requests += mapOf(
                "ifNoneMatch" to request.headers[HttpHeaders.IfNoneMatch],
                "authorization" to request.headers[HttpHeaders.Authorization],
            )
            when (val a = answer()) {
                is Answer.Body -> respond(a.body, HttpStatusCode.OK, headersOf(HttpHeaders.ETag, a.etag))
                Answer.NotModified -> respond("", HttpStatusCode.NotModified)
                Answer.ServerError -> respondError(HttpStatusCode.InternalServerError)
                Answer.Offline -> throw RuntimeException("offline")
            }
        }
        return LegalDocumentsRepository(
            client = HttpClient(engine) { expectSuccess = false },
            url = "https://media.example.test/legal-documents/driver.json",
            audience = "driver",
            builtIn = { builtIn },
            store = store,
            now = { clock },
            onRejected = { rejected += it },
        )
    }

    private fun LegalDocsState.bodies() = (this as LegalDocsState.Ready).documents.associate { it.slug to it.body }

    private fun LegalDocumentsRepository.bodies() = documents.value.bodies()

    @Test
    fun `loading until read, then the built-in copy alone`() = realTime {
        val r = repo { Answer.NotModified }
        assertIs<LegalDocsState.Loading>(r.documents.value)
        r.load()
        assertEquals(mapOf("driver-terms" to "built-in"), r.bodies())
    }

    @Test
    fun `a higher revision is held and shown - and kept for the next launch`() = realTime {
        val store = InMemoryLegalDocumentsStore()
        val r = repo(store) { Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "published")), "\"e1\"") }
        r.load()
        val taken = r.documents.value
        r.refresh()
        assertEquals(mapOf("driver-terms" to "published"), r.bodies())
        assertEquals(mapOf("driver-terms" to "built-in"), taken.bodies(), "a value a screen took earlier is unchanged")

        val nextLaunch = repo(store) { Answer.Offline }
        nextLaunch.load()
        assertEquals(mapOf("driver-terms" to "published"), nextLaunch.bodies(), "offline: the held copy")
    }

    @Test
    fun `an equal revision changes nothing and a lower one is too old`() = realTime {
        var next: Answer = Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "five")), "\"e5\"")
        val r = repo { next }
        r.refresh()
        next = Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "five again")), "\"e5b\"")
        r.refresh(force = true)
        assertEquals("five", r.bodies()["driver-terms"])
        next = Answer.Body(setJson("driver", 4, docJson("driver-terms", "v1", body = "four")), "\"e4\"")
        r.refresh(force = true)
        assertEquals("five", r.bodies()["driver-terms"])
        assertEquals(listOf("too_old"), rejected)
    }

    @Test
    fun `an unreadable file is reported and the held copy kept`() = realTime {
        var next: Answer = Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "five")), "\"e5\"")
        val r = repo { next }
        r.refresh()
        next = Answer.Body("<html>oops</html>", "\"bad\"")
        r.refresh(force = true)
        next = Answer.Body(setJson("customer", 9, docJson("privacy-policy", "v3")), "\"c\"")
        r.refresh(force = true)
        assertEquals("five", r.bodies()["driver-terms"])
        assertEquals(listOf("unreadable", "wrong_audience"), rejected)
    }

    @Test
    fun `the saved ETag is sent and a 304 keeps everything`() = realTime {
        var next: Answer = Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "five")), "\"e5\"")
        val r = repo { next }
        r.refresh()
        next = Answer.NotModified
        r.refresh(force = true)
        assertNull(requests[0]["ifNoneMatch"])
        assertEquals("\"e5\"", requests[1]["ifNoneMatch"])
        assertEquals("five", r.bodies()["driver-terms"])
    }

    @Test
    fun `only a completed check starts the five minutes`() = realTime {
        var next: Answer = Answer.Offline
        val r = repo { next }
        r.refresh()
        r.refresh()
        assertEquals(2, requests.size, "a failed attempt does not hold the next one back")
        next = Answer.ServerError
        r.refresh()
        assertEquals(3, requests.size)
        next = Answer.NotModified
        r.refresh()
        r.refresh()
        assertEquals(4, requests.size, "a completed check holds the next one back")
        clock += 300_000
        r.refresh()
        assertEquals(5, requests.size)
        r.refresh(force = true)
        assertEquals(6, requests.size)
    }

    @Test
    fun `coming back to the app finds a newer set - for screens opened afterwards only`() = realTime {
        var next: Answer = Answer.Body(setJson("driver", 5, docJson("driver-terms", "v1", body = "five")), "\"e5\"")
        val r = repo { next }
        r.load()
        r.refresh()
        val openScreen = r.documents.value
        // Published meanwhile; the app comes back within five minutes: no request, nothing changes.
        next = Answer.Body(setJson("driver", 6, docJson("driver-terms", "v2", body = "six")), "\"e6\"")
        clock += 60_000
        r.refresh()
        assertEquals(1, requests.size)
        assertEquals("five", r.bodies()["driver-terms"])
        // Back after the five minutes: the newer set replaces Ready for whoever reads next.
        clock += 300_000
        r.refresh()
        assertEquals("six", r.bodies()["driver-terms"])
        assertEquals("five", openScreen.bodies()["driver-terms"], "a screen that took the earlier set keeps it")
    }

    @Test
    fun `no sign-in token is ever sent`() = realTime {
        val r = repo { Answer.NotModified }
        r.refresh()
        assertTrue(requests.isNotEmpty())
        assertTrue(requests.all { it["authorization"] == null })
    }

    @Test
    fun `nothing is asked without an address`() = realTime {
        val r = LegalDocumentsRepository(
            client = HttpClient(MockEngine { error("no request expected") }),
            url = "",
            audience = "driver",
            builtIn = { builtIn },
            store = InMemoryLegalDocumentsStore(),
            now = { clock },
            onRejected = { rejected += it },
        )
        r.refresh()
        r.load()
        assertEquals(mapOf("driver-terms" to "built-in"), r.bodies())
    }

    // The request's timeout must run on the real clock: under runTest's virtual one it fires before the engine answers.
    private fun realTime(block: suspend () -> Unit): TestResult = runTest { withContext(Dispatchers.Default) { block() } }

    private sealed interface Answer {
        data class Body(val body: String, val etag: String) : Answer
        data object NotModified : Answer
        data object ServerError : Answer
        data object Offline : Answer
    }
}
