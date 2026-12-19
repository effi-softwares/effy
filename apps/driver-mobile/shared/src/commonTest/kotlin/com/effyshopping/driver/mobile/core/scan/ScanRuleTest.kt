package com.effyshopping.driver.mobile.core.scan

import com.effyshopping.driver.mobile.features.route.domain.BagState
import com.effyshopping.driver.mobile.features.route.domain.DropAddress
import com.effyshopping.driver.mobile.features.route.domain.DropBag
import com.effyshopping.driver.mobile.features.route.domain.PickupBag
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import com.effyshopping.driver.mobile.features.route.presentation.dropContext
import com.effyshopping.driver.mobile.features.route.presentation.pickupContext
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** One rule, every step of the route (135): pickups at the warehouses, drops at the door. */
class ScanRuleTest {
    private fun label(code: String) = "EFY1:$code"
    private fun pickupBag(code: String, state: BagState = BagState.TO_PICK_UP) = PickupBag("p-$code", code, "EF-1", Storage.AMBIENT, state)
    private fun dropBag(code: String) = DropBag("p-$code", code, Storage.AMBIENT)
    private fun address(suburb: String) = DropAddress("A", "1 St, $suburb", suburb, "3000", null)

    private val north = Stop("s1", 1, StopKind.PICKUP, StopState.PENDING, warehouseName = "Effy Warehouse North", pickupBags = listOf(pickupBag("AAAAAA"), pickupBag("BBBBBB")))
    private val south = Stop("s2", 2, StopKind.PICKUP, StopState.PENDING, warehouseName = "Effy Warehouse South", pickupBags = listOf(pickupBag("CCCCCC")))
    private val carlton = Stop("s3", 3, StopKind.DROP, StopState.PENDING, address = address("Carlton"), dropBags = listOf(dropBag("DDDDDD"), dropBag("EEEEEE")))
    private val fitzroy = Stop("s4", 4, StopKind.DROP, StopState.PENDING, address = address("Fitzroy"), dropBags = listOf(dropBag("FFFFFF")))
    private val route = Route("r1", 1, "13:00", RouteStatus.STARTED, "ABC123", false, false, 12.0, 60, 2, listOf(north, south, carlton, fitzroy))

    @Test fun at_a_pickup_each_bag_counts_once_and_the_stop_completes() {
        val s = ScanSession(pickupContext(route, north))
        assertEquals(ScanOutcome.Accepted("AAAAAA"), s.judge(label("AAAAAA")))
        assertEquals(ScanOutcome.AlreadyScanned("AAAAAA"), s.judge(label("AAAAAA")))
        assertEquals(1, s.scannedCount)
        assertFalse(s.isComplete)
        s.judge(label("BBBBBB"))
        assertTrue(s.isComplete)
    }

    @Test fun at_a_pickup_another_warehouses_bag_is_a_hard_stop_naming_it() {
        val s = ScanSession(pickupContext(route, north))
        assertEquals(ScanOutcome.BelongsElsewhere("CCCCCC", "Effy Warehouse South"), s.judge(label("CCCCCC")))
        assertEquals(0, s.scannedCount)
    }

    @Test fun a_bag_already_in_the_van_is_not_expected_again() {
        val again = north.copy(pickupBags = listOf(pickupBag("AAAAAA", BagState.WITH_DRIVER), pickupBag("BBBBBB")))
        assertEquals(setOf("BBBBBB"), pickupContext(route, again).expected)
    }

    @Test fun a_label_for_nothing_on_the_route_and_a_product_barcode() {
        val s = ScanSession(pickupContext(route, north))
        assertEquals(ScanOutcome.NotOnYourWork("ZZZZZZ"), s.judge(label("ZZZZZZ")))
        assertEquals(ScanOutcome.NotALabel, s.judge("9300633603345"))
        assertEquals(ScanOutcome.NotALabel, s.judge("EFY1:0000OO"))
    }

    /** A torn label: the code typed by hand goes through the same rule. */
    @Test fun a_typed_code_is_judged_the_same_way() {
        val s = ScanSession(pickupContext(route, north))
        assertEquals(ScanOutcome.Accepted("BBBBBB"), s.judge(" BBBBBB "))
    }

    @Test fun at_the_door_the_wrong_customers_bag_is_a_hard_stop() {
        val s = ScanSession(dropContext(route, carlton))
        assertEquals(ScanOutcome.BelongsElsewhere("FFFFFF", "Drop 2 · Fitzroy"), s.judge(label("FFFFFF")))
        assertEquals(ScanOutcome.Accepted("DDDDDD"), s.judge(label("DDDDDD")))
        assertFalse(s.isComplete)
        s.judge(label("EEEEEE"))
        assertTrue(s.isComplete)
    }

    @Test fun undo_forgets_a_scan() {
        val s = ScanSession(dropContext(route, fitzroy))
        s.judge(label("FFFFFF"))
        s.forget("FFFFFF")
        assertFalse(s.isComplete)
    }

    /** Nothing expected is never "complete" - nothing auto-sends. */
    @Test fun a_step_with_no_codes_never_completes_by_itself() {
        assertFalse(ScanSession(ScanContext(emptySet())).isComplete)
    }
}
