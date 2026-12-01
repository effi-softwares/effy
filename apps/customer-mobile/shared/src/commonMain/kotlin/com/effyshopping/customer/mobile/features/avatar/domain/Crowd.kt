package com.effyshopping.customer.mobile.features.avatar.domain

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** A place or a distance: in grid steps inside the crowd, in design units where it is drawn. */
data class Spot(val x: Float, val y: Float) {
    operator fun plus(o: Spot) = Spot(x + o.x, y + o.y)
    operator fun minus(o: Spot) = Spot(x - o.x, y - o.y)
    val length: Float get() = hypot(x, y)
}

/**
 * Where everyone stands when the whole crowd is dragged about under one thumb (125; the customer app since 2026-12-01). A hexagonal grid that wraps both ways,
 * so it has no edge. How far from the middle someone is drawn, and how big, follows only from their distance to it: the one
 * in the middle clears a space around itself, and nobody is ever drawn over it.
 */
class Crowd(val count: Int) {
    // Even, or the half step of every other row would not meet where it wraps. Anyone short of a full grid comes round again.
    private val rows: Int = ((count + COLUMNS - 1) / COLUMNS).coerceAtLeast(1).let { if (it % 2 == 0) it else it + 1 }
    val cells: Int = COLUMNS * rows
    private val width = COLUMNS.toFloat()
    private val height = rows * ROW

    /** Who stands at [cell]. */
    fun who(cell: Int): Int = cell % count

    fun home(cell: Int): Spot {
        val row = cell / COLUMNS
        return Spot(cell % COLUMNS + (if (row % 2 == 1) 0.5f else 0f), row * ROW)
    }

    /** From the middle, when [at] is in it, to [cell], the short way round. */
    fun from(at: Spot, cell: Int): Spot {
        val h = home(cell)
        return Spot(wrap(h.x - at.x, width), wrap(h.y - at.y, height))
    }

    fun nearest(at: Spot): Int = (0 until cells).minBy { from(at, it).length }

    /** Whoever is drawn at [point] (design units from the middle), or null. */
    fun hit(at: Spot, point: Spot): Int? = (0 until cells)
        .map { it to from(at, it) }
        .sortedBy { it.second.length }
        .firstOrNull { (_, d) ->
            val c = drawnAt(d)
            val s = size(d.length)
            abs(point.x - c.x) <= PICTURE * s * SEEN_WIDE / 2 && abs(point.y - c.y) <= PICTURE * s * SEEN_TALL / 2
        }?.first

    companion object {
        const val COLUMNS = 9
        const val ROW = 0.8660254f
        /** One grid step, and the picture in the middle, in design units (a 346-wide stage). */
        const val STEP = 86f
        const val PICTURE = 200f
        const val MIDDLE = 0.9f
        /** The circle behind the one in the middle, its centre this much lower. */
        const val CIRCLE = 106f
        const val CIRCLE_DROP = 8f
        /** A thumb's travel is eased: the crowd moves a little less than the thumb. */
        const val TRAVEL = 0.62f
        /** The part of a picture that is not empty edge. */
        const val SEEN_WIDE = 0.62f
        const val SEEN_TALL = 0.86f

        fun wrap(a: Float, m: Float): Float = (a + m / 2).mod(m) - m / 2

        /** How far from the middle, in design units, for someone [n] steps from it. */
        fun reach(n: Float): Float = 72f * n + 94f * (1f - exp(-(n / 0.58f) * (n / 0.58f)))

        /** How much of [PICTURE] is drawn: in the middle, small enough that nobody touches the circle they stand on. */
        fun size(n: Float): Float {
            val q = min(1f, n / 0.86f)
            return MIDDLE - (MIDDLE - 0.39f) * (q * q * (3f - 2f * q)) - 0.035f * (n - 1f).coerceIn(0f, 3f)
        }

        fun strength(n: Float): Float = if (n < 0.5f) 1f else max(0.5f, 1.12f - 0.55f * min(n, 1.1f))

        fun drawnAt(d: Spot): Spot {
            val n = d.length
            if (n < 0.0001f) return Spot(0f, 0f)
            val f = reach(n) / n
            return Spot(d.x * f, d.y * f)
        }
    }
}
