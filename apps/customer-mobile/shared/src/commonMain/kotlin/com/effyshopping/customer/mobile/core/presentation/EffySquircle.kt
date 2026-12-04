package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import com.effyshopping.mobile.kit.ui.EffySquircleShape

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
