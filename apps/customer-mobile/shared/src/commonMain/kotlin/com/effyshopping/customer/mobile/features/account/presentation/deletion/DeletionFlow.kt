package com.effyshopping.customer.mobile.features.account.presentation.deletion

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.DisplaySize
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyCard
import com.effyshopping.customer.mobile.core.presentation.EffyDisplay
import com.effyshopping.customer.mobile.core.presentation.EffyGhostButton
import com.effyshopping.customer.mobile.core.presentation.EffyGroup
import com.effyshopping.customer.mobile.core.presentation.EffyIconChip
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyInlineLink
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.features.account.domain.ClosurePreview
import com.effyshopping.customer.mobile.features.account.domain.DeletionStage
import com.effyshopping.customer.mobile.features.account.domain.ErasedItem
import com.effyshopping.customer.mobile.features.account.domain.KeptItem
import com.effyshopping.customer.mobile.features.account.domain.deletionDate
import com.effyshopping.customer.mobile.features.account.domain.deletionTimeline
import com.effyshopping.customer.mobile.features.auth.domain.ResendVerdict
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_camera
import com.effyshopping.customer.mobile.resources.lucide_clock
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.resources.lucide_credit_card
import com.effyshopping.customer.mobile.resources.lucide_file_text
import com.effyshopping.customer.mobile.resources.lucide_heart
import com.effyshopping.customer.mobile.resources.lucide_map_pin
import com.effyshopping.customer.mobile.resources.lucide_message_square
import com.effyshopping.customer.mobile.resources.lucide_package
import com.effyshopping.customer.mobile.resources.lucide_shield
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.customer.mobile.resources.lucide_user_round
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.OTP_LENGTH
import com.effyshopping.mobile.kit.ui.OtpInput
import com.effyshopping.mobile.kit.ui.OtpVariant
import com.effyshopping.mobile.kit.ui.isCompleteOtp
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * Deleting an account in the app (boards 1, 2, 3, 7). The word is "DELETE", and there is no alternative on offer.
 *
 * [onExit] leaves the flow with nothing changed. [onViewOrder] is null for a barred customer, who can't open an order.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun DeletionFlow(
    container: AppContainer,
    onExit: () -> Unit,
    onViewOrder: ((String) -> Unit)?,
    /** Keeps one visit's state apart from the next where the host has no navigation entry of its own. */
    visit: String = "account",
) {
    val vm = viewModel(key = "deletion-$visit") {
        DeletionViewModel(
            readPreview = { container.previewAccountClosure() },
            requestCode = { container.requestClosureCode() },
            close = { code -> container.closeAccount(code) },
            onClosed = { account -> container.session.setClosed(account) },
            onAlreadyClosing = { container.session.rereadClosure() },
            analytics = container.analyticsDriver,
        )
    }
    val state by vm.state.collectAsState()
    LaunchedEffect(vm) { vm.start() }

    BackHandler(enabled = state.screen == DeletionScreen.CODE) { vm.backToReview() }

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(
            title = "Delete account",
            onBack = { if (state.screen == DeletionScreen.CODE) vm.backToReview() else onExit() },
        )
        val preview = state.preview
        when {
            preview == null && state.error != null -> LoadFailed(state.error.orEmpty(), onRetry = { vm.load() })
            preview == null -> ReviewSkeleton()
            preview.blockers.isNotEmpty() -> BlockedStep(preview, onViewOrder = onViewOrder, onExit = onExit)
            state.screen == DeletionScreen.CODE -> CodeStep(state, preview, vm, onExit)
            else -> ReviewStep(state, preview, onContinue = { vm.sendFirstCode() }, onExit = onExit)
        }
    }
}

@Composable
private fun Scrolling(modifier: Modifier, content: @Composable () -> Unit) {
    Column(
        modifier = modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(EffySpacing.lg),
        verticalArrangement = Arrangement.spacedBy(EffySpacing.lg),
    ) { content() }
}

@Composable
private fun StepTitle(text: String) =
    EffyDisplay(text, size = DisplaySize.Section, modifier = Modifier.semantics { heading() })

// ── Review (board 1) ─────────────────────────────────────────────────────────

@Composable
private fun androidx.compose.foundation.layout.ColumnScope.ReviewStep(
    state: DeletionUiState,
    preview: ClosurePreview,
    onContinue: () -> Unit,
    onExit: () -> Unit,
) {
    var showKept by remember { mutableStateOf(false) }

    Scrolling(Modifier.weight(1f)) {
        StepTitle("Here's what will happen")
        EffyCard { DeletionTimeline(deletionTimeline(DeletionStage.REVIEW, preview.closesOn, preview.eraseOn)) }
        preview.pointsHeld?.let { PointsNote(it, preview.pointsValueAmount) }
        Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            Text("What's erased", style = MaterialTheme.typography.titleSmall, modifier = Modifier.semantics { heading() })
            ErasedList(preview.erased)
            // The link carries its own padding for touch; its words line up with the list above.
            EffyTextLink("What we keep, and why", onClick = { showKept = true }, modifier = Modifier.offset(x = -EffySpacing.md))
        }
        state.error?.let { EffyInlineError(it) }
    }

    EffyPinnedBar {
        EffyPrimaryButton("Continue", onClick = onContinue, enabled = !state.busy, loading = state.sending, destructive = true)
        EffyGhostButton("Keep my account", onClick = onExit, enabled = !state.busy, modifier = Modifier.fillMaxWidth())
    }

    if (showKept) {
        // Board 2: a sheet, so the first screen stays short.
        EffySheet(title = "What we keep, and why", onDismiss = { showKept = false }, primaryLabel = null, cancelLabel = "Done") {
            KeptList(preview.kept)
        }
    }
}

@Composable
private fun PointsNote(points: Long, value: String?) {
    EffyCard {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md), verticalAlignment = Alignment.Top) {
            EffyIconChip(Res.drawable.lucide_coins, size = 40.dp)
            Column(Modifier.weight(1f)) {
                Text(
                    "You'll lose ${grouped(points)} points" + (value?.let { " (\$$it)" } ?: ""),
                    style = MaterialTheme.typography.titleSmall,
                )
                Text("They can't be moved or paid out.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

private fun grouped(n: Long): String = n.toString().reversed().chunked(3).joinToString(",").reversed()

private val ITEM_ICONS: Map<String, DrawableResource> = mapOf(
    "profile" to Res.drawable.lucide_user_round,
    "addresses" to Res.drawable.lucide_map_pin,
    "cards" to Res.drawable.lucide_credit_card,
    "saved" to Res.drawable.lucide_heart,
    "cart-points" to Res.drawable.lucide_shopping_cart,
    "messages" to Res.drawable.lucide_message_square,
    "orders" to Res.drawable.lucide_file_text,
    "photos" to Res.drawable.lucide_camera,
    "misuse" to Res.drawable.lucide_shield,
)

@Composable
private fun ItemIcon(key: String) {
    ITEM_ICONS[key]?.let {
        Icon(painterResource(it), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
    }
}

/** Two columns; one when the text is large enough that two would cut it off. */
@Composable
private fun ErasedList(items: List<ErasedItem>) {
    val columns = if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f) 1 else 2
    Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        items.chunked(columns).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                row.forEach { item ->
                    Row(
                        Modifier.weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ItemIcon(item.key)
                        Text(item.label, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun KeptList(items: List<KeptItem>) {
    Column {
        items.forEachIndexed { i, item ->
            if (i > 0) EffyHairline(inset = false)
            Row(Modifier.padding(vertical = EffySpacing.md), horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                ItemIcon(item.key)
                Column(Modifier.weight(1f)) {
                    Text(item.title, style = MaterialTheme.typography.titleSmall)
                    Text(item.reason, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

// ── Code (board 3) ───────────────────────────────────────────────────────────

@Composable
private fun androidx.compose.foundation.layout.ColumnScope.CodeStep(
    state: DeletionUiState,
    preview: ClosurePreview,
    vm: DeletionViewModel,
    onExit: () -> Unit,
) {
    Scrolling(Modifier.weight(1f)) {
        StepTitle("Enter the code to delete")
        Text(
            "We emailed a 6-digit code to ${state.maskedDestination.orEmpty()}.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        // The shared code field: digits only, autofill, six cells. No auto-submit: a mistyped last digit would spend one
        // of three attempts on deleting the account.
        OtpInput(
            value = state.code,
            onValueChange = { vm.setCode(it) },
            onSubmit = { if (isCompleteOtp(state.code)) vm.delete() },
            enabled = !state.busy,
            isError = state.error != null || state.code.length > OTP_LENGTH,
            variant = OtpVariant.Cells,
        )
        if (state.code.length > OTP_LENGTH) {
            EffyInlineError("That's ${state.code.length} digits. An Effy code is always $OTP_LENGTH.")
        }
        state.error?.let { EffyInlineError(it) }
        state.info?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        when (state.resend) {
            ResendVerdict.Ceiling -> Quiet("We can't send another code right now. Please try again later.")
            ResendVerdict.Cooldown -> Quiet("Didn't get it? Resend in ${state.resendRemaining}s")
            ResendVerdict.Allowed, ResendVerdict.Busy ->
                EffyInlineLink("Didn't get it?", "Resend code", onClick = { vm.resendCode() }, enabled = !state.busy)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            Icon(
                painterResource(Res.drawable.lucide_clock),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 2.dp).size(18.dp),
            )
            Text(
                "You can restore your account until ${deletionDate(preview.eraseOn, preview.closesOn)}.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }
    }
    EffyPinnedBar {
        EffyPrimaryButton(
            label = "Delete my account",
            onClick = { vm.delete() },
            enabled = !state.busy && isCompleteOtp(state.code),
            loading = state.deleting,
            destructive = true,
        )
        EffyGhostButton("Keep my account", onClick = onExit, enabled = !state.busy, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun Quiet(text: String) =
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

// ── Blocked (board 7) ────────────────────────────────────────────────────────

@Composable
private fun androidx.compose.foundation.layout.ColumnScope.BlockedStep(
    preview: ClosurePreview,
    onViewOrder: ((String) -> Unit)?,
    onExit: () -> Unit,
) {
    val many = preview.blockers.size > 1
    // One date for all of them: the latest any of them can still block.
    val latest = preview.blockers.maxOf { it.clearsOn }
    Scrolling(Modifier.weight(1f)) {
        EffyIconChip(Res.drawable.lucide_package, size = 64.dp)
        StepTitle(if (many) "You have orders on their way" else "You have an order on its way")
        Text(
            "You can delete your account once ${if (many) "they're" else "it's"} delivered, or from " +
                "${deletionDate(latest, preview.closesOn)} at the latest.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        EffyGroup {
            preview.blockers.forEachIndexed { i, blocker ->
                EffyNavRow(
                    "Order ${blocker.reference}",
                    leading = { EffyRowIcon(Res.drawable.lucide_package) },
                    onClick = { onViewOrder?.invoke(blocker.orderId) },
                    enabled = onViewOrder != null,
                    showChevron = onViewOrder != null,
                    divider = i < preview.blockers.lastIndex,
                )
            }
        }
    }
    EffyPinnedBar {
        if (onViewOrder != null && !many) {
            EffyPrimaryButton("View order", onClick = { onViewOrder(preview.blockers.first().orderId) })
            EffyGhostButton("Back", onClick = onExit, modifier = Modifier.fillMaxWidth())
        } else {
            EffySecondaryButton("Back", onClick = onExit)
        }
    }
}

// ── Loading and failure ──────────────────────────────────────────────────────

@Composable
private fun ReviewSkeleton() {
    EffyLoading(label = "Checking your account") {
        Column(Modifier.padding(EffySpacing.lg), verticalArrangement = Arrangement.spacedBy(EffySpacing.lg)) {
            StepTitle("Here's what will happen")
            EffyCard {
                repeat(3) {
                    EffySkeletonText(MaterialTheme.typography.labelMedium, Modifier.fillMaxWidth(), widthFraction = 0.3f)
                    EffySkeletonText(MaterialTheme.typography.titleSmall, Modifier.fillMaxWidth(), widthFraction = 0.55f)
                    EffySkeletonText(MaterialTheme.typography.bodySmall, Modifier.fillMaxWidth().padding(bottom = EffySpacing.md), widthFraction = 0.75f)
                }
            }
            Text("What's erased", style = MaterialTheme.typography.titleSmall)
            repeat(3) { EffySkeletonText(MaterialTheme.typography.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.8f) }
        }
    }
}

@Composable
private fun LoadFailed(message: String, onRetry: () -> Unit) {
    Column(Modifier.padding(EffySpacing.lg), verticalArrangement = Arrangement.spacedBy(EffySpacing.lg)) {
        EffyInlineError(message)
        EffySecondaryButton("Try again", onClick = onRetry)
    }
}
