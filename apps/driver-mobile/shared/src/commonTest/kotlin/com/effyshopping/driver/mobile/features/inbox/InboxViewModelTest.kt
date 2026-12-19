package com.effyshopping.driver.mobile.features.inbox

import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.push.DriverDestination
import com.effyshopping.driver.mobile.features.inbox.domain.InboxActions
import com.effyshopping.driver.mobile.features.inbox.domain.InboxItem
import com.effyshopping.driver.mobile.features.inbox.domain.InboxPage
import com.effyshopping.driver.mobile.features.inbox.domain.InboxRepository
import com.effyshopping.driver.mobile.features.inbox.domain.InboxRow
import com.effyshopping.driver.mobile.features.inbox.domain.InboxTab
import com.effyshopping.driver.mobile.features.inbox.domain.TestResult
import com.effyshopping.driver.mobile.features.inbox.domain.foldInbox
import com.effyshopping.driver.mobile.features.inbox.domain.groupByDay
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** The driver inbox (110 US3): the pinned catch-up notice on top, seen on open, archive and undo, unread only. */
@OptIn(ExperimentalCoroutinesApi::class)
class InboxViewModelTest {
    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private class FakeRepo : InboxRepository {
        val calls = mutableListOf<String>()
        var items = listOf(item("r1", "2026-11-09T07:00:00.000001Z", "route_assigned", destination = DriverDestination.Route("r1")))
        override suspend fun page(tab: InboxTab, cursor: String?): InboxPage {
            calls += "page:${tab.name}"
            return InboxPage(
                pinned = listOf(item("runs", "2026-11-09T08:00:00.000002Z", "driver_runs_today", important = true, destination = DriverDestination.Today)),
                items = items,
                nextCursor = null,
                unseenCount = 2,
            )
        }
        override suspend fun unseenCount() = 2
        override suspend fun markSeen(before: String): Int { calls += "seen:$before"; return 0 }
        override suspend fun readAll(before: String): Int { calls += "readAll:$before"; return 0 }
        override suspend fun setArchived(id: String, archived: Boolean) { calls += "archived:$id:$archived" }
        override suspend fun markRead(id: String) { calls += "read:$id" }
        override suspend fun sendTest() = TestResult.SENT
    }

    private companion object {
        fun item(id: String, at: String, type: String, important: Boolean = false, destination: DriverDestination?, thread: String? = null, read: Boolean = false) =
            InboxItem(id, type, "work", important, "t-$id", "b", destination, at, read = read, thread = thread)
    }

    private val events = mutableListOf<AnalyticsEvent>()
    private fun vm(repo: FakeRepo) = InboxViewModel(InboxActions(repo), MutableSharedFlow(), onCount = {}, track = { events += it })

    @Test
    fun opens_with_the_catch_up_notice_pinned_and_marks_everything_shown_as_seen() {
        val repo = FakeRepo()
        val st = vm(repo).state.value
        assertEquals(listOf("runs"), st.pinned.map { it.id })
        assertEquals(listOf("r1"), st.items.map { it.id })
        assertTrue("seen:2026-11-09T08:00:00.000002Z" in repo.calls)
    }

    @Test
    fun archive_undo_and_tap() {
        val repo = FakeRepo()
        val vm = vm(repo)
        val a = vm.archive(InboxRow(vm.state.value.pinned.first()))!!
        assertTrue(vm.state.value.pinned.isEmpty())
        vm.undo(a)
        assertEquals(listOf("runs"), vm.state.value.pinned.map { it.id })
        vm.opened(vm.state.value.items.first())
        assertTrue(vm.state.value.items.first().read)
        assertTrue("read:r1" in repo.calls)
    }

    @Test
    fun a_tab_reads_again_and_mark_all_read_clears_every_dot() {
        val repo = FakeRepo()
        val vm = vm(repo)
        vm.selectTab(InboxTab.FROM_EFFY)
        assertTrue("page:FROM_EFFY" in repo.calls)
        assertEquals("announcements,important", InboxTab.FROM_EFFY.categories)
        vm.markAllRead()
        assertFalse(vm.state.value.anyUnread)
    }

    @Test
    fun groups_by_day() {
        val items = listOf("A", "B", "C", "D").map { item(it.lowercase(), it, "route_assigned", destination = null) }
        val days = mapOf("A" to "2026-11-09", "B" to "2026-11-08", "C" to "2026-11-03", "D" to "2026-11-01")
        val groups = groupByDay(foldInbox(items), today = "2026-11-09") { days[it] }
        assertEquals(listOf("Today", "Yesterday", "Last 7 days", "Earlier"), groups.map { it.heading })
    }

    // ---- 123: one row per run ----

    private fun runs() = FakeRepo().apply {
        items = listOf(
            item("chg", "2026-11-09T07:30:00.000003Z", "route_changed", destination = DriverDestination.Route("r1"), thread = "route:r1"),
            item("veh", "2026-11-09T07:20:00.000002Z", "vehicle_cleared", destination = DriverDestination.Today),
            item("asg", "2026-11-09T07:00:00.000001Z", "route_assigned", destination = DriverDestination.Route("r1"), thread = "route:r1", read = true),
        )
    }

    @Test
    fun a_route_is_one_row_and_opening_it_reads_it_all() {
        val vm = vm(runs())
        assertEquals(listOf("chg" to listOf("asg"), "veh" to emptyList()), vm.state.value.rows.map { r -> r.lead.id to r.earlier.map { it.id } })
        vm.opened(vm.state.value.rows.first().lead)
        assertTrue(vm.state.value.rows.first().read)
        assertFalse(vm.state.value.items.first { it.id == "veh" }.read)
    }

    @Test
    fun archiving_a_route_takes_the_row_and_undo_puts_it_back() {
        val repo = runs()
        val vm = vm(repo)
        val a = vm.archive(vm.state.value.rows.first())!!
        assertEquals(listOf("veh"), vm.state.value.items.map { it.id })
        assertEquals(listOf("archived:chg:true"), repo.calls.filter { it.startsWith("archived") })
        vm.undo(a)
        assertEquals(listOf("chg", "veh", "asg"), vm.state.value.items.map { it.id })
    }

    @Test
    fun undo_waits_for_the_archive_so_the_restore_is_never_sent_first() {
        val gate = CompletableDeferred<Unit>()
        val sent = mutableListOf<String>()
        val repo = object : InboxRepository by FakeRepo() {
            override suspend fun setArchived(id: String, archived: Boolean) {
                if (archived) gate.await()
                sent += "$id:$archived"
            }
        }
        val vm = InboxViewModel(InboxActions(repo), MutableSharedFlow(), onCount = {}, track = {})
        vm.undo(vm.archive(vm.state.value.rows.first())!!)
        assertTrue(sent.isEmpty(), "the restore waits")
        gate.complete(Unit)
        assertEquals(listOf("r1:true", "r1:false"), sent)
    }

    @Test
    fun archived_lists_what_was_archived_and_a_swipe_there_restores_it() {
        val repo = FakeRepo()
        val vm = vm(repo)
        vm.selectTab(InboxTab.ARCHIVED)
        assertTrue("page:ARCHIVED" in repo.calls)
        val moved = vm.restore(vm.state.value.rows.first())!!
        assertFalse(moved.archived)
        vm.undo(moved)
        assertEquals(listOf("archived:r1:false", "archived:r1:true"), repo.calls.filter { it.startsWith("archived") })
    }

    @Test
    fun the_test_says_what_happened() {
        assertTrue(com.effyshopping.driver.mobile.features.inbox.presentation.testWords(TestResult.SENT)!!.startsWith("Sent"))
        assertTrue(com.effyshopping.driver.mobile.features.inbox.presentation.testWords(TestResult.TOO_SOON)!!.contains("minute"))
        assertEquals(null, com.effyshopping.driver.mobile.features.inbox.presentation.testWords(null))
    }
}
