package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.runtime.Immutable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * A rounded rectangle with continuous corners - Apple's "squircle" (iOS `.continuous` corner curve).
 *
 * A plain rounded corner jumps from a straight edge straight onto a circle, and the eye sees the seam. A continuous
 * corner eases in: the curve starts earlier and bends gradually, then a shorter circular arc. [smoothing] is how much
 * of the corner is eased (Figma's "corner smoothing"; 0.6 is Figma's iOS preset). The maths is Figma's, published by
 * Figma and reimplemented by figma-squircle; the arc is drawn as one cubic (error far below a pixel).
 *
 * Use it through [EffyShape] - a screen never builds its own.
 */
@Immutable
class EffySquircleShape(private val radius: Dp, private val smoothing: Float = 0.6f) : Shape {

    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val w = size.width
        val h = size.height
        val budget = min(w, h) / 2f
        val r = min(with(density) { radius.toPx() }, budget)
        if (r <= 0f) return Outline.Rectangle(size.toRect())

        // Figma's corner: p is the length of edge the corner takes; a, b, c, d place the two easing curves.
        var s = smoothing
        s = min(s, budget / r - 1f).coerceAtLeast(0f)
        val p = min((1f + s) * r, budget)
        val arcDeg = 90f * (1f - s)
        val arcSection = sin(rad(arcDeg / 2f)) * r * sqrt(2f)
        val alpha = (90f - arcDeg) / 2f
        val p3p4 = r * tan(rad(alpha / 2f))
        val beta = 45f * s
        val c = p3p4 * cos(rad(beta))
        val d = c * tan(rad(beta))
        val b = (p - arcSection - c - d) / 3f
        val a = 2f * b

        // One corner, written for the top-right in a frame whose origin is the corner itself (x right, y down),
        // then turned onto each corner. Arc ends on the corner's circle, centre (-r, r).
        val arc = rad(arcDeg)
        val a0 = rad(-45f) - arc / 2f
        val a1 = rad(-45f) + arc / 2f
        val start = Offset(-r + r * cos(a0), r + r * sin(a0))
        val end = Offset(-r + r * cos(a1), r + r * sin(a1))
        val k = 4f / 3f * tan(arc / 4f) * r
        val startTangent = Offset(-sin(a0), cos(a0)) * k
        val endTangent = Offset(-sin(a1), cos(a1)) * k

        val path = Path()
        fun corner(kx: Float, ky: Float, turn: (Offset) -> Offset, first: Boolean) {
            fun at(o: Offset): Offset = turn(o).let { Offset(kx + it.x, ky + it.y) }
            val p0 = at(Offset(-p, 0f))
            if (first) path.moveTo(p0.x, p0.y) else path.lineTo(p0.x, p0.y)
            val c1 = at(Offset(-p + a, 0f)); val c2 = at(Offset(-p + a + b, 0f)); val e1 = at(start)
            path.cubicTo(c1.x, c1.y, c2.x, c2.y, e1.x, e1.y)
            if (arcDeg > 0f) {
                val c3 = at(start + startTangent); val c4 = at(end - endTangent); val e2 = at(end)
                path.cubicTo(c3.x, c3.y, c4.x, c4.y, e2.x, e2.y)
            }
            val c5 = at(Offset(0f, p - a - b)); val c6 = at(Offset(0f, p - a)); val e3 = at(Offset(0f, p))
            path.cubicTo(c5.x, c5.y, c6.x, c6.y, e3.x, e3.y)
        }
        corner(w, 0f, { it }, first = true)
        corner(w, h, { Offset(-it.y, it.x) }, first = false)
        corner(0f, h, { Offset(-it.x, -it.y) }, first = false)
        corner(0f, 0f, { Offset(it.y, -it.x) }, first = false)
        path.close()
        return Outline.Generic(path)
    }

    override fun equals(other: Any?): Boolean =
        other is EffySquircleShape && other.radius == radius && other.smoothing == smoothing

    override fun hashCode(): Int = radius.hashCode() * 31 + smoothing.hashCode()

    private fun rad(deg: Float): Float = (deg * PI / 180.0).toFloat()
}

/**
 * The customer app's control shapes - every button, field, chip and stepper takes one of these, never
 * `EffyStorefrontShape.control` and never its own `RoundedCornerShape` (`mobile-guard.sh`).
 *
 * The radius grows with the control so a short chip and a tall button read as one family.
 */
object EffyShape {
    /** Buttons and fields - [EffySize.button] / [EffySize.field] tall. */
    val control: Shape = EffySquircleShape(16.dp)
    /** A compact control inside content: a tile's add button, a stepper, "Choose", a small action. */
    val compact: Shape = EffySquircleShape(13.dp)
    /** A chip and a segmented control's thumb. */
    val chip: Shape = EffySquircleShape(12.dp)
    /** A product or category picture, a card, a notice, the snackbar - one step above a control. */
    val card: Shape = EffySquircleShape(18.dp)
    /** A small picture beside a row (a cart line, an order line, a notification): up to 72dp. */
    val thumb: Shape = EffySquircleShape(12.dp)
    /** A promotion or offer panel across the page. */
    val banner: Shape = EffySquircleShape(22.dp)
}
