package com.effyshopping.customer.mobile.features.paymentmethods.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyNote
import org.jetbrains.compose.resources.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.PaddingValues
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.lucide_credit_card
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.core.presentation.EffyConfirmSheet
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.features.paymentmethods.domain.KeptCard
import com.effyshopping.mobile.design.EffySpacing
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyIconButton
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.features.points.domain.PointsBalance
import com.effyshopping.customer.mobile.features.points.presentation.formatPoints
import com.effyshopping.customer.mobile.resources.card_brand_amex
import com.effyshopping.customer.mobile.resources.card_brand_diners
import com.effyshopping.customer.mobile.resources.card_brand_discover
import com.effyshopping.customer.mobile.resources.card_brand_jcb
import com.effyshopping.customer.mobile.resources.card_brand_mastercard
import com.effyshopping.customer.mobile.resources.card_brand_unionpay
import com.effyshopping.customer.mobile.resources.card_brand_unknown
import com.effyshopping.customer.mobile.resources.card_brand_visa
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.resources.lucide_trash_2
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import org.jetbrains.compose.resources.DrawableResource

/**
 * Payment methods: the cards a shopper kept, so a card can be removed without starting a checkout, and Effy points - the other way
 * to pay. A card is only ever saved while paying; a pull re-reads.
 */
@Composable
fun PaymentMethodsScreen(container: AppContainer, onBack: () -> Unit, onPoints: () -> Unit) {
    val vm = viewModel {
        PaymentMethodsViewModel(container.listPaymentMethods, container.removePaymentMethod)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    // Like Account's: a failed read shows the row without numbers - the Points page owns the failure.
    var reads by remember { mutableIntStateOf(0) }
    val points by produceState<PointsBalance?>(null, reads) { value = runCatching { container.getPoints().first }.getOrNull() }

    // Removing a card asks first, in a sheet.
    var confirming by remember { mutableStateOf<KeptCard?>(null) }
    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Payment methods")
        EffyPullToRefresh(onRefresh = { reads++; vm.refresh() }, modifier = Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.loading -> CardsSkeleton()

                // A failed read is not an empty list.
                state.loadFailed -> WholePage {
                    EffyErrorState(
                        title = "We couldn't load your saved cards",
                        body = "This doesn't affect them. Check your connection and try again.",
                        onRetry = vm::load,
                    )
                }

                // An honest empty state that explains, with no dead controls (US6 scenario 4).
                state.cards.isEmpty() -> WholePage {
                    EffyEmptyState(
                        title = "No saved cards",
                        body = "When you pay, you can choose to save your card for next time - it will appear here.",
                        icon = Res.drawable.lucide_credit_card,
                    )
                }

                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = EffySpacing.s, bottom = EffySpacing.xl)) {
                    state.error?.let { message ->
                        item(key = "error") { EffyInlineError(message, modifier = Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s)) }
                    }
                    item(key = "cards") { Caption("Cards") }
                    itemsIndexed(state.cards, key = { _, it -> it.id }) { i, card ->
                        if (i > 0) EffyHairline()
                        CardRow(card = card, removing = state.removing == card.id, onRemove = { confirming = card })
                    }
                    item(key = "points") {
                        Caption("Also pays", Modifier.padding(top = EffySpacing.lg))
                        PointsRow(points, onPoints)
                    }
                }
            }
        }
        if (state.cards.isNotEmpty()) {
            EffyPinnedBar {
                EffyNote(
                    "Effy never sees or stores your card number - only the last four digits. To save a card, choose to save it when you pay.",
                    icon = Res.drawable.lucide_lock,
                )
            }
        }
    }

    confirming?.let { card ->
        EffyConfirmSheet(
            title = "Remove this card?",
            body = "${brandName(card.brand)} ending ${card.last4} won't be offered at checkout any more. You can save it again next time you pay.",
            confirmLabel = "Remove card",
            onConfirm = {
                confirming = null
                vm.remove(card.id)
            },
            onDismiss = { confirming = null },
        )
    }
}

/** A one-screen state (empty, failed) in a list, so a pull reaches the refresh. */
@Composable
private fun WholePage(content: @Composable () -> Unit) {
    LazyColumn(Modifier.fillMaxSize()) { item { Box(Modifier.fillParentMaxSize()) { content() } } }
}

/** The kept cards before they read: the caption, rows laid out as [CardRow] lays them out. */
@Composable
private fun CardsSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading your cards") {
        Column(Modifier.fillMaxSize().padding(top = EffySpacing.s)) {
            Caption("Cards")
            repeat(2) { i ->
                if (i > 0) EffyHairline()
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EffySkeletonBlock(Modifier.size(BrandWidth, BrandHeight), radius = 6.dp)
                    Column(Modifier.weight(1f)) {
                        EffySkeletonText(type.titleSmall, Modifier.fillMaxWidth(), widthFraction = 0.55f)
                        EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.35f)
                    }
                }
            }
        }
    }
}

private val BrandWidth = 45.dp
private val BrandHeight = 30.dp

@Composable
private fun CardRow(card: KeptCard, removing: Boolean, onRemove: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).padding(start = EffySpacing.lg, end = EffySpacing.s, top = EffySpacing.md, bottom = EffySpacing.md),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Image(painterResource(brandMark(card.brand)), contentDescription = null, modifier = Modifier.size(BrandWidth, BrandHeight))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                Text("${brandName(card.brand)} •••• ${card.last4}", style = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum"))
                if (card.isDefault) {
                    Text("Default", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = MaterialTheme.colorScheme.primary)
                }
            }
            if (card.unusableReason != null) {
                // An unusable card states its reason - with an icon, never red.
                EffyInlineError(card.unusableReason)
            } else {
                Text(
                    "Expires ${card.expMonth.toString().padStart(2, '0')}/${card.expYear.toString().takeLast(2)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        // Disabled while a removal is in flight, so a second tap cannot start another.
        EffyIconButton(
            Res.drawable.lucide_trash_2, contentDescription = "Remove ${brandName(card.brand)} ending ${card.last4}", onClick = onRemove,
            tint = MaterialTheme.colorScheme.onSurfaceVariant, enabled = !removing,
        )
    }
}

/** Effy points, the other way to pay: the balance when it has read, and the way to the Points page. */
@Composable
private fun PointsRow(points: PointsBalance?, onOpen: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).clickable(role = Role.Button, onClickLabel = "Open Effy points", onClick = onOpen)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(EffySurface.tint), contentAlignment = Alignment.Center) {
            Icon(painterResource(Res.drawable.lucide_coins), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("Effy points", style = MaterialTheme.typography.titleSmall)
            Text(
                points?.let { "${formatPoints(it.points)} points · ${money(it.valueAmount, "AUD")} to spend" } ?: "Pay with points at checkout",
                style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum"),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        EffyChevron()
    }
}

@Composable
private fun Caption(text: String, modifier: Modifier = Modifier) {
    Text(
        text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = EffySpacing.lg).padding(bottom = EffySpacing.xs),
    )
}

/** The brand's own mark (the payment provider's artwork); an unknown brand gets a plain card. */
private fun brandMark(brand: String?): DrawableResource = when (brand?.lowercase()) {
    "visa" -> Res.drawable.card_brand_visa
    "mastercard" -> Res.drawable.card_brand_mastercard
    "amex" -> Res.drawable.card_brand_amex
    "discover" -> Res.drawable.card_brand_discover
    "jcb" -> Res.drawable.card_brand_jcb
    "unionpay" -> Res.drawable.card_brand_unionpay
    "diners" -> Res.drawable.card_brand_diners
    else -> Res.drawable.card_brand_unknown
}

/** "visa" → "Visa". The provider's brand words, title-cased; unknown brands read as "Card". */
private fun brandName(brand: String?): String = when (brand?.lowercase()) {
    null, "", "unknown" -> "Card"
    "amex" -> "American Express"
    "mastercard" -> "Mastercard"
    else -> brand.replaceFirstChar { it.uppercase() }
}
