package com.effyshopping.driver.mobile.core.presentation

import kotlin.test.Test
import kotlin.test.assertTrue

class DriverGlyphTest {
    /** A glyph that stops anywhere else is a badly drawn icon for as long as the sheet is open. */
    @Test fun every_glyph_ends_exactly_where_it_is_drawn() {
        DriverGlyph.entries.forEach { g -> g.parts.forEach { assertTrue(it.pose(1f).atRest, "$g: ${it.pose(1f)}") } }
    }

    /** Played twice: one that does not begin where it ended would jump. Check is drawn once, from nothing. */
    @Test fun every_glyph_that_is_played_again_begins_where_it_ended() {
        (DriverGlyph.entries - DriverGlyph.Check).forEach { g -> g.parts.forEach { assertTrue(it.pose(0f).atRest, "$g: ${it.pose(0f)}") } }
    }

    @Test fun every_glyph_moves() {
        DriverGlyph.entries.forEach { g -> assertTrue(g.parts.any { p -> (1..9).any { !p.pose(it / 10f).atRest } }, "$g") }
    }

    /** Anything that moves by itself for more than five seconds needs a way to stop it (WCAG 2.2.2). */
    @Test fun both_playings_are_over_inside_five_seconds() {
        DriverGlyph.entries.forEach { g -> assertTrue(450 + 2 * g.millis + 1_800 < 5_000, "$g") }
    }
}
