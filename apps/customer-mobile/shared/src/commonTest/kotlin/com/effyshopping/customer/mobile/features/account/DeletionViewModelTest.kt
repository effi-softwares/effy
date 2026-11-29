package com.effyshopping.customer.mobile.features.account

import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.observability.AnalyticsDriver
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.core.observability.NoOpAnalyticsDriver
import com.effyshopping.customer.mobile.features.account.domain.ActiveClosure
import com.effyshopping.customer.mobile.features.account.domain.ClosedAccount
import com.effyshopping.customer.mobile.features.account.domain.ClosureBlocker
import com.effyshopping.customer.mobile.features.account.domain.ClosureBlockerKind
import com.effyshopping.customer.mobile.features.account.domain.ClosureChanged
import com.effyshopping.customer.mobile.features.account.domain.ClosurePreview
import com.effyshopping.customer.mobile.features.account.domain.ClosureRefusalWords
import com.effyshopping.customer.mobile.features.account.presentation.deletion.DeletionViewModel
import com.effyshopping.customer.mobile.features.auth.domain.ResendVerdict
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class DeletionViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @BeforeTest fun setUp() = Dispatchers.setMain(dispatcher)
    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private val clean = ClosurePreview(
        blockers = emptyList(), erased = emptyList(), kept = emptyList(),
        closesOn = "2026-11-29", eraseOn = "2026-12-29", activeRequest = null,
    )
    private val account = ClosedAccount("2026-11-29", "2026-12-29", "j•••@example.com")

    private inner class Harness {
        var preview: ClosurePreview = clean
        var codes = 0
        val closedWith = mutableListOf<String>()
        var onRequestCode: suspend () -> String = { "j•••@example.com" }
        var onClose: suspend (String) -> ClosedAccount = { account }
        val closed = mutableListOf<ClosedAccount>()
        var alreadyClosing = 0
        val events = mutableListOf<String>()

        val vm = DeletionViewModel(
            readPreview = { preview },
            requestCode = { codes++; onRequestCode() },
            close = { closedWith += it; onClose(it) },
            onClosed = { closed += it },
            onAlreadyClosing = { alreadyClosing++ },
            analytics = object : AnalyticsDriver by NoOpAnalyticsDriver {
                override fun capture(event: AnalyticsEvent) { events += event.name }
            },
        )
    }

    private fun flow(block: suspend TestScope.(Harness) -> Unit) = runTest(dispatcher) {
        val h = Harness()
        h.vm.start()
        runCurrent()
        block(h)
        // Let a running resend countdown finish, so nothing is left on the test scheduler.
        advanceTimeBy(60_000)
    }

    private suspend fun TestScope.onCode(h: Harness) {
        h.vm.sendFirstCode()
        runCurrent()
        assertTrue(h.vm.state.value.codeOpen)
    }

    @Test
    fun `nothing is sent until Continue`() = flow { h ->
        assertFalse(h.vm.state.value.codeOpen)
        assertEquals(0, h.codes)
        assertEquals(listOf("account_deletion_started"), h.events)
    }

    @Test
    fun `turning the phone keeps the sheet and what was typed`() = flow { h ->
        onCode(h)
        h.vm.setCode("7310")
        h.vm.start()
        runCurrent()
        assertTrue(h.vm.state.value.codeOpen)
        assertEquals("7310", h.vm.state.value.code)
    }

    @Test
    fun `another code only after 30 seconds`() = flow { h ->
        onCode(h)
        assertEquals(ResendVerdict.Cooldown, h.vm.state.value.resend)
        h.vm.resendCode()
        runCurrent()
        assertEquals(1, h.codes)

        advanceTimeBy(30_001)
        assertEquals(ResendVerdict.Allowed, h.vm.state.value.resend)
        h.vm.resendCode()
        runCurrent()
        assertEquals(2, h.codes)
        assertEquals("New code sent. Use the most recent email.", h.vm.state.value.info)
    }

    @Test
    fun `closing the sheet and Continue again does not send a second code while one is fresh`() = flow { h ->
        onCode(h)
        h.vm.closeCode()
        h.vm.sendFirstCode()
        runCurrent()
        assertEquals(1, h.codes)
        assertTrue(h.vm.state.value.codeOpen)
    }

    @Test
    fun `a wrong code keeps the person here with the digits they typed`() = flow { h ->
        onCode(h)
        h.onClose = { throw AppException(AppError.Validation(ClosureRefusalWords.WRONG_CODE)) }
        h.vm.setCode("111111")
        h.vm.delete()
        runCurrent()
        val s = h.vm.state.value
        assertTrue(s.codeOpen)
        assertEquals(ClosureRefusalWords.WRONG_CODE, s.error)
        assertEquals("111111", s.code)
        assertEquals(emptyList(), h.closed)
    }

    @Test
    fun `a payment going through names the order and can be tried again here`() = flow { h ->
        onCode(h)
        h.onClose = { throw AppException(AppError.Validation(ClosureRefusalWords.paymentInProgress("EFY-1"))) }
        h.vm.setCode("731058")
        h.vm.delete()
        runCurrent()
        assertEquals("A payment for order EFY-1 is going through. Try again in a few minutes.", h.vm.state.value.error)

        h.onClose = { account }
        h.vm.delete()
        runCurrent()
        assertEquals(listOf(account), h.closed)
        assertEquals(listOf("731058", "731058"), h.closedWith)
    }

    @Test
    fun `an order that became blocking shows the blocked screen`() = flow { h ->
        val blocked = clean.copy(blockers = listOf(ClosureBlocker(ClosureBlockerKind.ORDER_IN_TRANSIT, "EFY-1", "o1", "2026-12-05")))
        onCode(h)
        h.preview = blocked
        h.onClose = { throw ClosureChanged() }
        h.vm.delete()
        runCurrent()
        assertEquals(blocked, h.vm.state.value.preview)
        assertFalse(h.vm.state.value.codeOpen)
        assertNull(h.vm.state.value.error)
        assertEquals(0, h.alreadyClosing)
    }

    @Test
    fun `already closing somewhere else hands over to the session`() = flow { h ->
        h.preview = clean.copy(activeRequest = ActiveClosure("2026-11-29", "2026-12-29", 30, past = false, canRestore = true))
        h.onRequestCode = { throw ClosureChanged() }
        h.vm.sendFirstCode()
        runCurrent()
        assertEquals(1, h.alreadyClosing)
    }

    @Test
    fun `two taps delete once`() = flow { h ->
        onCode(h)
        val gate = CompletableDeferred<ClosedAccount>()
        h.onClose = { gate.await() }
        h.vm.setCode("731058")
        h.vm.delete()
        h.vm.delete()
        runCurrent()
        assertEquals(listOf("731058"), h.closedWith)
        h.vm.closeCode()
        assertTrue(h.vm.state.value.codeOpen, "it can't be closed while it is deleting")
        gate.complete(account)
        runCurrent()
        assertEquals(listOf(account), h.closed)
        assertEquals("account_deleted", h.events.last())
    }

    @Test
    fun `an unreadable preview can be tried again`() = runTest(dispatcher) {
        var fail = true
        val vm = DeletionViewModel(
            readPreview = { if (fail) throw AppException(AppError.Network) else clean },
            requestCode = { "" }, close = { account }, onClosed = { }, onAlreadyClosing = { }, analytics = NoOpAnalyticsDriver,
        )
        vm.start()
        runCurrent()
        assertEquals("No connection. Check your network and try again.", vm.state.value.error)
        fail = false
        vm.load()
        runCurrent()
        assertEquals(clean, vm.state.value.preview)
    }
}
