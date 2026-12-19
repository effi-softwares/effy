package com.effyshopping.driver.mobile.core.http

import com.effyshopping.driver.mobile.contract.ProblemJSON
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.presentation.userMessage
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

/** Backlog B2 - the proof, presign and fail routes answer 422 with a sentence for the driver. */
class HttpErrorsTest {
    private val note = "Tell us what happened, so someone can follow it up."

    @Test fun a_422_shows_the_servers_sentence() {
        val error = appErrorFor(422, ProblemJSON(status = 422.0, title = "Cannot record that", type = "validation_failed", detail = note))
        assertIs<AppError.Validation>(error)
        assertEquals(note, error.userMessage())
    }

    @Test fun a_422_with_no_body_still_reads_as_validation() {
        assertIs<AppError.Validation>(appErrorFor(422, null))
    }

    /** Out of turn (135): the server's words for what to do first, never "pull to refresh". */
    @Test fun a_drop_before_the_pickups_says_to_finish_them() {
        val error = appErrorFor(409, ProblemJSON(status = 409.0, title = "Finish your pickups first", type = "pickups_first", detail = "Finish your pickups first"))
        assertIs<AppError.OutOfTurn>(error)
        assertEquals("Finish your pickups first", error.userMessage())
    }

    @Test fun a_pickup_with_a_bag_unaccounted_is_out_of_turn() {
        assertIs<AppError.OutOfTurn>(appErrorFor(409, ProblemJSON(status = 409.0, title = "Bags not accounted for", type = "parcels_unaccounted", detail = "EFY-1")))
    }

    /** Ending a shift with bags on board (135): the server's sentence, and no "end it anyway". */
    @Test fun route_unfinished_says_finish_your_route() {
        val problem = ProblemJSON(status = 409.0, title = "Finish your route first", type = "route_unfinished", detail = "Finish your route first - you still have bags")
        assertEquals(AppError.RouteUnfinished("Finish your route first - you still have bags"), appErrorFor(409, problem))
    }

    @Test fun any_other_409_is_still_a_conflict() {
        assertEquals(AppError.Conflict, appErrorFor(409, ProblemJSON(status = 409.0, title = "Changed", type = "stale")))
    }
}
