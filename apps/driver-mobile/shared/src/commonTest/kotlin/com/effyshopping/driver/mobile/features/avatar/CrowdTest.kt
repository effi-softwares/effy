package com.effyshopping.driver.mobile.features.avatar

import com.effyshopping.driver.mobile.features.avatar.domain.Crowd
import com.effyshopping.driver.mobile.features.avatar.domain.DEFAULT_AVATAR
import com.effyshopping.driver.mobile.features.avatar.domain.DRIVER_AVATARS
import com.effyshopping.driver.mobile.features.avatar.domain.Spot
import com.effyshopping.driver.mobile.features.avatar.domain.shownAvatar
import com.effyshopping.driver.mobile.features.avatar.presentation.asksForAvatar
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CrowdTest {
    private val crowd = Crowd(DRIVER_AVATARS.size)

    @Test
    fun everyoneHasTheirOwnPlaceAndIsTheMiddleWhenTheCrowdIsOnIt() {
        assertEquals(DRIVER_AVATARS.size, crowd.cells)
        assertEquals(crowd.cells, (0 until crowd.cells).map(crowd::home).toSet().size)
        for (cell in 0 until crowd.cells) assertEquals(cell, crowd.nearest(crowd.home(cell)))
    }

    /** Wherever it settles: nobody is drawn over the one in the middle, or over each other. */
    @Test
    fun nothingOverlapsOnceSettled() {
        for (cell in 0 until crowd.cells) {
            val at = crowd.home(cell)
            val drawn = (0 until crowd.cells).map { crowd.from(at, it) }.filter { it.length < 3.2f }.map { Crowd.drawnAt(it) to Crowd.PICTURE * Crowd.size(it.length) }
            for (i in drawn.indices) for (j in i + 1 until drawn.size) {
                val (a, sa) = drawn[i]
                val (b, sb) = drawn[j]
                val apart = abs(a.x - b.x) >= (sa + sb) * Crowd.SEEN_WIDE / 2 || abs(a.y - b.y) >= (sa + sb) * Crowd.SEEN_TALL / 2
                // Only what can be on a phone: the stage is 346 by 452.
                if (abs(a.x) < 173 && abs(b.x) < 173 && abs(a.y) < 200 && abs(b.y) < 200) assertTrue(apart, "$i and $j overlap on $cell")
            }
        }
    }

    @Test
    fun itWrapsBothWays() {
        val rows = crowd.cells / Crowd.COLUMNS
        val far = Spot(Crowd.COLUMNS * 3f + 0.2f, rows * Crowd.ROW * -2f)
        assertEquals(0, crowd.nearest(far))
        assertTrue(crowd.from(far, 0).length < 0.3f)
    }

    @Test
    fun aTapFindsWhoeverIsDrawnThere() {
        val at = crowd.home(0)
        assertEquals(0, crowd.hit(at, Spot(0f, 0f)))
        for (cell in listOf(1, 9, crowd.cells - 1)) assertEquals(cell, crowd.hit(at, Crowd.drawnAt(crowd.from(at, cell))))
        assertNull(crowd.hit(at, Spot(90f, 0f)), "the room round the one in the middle is nobody's")
    }

    @Test
    fun anotherNumberOfPeopleStillMeetsWhereItWraps() {
        for (n in listOf(1, 5, 60, 71, 73, 80)) {
            val c = Crowd(n)
            assertEquals(0, (c.cells / Crowd.COLUMNS) % 2)
            assertEquals((0 until n).toSet(), (0 until c.cells).map(c::who).toSet())
        }
    }

    private val ada = Driver("d1", "Ada", "ada@effyshopping.com", null, null, Vehicle(null, null), DutyStatus.OFF_DUTY)

    @Test
    fun onlyADriverWithNoAvatarIsAskedAndNeverWhileTheyWork() {
        assertTrue(asksForAvatar(ada, offline = false))
        assertFalse(asksForAvatar(ada, offline = true))
        assertFalse(asksForAvatar(ada.copy(dutyStatus = DutyStatus.ON_DUTY), offline = false))
        assertFalse(asksForAvatar(ada.copy(avatar = "m01"), offline = false))
        // One from a newer server, with no picture here: they have chosen.
        assertFalse(asksForAvatar(ada.copy(avatar = "z99"), offline = false))
        assertNotNull(DRIVER_AVATARS.firstOrNull { it.id == "m01" })
    }

    @Test
    fun aDriverWithNoneIsShownAsTheParcelBoxAndStillAsked() {
        for (none in listOf(null, "", "z99")) assertEquals(DEFAULT_AVATAR, shownAvatar(none).id)
        assertEquals("m05", shownAvatar("m05").id)
        assertTrue(asksForAvatar(ada, offline = false))
    }
}
