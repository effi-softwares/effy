package com.effyshopping.driver.mobile.core.presentation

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
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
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
    /** A centred icon above a centred title (the confirm sheets: end shift, sign out). */
    icon: org.jetbrains.compose.resources.DrawableResource? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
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
            val centred = icon != null
            if (icon != null) {
                Box(
                    Modifier.fillMaxWidth().padding(bottom = 4.dp),
                    contentAlignment = androidx.compose.ui.Alignment.Center,
                ) {
                    Box(
                        Modifier.size(76.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant),
                        contentAlignment = androidx.compose.ui.Alignment.Center,
                    ) { DriverIcon(icon, size = 32.dp) }
                }
            }
            if (title != null) {
                Text(
                    title,
                    fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-0.4).sp, fontWeight = FontWeight.Bold,
                    textAlign = if (centred) androidx.compose.ui.text.style.TextAlign.Center else null,
                    modifier = Modifier.fillMaxWidth().semantics { heading() },
                )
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
