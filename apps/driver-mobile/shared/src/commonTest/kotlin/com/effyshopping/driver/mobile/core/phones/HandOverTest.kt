package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.offline.OfflineQueue
import com.effyshopping.driver.mobile.core.offline.PendingAction
import com.effyshopping.driver.mobile.core.offline.PendingProof
import com.effyshopping.driver.mobile.core.offline.ProofFiles
import com.effyshopping.driver.mobile.core.offline.ProofOutbox
import com.effyshopping.driver.mobile.features.driver.domain.ShiftEnd
import com.russhwolf.settings.MapSettings
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class HandOverTest {
    private val did = mutableListOf<String>()
    private var waiting = emptyList<String>()
    private var refused = emptyList<PendingAction>()
    private var ended: PhoneAnswer<Unit> = PhoneAnswer.Ok(Unit)
    private var removed = false
    private var flushSends = false
    private var shift: ShiftEnd = ShiftEnd.Ended

    private fun handOver() = HandOver(
        flush = { did += "flush"; if (flushSends) waiting = emptyList() },
        waiting = { waiting },
        refused = { refused },
        clearRefused = { did += "clearRefused" },
        endShift = { did += "endShift"; shift },
        pushToken = { "tok" },
        unregisterPush = { did += "unregister:$it" },
        endSession = { r, t -> did += "end:$r:$t"; ended },
        signOut = { did += "signOut" },
        dropWork = { did += "drop"; 3 },
        isRemoved = { removed },
    )

    /** The order is the point: sent first, then the phone stops hearing for them, and only then are they signed out. */
    @Test fun work_is_sent_then_push_then_the_session_then_the_sign_out() = runTest {
        waiting = listOf("Deliver a drop"); flushSends = true
        assertEquals(HandOverResult.Done, handOver().run(HandOverReason.END_SHIFT, endsShift = true))
        assertEquals(listOf("flush", "endShift", "end:end_shift:tok", "unregister:tok", "clearRefused", "signOut"), did)
    }

    @Test fun unsent_work_stops_it_and_nothing_else_happens() = runTest {
        waiting = listOf("Deliver a drop", "Collect a stop")
        assertEquals(HandOverResult.Waiting(2, waiting), handOver().run(HandOverReason.SWITCH_DRIVER))
        assertEquals(listOf("flush"), did)
    }

    @Test fun no_connection_stops_it_even_with_nothing_to_send() = runTest {
        ended = PhoneAnswer.Offline
        assertEquals(HandOverResult.Waiting(0, emptyList()), handOver().run(HandOverReason.END_SHIFT))
        assertTrue("signOut" !in did)
    }

    @Test fun what_the_platform_refused_is_shown_before_the_phone_is_handed_on() = runTest {
        refused = listOf(PendingAction("c1", "p", "{}", "Collect a stop"))
        assertIs<HandOverResult.Refused>(handOver().run(HandOverReason.END_SHIFT))
        assertTrue("signOut" !in did)
        assertEquals(HandOverResult.Done, handOver().run(HandOverReason.END_SHIFT, seenRefused = true))
    }

    /** A stolen phone must not be able to keep a driver signed in by holding unsent work. */
    @Test fun a_removed_phone_is_never_held_by_what_it_cannot_send() = runTest {
        removed = true; waiting = listOf("Deliver a drop"); ended = PhoneAnswer.Removed
        assertEquals(HandOverResult.Done, handOver().run(HandOverReason.SWITCH_DRIVER))
        assertTrue(did.containsAll(listOf("drop", "signOut")))
    }

    @Test fun a_sign_in_already_ended_still_leaves() = runTest {
        for (a in listOf(PhoneAnswer.SignedOut, PhoneAnswer.Failed, PhoneAnswer.Unrecognised)) { ended = a; assertEquals(HandOverResult.Done, handOver().run(HandOverReason.OVERNIGHT)) }
    }

    /** Signed out with the shift still open would go on being given work nobody sees. */
    @Test fun a_shift_that_will_not_end_keeps_the_driver_signed_in() = runTest {
        for ((end, answer) in listOf(ShiftEnd.Offline to HandOverResult.Waiting(0, emptyList()), ShiftEnd.Failed to HandOverResult.NotEnded)) {
            shift = end
            assertEquals(answer, handOver().run(HandOverReason.END_SHIFT, endsShift = true))
            assertEquals(answer, handOver().endShiftHere())
        }
        assertTrue("signOut" !in did && did.none { it.startsWith("end:") })
    }

    /** 135: bags on board - the route is finished first, and there is no "end it anyway". */
    @Test fun a_route_with_bags_on_board_stops_the_shift_ending() = runTest {
        shift = ShiftEnd.RouteUnfinished("Finish your route first - you still have bags")
        assertEquals(HandOverResult.RouteUnfinished("Finish your route first - you still have bags"), handOver().run(HandOverReason.END_SHIFT, endsShift = true))
        assertTrue("signOut" !in did && did.none { it.startsWith("end:") })
    }

    /** 135: switching driver on an Effy phone with bags on board is refused by the platform; the driver stays. */
    @Test fun a_switch_with_bags_on_board_keeps_the_driver_signed_in() = runTest {
        ended = PhoneAnswer.RouteUnfinished("Finish your route first - you still have bags")
        assertEquals(HandOverResult.RouteUnfinished("Finish your route first - you still have bags"), handOver().run(HandOverReason.SWITCH_DRIVER))
        assertTrue("signOut" !in did)
    }

    @Test fun a_personal_phone_ends_the_shift_and_stays_signed_in() = runTest {
        assertEquals(HandOverResult.Done, handOver().endShiftHere())
        assertEquals(listOf("flush", "endShift", "clearRefused"), did)
    }

    @Test fun a_personal_phone_sends_first_too() = runTest {
        waiting = listOf("Deliver a drop")
        assertEquals(HandOverResult.Waiting(1, waiting), handOver().endShiftHere())
        assertTrue("endShift" !in did)
    }

    /** Taking a locked phone from someone does not end their shift: it is theirs, not the phone's. */
    @Test fun switching_driver_leaves_the_shift_alone() = runTest {
        assertEquals(HandOverResult.Done, handOver().run(HandOverReason.SWITCH_DRIVER))
        assertTrue("endShift" !in did)
    }
}

/** 124 FR-030: one driver's work is never sent as another's. */
class OwnedWorkTest {
    private var me: String? = "d1"
    private fun action(id: String) = PendingAction(changeId = id, path = "driver/v1/x", bodyJson = "{}", label = id)

    @Test fun work_is_sent_only_while_its_driver_is_signed_in() {
        val settings = MapSettings()
        val q = OfflineQueue(settings, owner = { me })
        q.enqueue(action("a"))
        me = "d2"
        q.enqueue(action("b"))
        assertEquals("b", q.peek()?.changeId)
        assertEquals(1, q.waiting)
        me = null // nobody is signed in: nothing may be sent
        assertEquals(null, q.peek())
        me = "d1"
        assertEquals("a", OfflineQueue(settings, owner = { me }).peek()?.changeId) // still theirs when reopened
    }

    @Test fun proofs_too() {
        val files = object : ProofFiles {
            override fun write(name: String, bytes: ByteArray) {}
            override fun read(name: String): ByteArray? = null
            override fun delete(name: String) {}
        }
        val box = ProofOutbox(MapSettings(), files, owner = { me })
        box.add(PendingProof("a", "stop", "deliver", "photo", null), ByteArray(1))
        me = "d2"
        assertTrue(box.mine().isEmpty())
        me = "d1"
        assertEquals(listOf("a"), box.mine().map { it.changeId })
    }

    /** Work saved by a build from before phones were shared has no owner: it is sent as it always was. */
    @Test fun older_work_is_still_sent() {
        val settings = MapSettings()
        settings.putString("driver.offline.queue.v1", """[{"changeId":"keep","path":"driver/v1/x","bodyJson":"{}","label":"x","attempts":0}]""")
        assertEquals("keep", OfflineQueue(settings, owner = { me }).peek()?.changeId)
    }
}
