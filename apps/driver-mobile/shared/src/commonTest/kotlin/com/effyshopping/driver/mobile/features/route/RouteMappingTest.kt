package com.effyshopping.driver.mobile.features.route

import com.effyshopping.driver.mobile.contract.DriverRouteTodayDTO
import com.effyshopping.driver.mobile.core.http.effyJson
import com.effyshopping.driver.mobile.features.route.data.toDomain
import com.effyshopping.driver.mobile.features.route.domain.BagState
import com.effyshopping.driver.mobile.features.route.domain.DropOutcome
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.Handover
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** `GET /driver/v1/route` (135), as the wire sends it, read into the route the screens draw. */
class RouteMappingTest {
    private val wire = """
    {
      "date": "2026-12-19", "onDuty": true, "next": { "runTime": "15:00" }, "locationWanted": true,
      "finished": [ { "routeId": "r0", "date": "2026-12-19", "runTime": "11:30", "status": "finished", "delivered": 8, "failed": 1, "removed": 0, "lengthKm": 31.2, "minutes": 140 } ],
      "current": {
        "routeId": "r1", "number": 2, "runTime": "13:00", "status": "started", "lengthKm": 18.4, "minutes": 95, "drops": 2,
        "van": { "registration": "ABC123", "chilled": true, "frozen": false },
        "stops": [
          { "stopId": "s1", "seq": 1, "kind": "pickup", "status": "done", "warehouse": { "name": "Effy Warehouse North", "address": "1 Depot Rd" },
            "pickupBags": [ { "parcelId": "p1", "code": "AAAAAA", "orderNumber": "EF-1", "storage": "chilled", "state": "with_driver" },
                            { "parcelId": "p2", "code": "BBBBBB", "orderNumber": "EF-2", "storage": "ambient", "state": "missing" } ],
            "dropBags": [], "bagsExpected": 0, "bagsIn": 0 },
          { "stopId": "s2", "seq": 2, "kind": "drop", "status": "failed", "orderNumber": "EF-1",
            "address": { "customerName": "Mia T", "full": "12 High St, Carlton VIC 3053", "suburb": "Carlton", "postcode": "3053" },
            "instructions": { "handover": "leave_at_door", "note": "Gate code 4321" }, "proofLead": "photo",
            "dropBags": [ { "parcelId": "p1", "code": "AAAAAA", "storage": "chilled" } ],
            "outcome": { "kind": "failed", "reason": "nobody_home", "at": "2026-12-19T03:10:00Z" },
            "pickupBags": [], "bagsExpected": 0, "bagsIn": 0 },
          { "stopId": "s3", "seq": 3, "kind": "drop", "status": "pending", "orderNumber": "EF-3",
            "address": { "customerName": "Ben", "full": "4 Low St, Fitzroy VIC 3065", "suburb": "Fitzroy", "postcode": "3065" },
            "dropBags": [ { "parcelId": "p3", "code": "CCCCCC", "storage": "ambient" } ], "pickupBags": [], "bagsExpected": 0, "bagsIn": 0 },
          { "stopId": "s4", "seq": 4, "kind": "return", "status": "pending", "warehouse": { "name": "Effy Warehouse North", "address": "1 Depot Rd" },
            "dropBags": [], "pickupBags": [], "bagsExpected": 1, "bagsIn": 0 },
          { "stopId": "s5", "seq": 5, "kind": "teleport", "status": "pending", "dropBags": [], "pickupBags": [], "bagsExpected": 0, "bagsIn": 0 }
        ]
      }
    }
    """.trimIndent()

    private val today = effyJson.decodeFromString(DriverRouteTodayDTO.serializer(), wire).toDomain()
    private val route = today.current!!

    @Test fun the_day_reads_its_next_run_and_what_was_finished() {
        assertEquals("15:00", today.nextRunTime)
        assertTrue(today.locationWanted)
        assertEquals(1, today.finished.size)
        assertEquals(8, today.finished.first().delivered)
    }

    @Test fun a_stop_of_a_kind_this_build_does_not_know_is_left_out() {
        assertEquals(listOf("s1", "s2", "s3", "s4"), route.stops.map { it.stopId })
        assertEquals(RouteStatus.STARTED, route.status)
    }

    @Test fun pickups_come_first_and_the_next_stop_is_the_first_not_done() {
        assertFalse(route.pickupsLeft)
        assertEquals("s3", route.next?.stopId)
        assertEquals(listOf("s3", "s4"), route.toDo.map { it.stopId })
        assertEquals(2 to 2, route.positionOf(route.stop("s3")!!))
    }

    @Test fun a_pickup_says_where_each_bag_is() {
        val pickup = route.stop("s1")!!
        assertEquals(listOf(BagState.WITH_DRIVER, BagState.MISSING), pickup.pickupBags.map { it.state })
        assertEquals(1, pickup.bagCount)
        assertEquals(1, pickup.coldBags)
    }

    @Test fun a_drop_carries_its_address_instructions_and_outcome() {
        val drop = route.stop("s2")!!
        assertEquals(StopKind.DROP, drop.kind)
        assertEquals(StopState.FAILED, drop.state)
        assertEquals("12 High St", drop.address?.street)
        assertEquals(Handover.LeaveAtDoor, drop.handover)
        assertEquals("Gate code 4321", drop.instructionNote)
        assertEquals(Storage.CHILLED, drop.dropBags.single().storage)
        val outcome = assertIs<DropOutcome.Failed>(drop.outcome)
        assertEquals(FailureReason.NOBODY_HOME, outcome.reason)
        assertNull(drop.address?.phone)
    }

    @Test fun a_return_counts_the_bags_to_hand_back() {
        val back = route.stop("s4")!!
        assertEquals(StopKind.RETURN, back.kind)
        assertEquals(1, back.bagCount)
        assertEquals("1 Depot Rd", back.destination)
    }
}
