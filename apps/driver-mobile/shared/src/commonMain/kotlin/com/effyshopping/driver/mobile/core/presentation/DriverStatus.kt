package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_arrow_right
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_circle_check
import com.effyshopping.driver.mobile.resources.lucide_circle_x

/**
 * Every status a route's stop says (135) - "one word, one look" (the canvas's Foundations). Green only means done; blue
 * is the next thing to do; a problem is rose, with its word and glyph.
 */
enum class DriverStatus(val word: String) {
    Next("Next"),
    ToDo("To do"),
    PickedUp("Picked up"),
    Delivered("Delivered"),
    NotDelivered("Not delivered"),
    TakenOff("Taken off"),
}

/** The icon each word carries (redesign Foundations: "one word, one look"). */
private fun DriverStatus.icon(): org.jetbrains.compose.resources.DrawableResource? = when (this) {
    DriverStatus.Next -> Res.drawable.lucide_arrow_right
    DriverStatus.ToDo -> null
    DriverStatus.PickedUp -> Res.drawable.lucide_check
    DriverStatus.Delivered -> Res.drawable.lucide_circle_check
    DriverStatus.NotDelivered -> Res.drawable.lucide_circle_x
    DriverStatus.TakenOff -> Res.drawable.lucide_circle_alert
}

private enum class Look { Blue, Green, Grey, Rose }

private fun DriverStatus.look(): Look = when (this) {
    DriverStatus.Next -> Look.Blue
    DriverStatus.PickedUp, DriverStatus.Delivered -> Look.Green
    DriverStatus.ToDo, DriverStatus.TakenOff -> Look.Grey
    DriverStatus.NotDelivered -> Look.Rose
}

/** A status pill (always fully rounded). */
@Composable
fun DriverStatusPill(status: DriverStatus, modifier: Modifier = Modifier, label: String = status.word, showIcon: Boolean = true) {
    val scheme = MaterialTheme.colorScheme
    val (bg, fg) = when (status.look()) {
        Look.Blue -> EffyRoles.primaryMuted to EffyRoles.link
        Look.Green -> EffyRoles.brandMuted to EffyRoles.brand
        Look.Grey -> scheme.surfaceVariant to scheme.onSurface
        Look.Rose -> EffyRoles.problemMuted to EffyRoles.problem
    }
    Row(
        modifier = modifier
            // The redesign's badges are small rounded rectangles (6 dp), not capsules.
            .clip(com.effyshopping.driver.mobile.design.EffyStorefrontShape.control)
            .background(bg)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (showIcon) status.icon()?.let { DriverIcon(it, size = 13.dp, tint = fg) }
        Text(label, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = fg, maxLines = 1)
    }
}
