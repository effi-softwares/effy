package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import com.effyshopping.mobile.kit.ui.EffySquircleShape

/**
 * The driver app's shapes (2026-12-04) - continuous (squircle) corners, the customer app's family (`EffyShape`). Every button,
 * field, chip, choice and panel takes one of these, never `EffyStorefrontShape.control` / `.card` / `.banner` and never a
 * `RoundedCornerShape(n.dp)` of a screen's own (`driver-guard.sh`). A small tag (a window, a status word) is not a control and
 * keeps the generated tag corner.
 *
 * The radius grows with the control, so a chip and a 56dp button read as one family.
 */
object DriverShape {
    /** Buttons and fields - [DriverSize.button] / [DriverSize.field] tall. */
    val control: Shape = EffySquircleShape(16.dp)
    /** A compact action inside content (a banner's action, a checklist answer) - [DriverSize.compact] tall. */
    val compact: Shape = EffySquircleShape(13.dp)
    /** A chip. */
    val chip: Shape = EffySquircleShape(12.dp)
    /** A choice, a notice, a panel, a photo, the snackbar - one step above a control. */
    val card: Shape = EffySquircleShape(18.dp)
    /** An icon tile or a small picture beside a row (up to 56dp). */
    val thumb: Shape = EffySquircleShape(12.dp)
}
