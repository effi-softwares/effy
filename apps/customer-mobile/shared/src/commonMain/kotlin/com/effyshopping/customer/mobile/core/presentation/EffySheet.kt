package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.SheetSpace
import com.effyshopping.mobile.kit.ui.sheetBottomPadding

/**
 * The only overlay in the app: a bottom sheet. Every choice, confirmation, picker and short form is one, and every one is laid
 * out the same way (2026-12-02): a grab handle, a large title on the left, the content, then the buttons - the main one filled,
 * the second outlined under it, both full width. There is no close button: a sheet closes by dragging down, tapping outside, the
 * system back, or its second button.
 *
 * - The content scrolls; the buttons are pinned above the home indicator and the keyboard, with a hairline over them only while
 *   there is content under them to scroll to.
 * - A sheet never reaches under the status bar: the tallest stops [SheetTopRoom] below it, the page still showing above.
 * - It closes by dragging down, tapping outside or the second button, except while [busy].
 * - A [dirty] sheet never discards silently: each of those turns its own page into "Discard your changes?" with the same two
 *   buttons (the same sheet, not a dialog). Only for writing that would be a loss to type again - several sentences (the
 *   problem report); a code, a name or a single field closes without asking (operator, 2026-12-02).
 *
 * The drag is intercepted by `confirmValueChange`, a key of the sheet state's `rememberSaveable`: the lambda must be one stable
 * instance reading state at call time, or the sheet dips and springs back on the first keystroke. Keep it in `remember {}` with
 * no keys.
 *
 * @param primaryLabel the main button; with [onPrimary].
 * @param cancelLabel the second button, which closes the sheet (asking first when [dirty]); null for none.
 * @param fullHeight the sheet takes all the height it may (a long picker, a form) instead of its content's.
 * @param footer replaces the two buttons when a sheet needs its own.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EffySheet(
    title: String?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    dirty: Boolean = false,
    primaryLabel: String? = null,
    onPrimary: (() -> Unit)? = null,
    primaryEnabled: Boolean = true,
    primaryLoading: Boolean = false,
    cancelLabel: String? = "Cancel",
    discardTitle: String = "Discard your changes?",
    discardBody: String = "What you typed here will not be saved.",
    fullHeight: Boolean = false,
    busy: Boolean = false,
    footer: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val confirmingDiscardState = remember { mutableStateOf(false) }
    var confirmingDiscard by confirmingDiscardState
    val dirtyState = rememberUpdatedState(dirty)
    val busyState = rememberUpdatedState(busy)
    val confirmValueChange = remember {
        { target: SheetValue ->
            when {
                target != SheetValue.Hidden -> true
                busyState.value -> false
                dirtyState.value -> { confirmingDiscardState.value = true; false }
                else -> true
            }
        }
    }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = confirmValueChange)
    val requestClose = { if (busy) Unit else if (dirty) confirmingDiscard = true else onDismiss() }

    ModalBottomSheet(
        onDismissRequest = requestClose,
        sheetState = sheetState,
        sheetMaxWidth = 640.dp,
        shape = EffyStorefrontShape.sheetTop,
        containerColor = MaterialTheme.colorScheme.background,
        scrimColor = EffyRoles.scrim,
        dragHandle = { EffySheetHandle() },
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
        modifier = modifier,
    ) {
        val duration = effyDuration(EffyStorefrontMotion.StandardMillis)
        AnimatedContent(
            targetState = confirmingDiscard,
            transitionSpec = { fadeIn(tween(duration)) togetherWith fadeOut(tween(duration)) },
            label = "sheetDiscard",
        ) { discarding ->
            if (discarding) {
                EffySheetBody(
                    title = discardTitle,
                    fullHeight = false,
                    content = { EffySheetText(discardBody) },
                    footer = {
                        EffyPrimaryButton("Discard", onClick = { confirmingDiscard = false; onDismiss() })
                        EffySecondaryButton("Keep editing", onClick = { confirmingDiscard = false })
                    },
                )
            } else {
                val main = if (primaryLabel != null && onPrimary != null) primaryLabel to onPrimary else null
                EffySheetBody(
                    title = title,
                    fullHeight = fullHeight,
                    content = content,
                    footer = footer ?: if (main != null || cancelLabel != null) {
                        {
                            if (main != null) EffyPrimaryButton(main.first, onClick = main.second, enabled = primaryEnabled, loading = primaryLoading)
                            if (cancelLabel != null) EffySecondaryButton(cancelLabel, onClick = requestClose, enabled = !busy)
                        }
                    } else {
                        null
                    },
                )
            }
        }
    }
}

/** The sheet's grab handle: 36×5, zinc, centred. */
@Composable
fun EffySheetHandle() {
    Box(
        modifier = Modifier
            .padding(top = EffySpacing.s)
            .size(width = 36.dp, height = 5.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.outline),
    )
}

/** How far below the status bar the tallest sheet stops, so the page behind still shows and the sheet reads as a sheet. */
val SheetTopRoom = 12.dp

/** A sheet's sentence under its title: the body text every confirmation and note uses. */
@Composable
fun EffySheetText(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier)
}

/**
 * Title · scrolling content · pinned footer - the layout every sheet shares. The room above and below is `SheetSpace`'s: content
 * adds none of its own at either end. The hairline over the footer is there only while content runs on under it.
 */
@Composable
private fun EffySheetBody(
    title: String?,
    fullHeight: Boolean,
    content: @Composable ColumnScope.() -> Unit,
    footer: (@Composable ColumnScope.() -> Unit)?,
) {
    val scroll = rememberScrollState()
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .belowStatusBar()
            .then(if (fullHeight) Modifier.fillMaxHeight() else Modifier)
            .padding(top = SheetSpace.top),
    ) {
        if (title != null) {
            Text(
                title,
                style = MaterialTheme.typography.headlineMedium,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = EffySpacing.xl)
                    .padding(bottom = EffySpacing.lg)
                    .semantics { heading() },
            )
        }
        Column(
            modifier = Modifier
                .weight(1f, fill = fullHeight)
                .verticalScroll(scroll)
                .then(if (footer == null) Modifier.sheetBottomPadding() else Modifier.padding(bottom = EffySpacing.lg))
                .padding(horizontal = EffySpacing.xl),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.md),
            content = content,
        )
        if (footer != null) {
            EffyHairline(inset = false, modifier = Modifier.alpha(if (scroll.canScrollForward) 1f else 0f))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .sheetBottomPadding()
                    .padding(horizontal = EffySpacing.xl)
                    .padding(top = EffySpacing.md),
                verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
                content = footer,
            )
        }
    }
}

/**
 * Holds the sheet [SheetTopRoom] below the status bar. The sheet is offered the whole height above the keyboard (its handle
 * already taken off), and with no inset of its own it would rise under the status bar; this takes the bar and the room off that
 * height, so the tallest sheet - a long form with the keyboard up - stops short of it and scrolls instead.
 */
@Composable
private fun Modifier.belowStatusBar(): Modifier {
    val room = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + SheetTopRoom
    return layout { measurable, constraints ->
        val capped = if (constraints.hasBoundedHeight) {
            val max = (constraints.maxHeight - room.roundToPx()).coerceAtLeast(0)
            constraints.copy(maxHeight = max, minHeight = minOf(constraints.minHeight, max))
        } else {
            constraints
        }
        val placeable = measurable.measure(capped)
        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
}

/**
 * A confirmation - the sheet that replaces every "Are you sure?" dialog: the same title and buttons as every sheet, one
 * sentence, then the confirm and the way out, outlined. The confirm is the same blue main button as every sheet's, even when it
 * removes or cancels something (operator, 2026-12-02): the words say what it does.
 */
@Composable
fun EffyConfirmSheet(
    title: String,
    body: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    cancelLabel: String = "Cancel",
    busy: Boolean = false,
    error: String? = null,
) {
    EffySheet(
        title = title,
        onDismiss = onDismiss,
        modifier = modifier,
        busy = busy,
        footer = {
            EffyPrimaryButton(confirmLabel, onClick = onConfirm, loading = busy)
            EffySecondaryButton(cancelLabel, onClick = onDismiss, enabled = !busy)
        },
    ) {
        EffySheetText(body)
        if (error != null) EffyInlineError(error)
    }
}
