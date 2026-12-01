package com.effyshopping.driver.mobile.features.avatar

import com.effyshopping.driver.mobile.features.avatar.domain.DEFAULT_AVATAR
import com.effyshopping.driver.mobile.features.avatar.domain.shownAvatar
import com.effyshopping.driver.mobile.features.avatar.presentation.asksForAvatar
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import com.effyshopping.mobile.kit.avatar.AVATARS
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Who a driver is shown as, and when they are asked to choose (125). The crowd itself is mobile-kit's (CrowdTest). */
class DriverAvatarTest {
    private val ada = Driver("d1", "Ada", "ada@effyshopping.com", null, null, Vehicle(null, null), DutyStatus.OFF_DUTY)

    @Test
    fun onlyADriverWithNoAvatarIsAskedAndNeverWhileTheyWork() {
        assertTrue(asksForAvatar(ada, offline = false))
        assertFalse(asksForAvatar(ada, offline = true))
        assertFalse(asksForAvatar(ada.copy(dutyStatus = DutyStatus.ON_DUTY), offline = false))
        assertFalse(asksForAvatar(ada.copy(avatar = "m01"), offline = false))
        // One from a newer server, with no picture here: they have chosen.
        assertFalse(asksForAvatar(ada.copy(avatar = "z99"), offline = false))
        assertNotNull(AVATARS.firstOrNull { it.id == "m01" })
    }

    @Test
    fun aDriverWithNoneIsShownAsTheParcelBoxAndStillAsked() {
        for (none in listOf(null, "", "z99")) assertEquals(DEFAULT_AVATAR, shownAvatar(none).id)
        assertEquals("m05", shownAvatar("m05").id)
        assertTrue(asksForAvatar(ada, offline = false))
    }
}
