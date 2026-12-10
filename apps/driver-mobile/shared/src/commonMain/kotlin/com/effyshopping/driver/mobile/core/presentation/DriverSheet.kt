package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.mobile.kit.ui.SheetSpace
import com.effyshopping.mobile.kit.ui.sheetBottomPadding

/**
 * A bottom sheet (the canvas's sheets: report a problem, how was it handed over, end shift, sign out).
 * Every overlay in the driver app is a sheet, never a centred dialog. The room above and below the content is the sheet's alone
 * (`SheetSpace`): content adds none of its own at either end.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DriverSheet(
    title: String?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    description: String? = null,
    /** What the sheet is about, moving: over a centred title (the sheets that ask one thing), or [beside] it (the ones filled in). */
    glyph: DriverGlyph? = null,
    beside: Boolean = false,
    /** It can't be closed: what it asked is being sent. */
    locked: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val held by rememberUpdatedState(locked)
    ModalBottomSheet(
        onDismissRequest = { if (!held) onDismiss() },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden || !held }),
        sheetMaxWidth = 640.dp,
        shape = EffyStorefrontShape.sheetTop,
        containerColor = MaterialTheme.colorScheme.surface,
        scrimColor = EffyRoles.scrim,
        dragHandle = {
            Box(
                Modifier.padding(top = 8.dp, bottom = 4.dp).size(width = 48.dp, height = 5.dp).clip(CircleShape)
                    .background(MaterialTheme.colorScheme.outline),
            )
        },
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
        modifier = modifier,
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).sheetBottomPadding()
                .padding(horizontal = 20.dp).padding(top = SheetSpace.top),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val centred = glyph != null && !beside
            if (glyph != null && centred) {
                Box(
                    Modifier.fillMaxWidth().padding(bottom = 4.dp),
                    contentAlignment = androidx.compose.ui.Alignment.Center,
                ) {
                    GlyphCircle(glyph, 76.dp, 32.dp)
                }
            }
            if (title != null) {
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    if (glyph != null && beside) GlyphCircle(glyph, 48.dp, 22.dp)
                    Text(
                        title,
                        style = MaterialTheme.typography.displaySmall,
                        textAlign = if (centred) androidx.compose.ui.text.style.TextAlign.Center else null,
                        modifier = Modifier.weight(1f).semantics { heading() },
                    )
                }
            }
            if (description != null) {
                Text(
                    description, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = if (centred) androidx.compose.ui.text.style.TextAlign.Center else null,
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                )
            }
            content()
        }
    }
}

/** The glyph in its soft circle, which springs in with the sheet. What leaves the circle is gone: the truck drives out of it. */
@Composable
private fun GlyphCircle(glyph: DriverGlyph, circle: Dp, size: Dp) {
    val still = LocalReducedMotion.current
    val pop = remember { Animatable(if (still) 1f else 0.8f) }
    LaunchedEffect(Unit) { if (!still) pop.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessMediumLow)) }
    Box(
        Modifier.size(circle).graphicsLayer { scaleX = pop.value; scaleY = pop.value }.clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant),
        contentAlignment = androidx.compose.ui.Alignment.Center,
    ) { DriverMovingIcon(glyph, size = size) }
}
