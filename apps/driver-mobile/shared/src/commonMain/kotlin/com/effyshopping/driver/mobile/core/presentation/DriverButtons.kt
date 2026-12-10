package com.effyshopping.driver.mobile.core.presentation

import com.effyshopping.driver.mobile.core.theme.EffyRoles
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import org.jetbrains.compose.resources.DrawableResource

/** How a button looks (the canvas's component sheet). */
enum class DriverButtonStyle {
    /** Effy blue - the one next action on a screen. */
    Primary,
    /** Bordered - a second action beside the primary. */
    Outline,
    /** No border - a quiet action ("Back to the run"). */
    Ghost,
    /** Grey fill - a quiet action beside an outline one ("View stop" before a run opens). */
    Secondary,
    /** Rose - an action that records a problem or ends something. */
    Problem,
}

/**
 * The driver app's button. [style] picks the look. Every full-width or paired button is [DriverSize.button] tall with the
 * control's continuous corner ([DriverShape.control]), whatever its style, so stacked actions are one size; [compact] is the
 * 48 dp action inside content - a banner's, an empty state's, a checklist answer.
 */
@Composable
fun DriverButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    style: DriverButtonStyle = DriverButtonStyle.Primary,
    enabled: Boolean = true,
    loading: Boolean = false,
    icon: DrawableResource? = null,
    trailingIcon: DrawableResource? = null,
    compact: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val (fill, fg) = when {
        // Loading keeps the colour: grey means "can't", not "sending".
        !enabled && !loading -> scheme.surfaceVariant to scheme.onSurfaceVariant
        style == DriverButtonStyle.Primary -> scheme.primary to scheme.onPrimary
        style == DriverButtonStyle.Problem -> EffyRoles.problemFill to EffyRoles.onProblemFill
        style == DriverButtonStyle.Secondary -> scheme.surfaceVariant to scheme.onSurface
        else -> Color.Transparent to scheme.onSurface
    }
    val shape = if (compact) DriverShape.compact else DriverShape.control
    // The canvas's press: the button gives a little (97%) under the thumb.
    val press = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f, tween(90), label = "press")
    Row(
        modifier = modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            // A quiet button draws nothing around its words, so height past the touch target is only empty room.
            .heightIn(min = if (style == DriverButtonStyle.Ghost || compact) DriverSize.compact else DriverSize.button)
            .clip(shape)
            .background(fill)
            .then(if (style == DriverButtonStyle.Outline) Modifier.border(1.dp, scheme.outline, shape) else Modifier)
            .clickable(interactionSource = press, indication = androidx.compose.foundation.LocalIndication.current, enabled = enabled && !loading, role = Role.Button, onClick = onClick)
            .padding(horizontal = if (compact) 16.dp else 20.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (loading) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), color = fg, strokeWidth = 2.dp)
        } else if (icon != null) {
            DriverIcon(icon, tint = fg, size = 18.dp)
        }
        Text(label, style = (if (compact) MaterialTheme.typography.labelLarge else MaterialTheme.typography.titleMedium).copy(fontWeight = FontWeight.SemiBold), color = fg, textAlign = TextAlign.Center, modifier = Modifier.weight(1f, fill = false).padding(vertical = 8.dp))
        if (trailingIcon != null && !loading) DriverIcon(trailingIcon, tint = fg, size = 18.dp)
    }
}

/**
 * The bar the next action sits in, pinned to the bottom of a screen above the home indicator, with a
 * hairline above it (the canvas's `ef-actionbar`).
 */
@Composable
fun DriverActionBar(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)) {
        DriverDivider()
        Column(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = DriverSize.gutter, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content,
        )
    }
}
