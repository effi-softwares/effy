package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import org.jetbrains.compose.resources.DrawableResource

/** The gutter of a screen made of full-width rows. */
val DriverEdge = 24.dp

/** A quiet heading over full-width rows ("Your work"). */
@Composable
fun DriverListLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = DriverEdge).padding(bottom = 2.dp).semantics { heading() },
    )
}

/** A row the width of the screen: a glyph, what it is, and what it is now. No box and no hairline; the room around it separates it. */
@Composable
fun DriverListRow(
    title: String,
    icon: DrawableResource?,
    modifier: Modifier = Modifier,
    meta: String? = null,
    value: String? = null,
    tint: Color? = null,
    chevron: Boolean = true,
    onClick: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .heightIn(min = if (meta != null) 68.dp else 58.dp).padding(horizontal = DriverEdge, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        icon?.let { DriverIcon(it, size = 22.dp, tint = tint ?: scheme.onSurfaceVariant) }
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium, color = tint ?: scheme.onBackground)
            meta?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant) }
        }
        value?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        if (onClick != null && chevron) DriverIcon(Res.drawable.lucide_chevron_right, size = 18.dp, tint = scheme.onSurfaceVariant)
    }
}

/** One stop on the way: its number (or a tick), joined by a line to the one after it. */
@Composable
fun DriverStopRow(
    number: Int?,
    title: String,
    meta: String?,
    last: Boolean,
    modifier: Modifier = Modifier,
    done: Boolean = false,
    icon: DrawableResource? = null,
    onClick: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val line = scheme.outlineVariant
    Row(
        modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .heightIn(min = 72.dp)
            .drawBehind {
                if (!last) {
                    val x = (DriverEdge + 18.dp).toPx()
                    drawLine(line, Offset(x, size.height / 2), Offset(x, size.height), 2.dp.toPx())
                }
            }
            .padding(horizontal = DriverEdge, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        val (ground, ink) = when {
            done -> EffyRoles.brandMuted to EffyRoles.brand
            icon != null -> EffyRoles.primaryMuted to EffyRoles.link
            else -> scheme.surfaceVariant to scheme.onBackground
        }
        Box(Modifier.size(36.dp).clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
            when {
                done -> DriverIcon(Res.drawable.lucide_check, size = 18.dp, tint = ink)
                icon != null -> DriverIcon(icon, size = 17.dp, tint = ink)
                else -> Text("$number", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = ink)
            }
        }
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            meta?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
    }
}

/**
 * How far through a run: a piece per stop, filling as each is finished - rose where one was not delivered, blue for the
 * one now. A long run is one bar, where pieces would be slivers.
 */
@Composable
fun DriverSegments(total: Int, done: Int, problems: Int, words: String, modifier: Modifier = Modifier, height: Dp = 8.dp) {
    if (total <= 0) return
    val track = MaterialTheme.colorScheme.surfaceVariant
    val still = LocalReducedMotion.current
    Row(modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = words }, horizontalArrangement = Arrangement.spacedBy(if (total > 20) 0.dp else 4.dp)) {
        if (total > 20) {
            Box(Modifier.fillMaxWidth().height(height).clip(CircleShape).background(track)) {
                Box(Modifier.fillMaxWidth((done.toFloat() / total).coerceIn(0f, 1f)).height(height).clip(CircleShape).background(EffyRoles.brandFill))
            }
        } else {
            repeat(total) { i ->
                val ink by animateColorAsState(
                    when {
                        i < done - problems -> EffyRoles.brandFill
                        i < done -> EffyRoles.problemFill
                        i == done -> EffyRoles.link
                        else -> track
                    },
                    if (still) snap() else tween(420, easing = DriverArrive), label = "piece",
                )
                Box(Modifier.weight(1f).height(height).clip(CircleShape).background(ink))
            }
        }
    }
}
