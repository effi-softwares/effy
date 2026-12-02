package com.effyshopping.customer.mobile.features.payment.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.core.presentation.EffyPageHeroTitle
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.backhandler.BackHandler
import org.jetbrains.compose.resources.painterResource
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.animateFloatAsState
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.EffySize
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.background
import androidx.compose.animation.core.tween
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.effyshopping.customer.mobile.core.payment.PaymentElementContent
import com.effyshopping.customer.mobile.core.payment.PaymentElementHandle
import com.effyshopping.customer.mobile.core.payment.rememberPaymentElement
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton

/**
 * The payment screen - the mobile counterpart of the web payment step.
 *
 * It carries no order content. No basket lines, no delivery address, no delivery-speed row.
 * The shopper confirmed all of that on the checkout screen; repeating it here invites a second review
 * instead of a payment. The one order-derived thing on the screen is the amount, because you cannot ask
 * someone to pay without saying how much.
 *
 * What the provider draws is exactly one thing: the method list, via [PaymentElementContent]. The
 * heading, the amount, the pay button, the mandate text, the trust line and every message are Effy's.
 * That is the whole reason this screen embeds an element instead of presenting the provider's
 * modal sheet, which owns all of those.
 */
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
fun PaymentScreen(
    viewModel: PaymentViewModel,
    onPaid: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val element = rememberPaymentElement(viewModel.elementConfig)

    // The receipt reads the webhook-authoritative order state; this only navigates there.
    LaunchedEffect(state.paidOrderId) {
        state.paidOrderId?.let(onPaid)
    }

    // While a payment is being confirmed, Back (the button, Android's gesture and the iOS
    // edge swipe, which all route through the back handler) is swallowed: leaving mid-confirmation would
    // strand the shopper not knowing whether they paid.
    BackHandler(enabled = state.paying) { }

    Column(modifier = modifier.fillMaxSize()) {
        // The back arrow is not passed: `EffyAppBar` reads it from the stack position, so this
        // screen gets one because it sits above checkout - and correctly loses it if it ever becomes a
        // stack root. Backing out here abandons an unpaid order, which is a supported outcome: nothing
        // has been charged, and paying again creates a fresh intent for the same order.
        EffyAppBar(title = "Payment")

        // Branch outside the composable body rather than returning early from the middle of it. An
        // early `return` past a `collectAsState` call makes the slot table's shape depend on a nullable
        // value, which is the kind of subtlety that produces a recomposition bug nobody can reproduce
        // on a payment screen, of all places. Two explicit branches cost four lines and cannot do that.
        if (element == null) {
            PreparingPayment(Modifier)
        } else {
            PaymentContent(viewModel, element, state, Modifier)
        }
    }
}

@Composable
private fun PaymentContent(
    viewModel: PaymentViewModel,
    element: PaymentElementHandle,
    state: PaymentUiState,
    modifier: Modifier,
) {
    val elementState by element.state.collectAsStateWithLifecycle()

    // The Account pages' style (2026-12-01): the total is the page's headline, then the provider's element under its caption
    // and the mandate as a note - and Effy's own pay control pinned at the bottom above the home indicator.
    Column(modifier = modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s, bottom = EffySpacing.xl),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.xl),
        ) {
            TotalDue(state.amount, state.currency)

            // The provider's method list - the only pixels it owns on this screen
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                PayCaption()
                // The element is composed from the start (it loads only while it is), and the methods' skeleton covers it until it
                // says it is ready - or that it cannot be - so this part of the page is never empty. Then the skeleton fades.
                val loading = !elementState.ready && elementState.error == null
                val cover by animateFloatAsState(if (loading) 1f else 0f, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "methodsCover")
                Box(Modifier.fillMaxWidth()) {
                    PaymentElementContent(element, Modifier.fillMaxWidth())
                    if (cover > 0f) {
                        EffyLoading(
                            Modifier.fillMaxWidth().graphicsLayer { alpha = cover }.background(MaterialTheme.colorScheme.background),
                            label = "Loading payment methods",
                        ) { MethodsSkeleton() }
                    }
                }
            }

            // A shopper who cannot pay must be told why - with an icon, never red.
            elementState.error?.let { EffyInlineError(it) }
            state.error?.let { EffyInlineError(it) }

            // Mandate text is a compliance requirement, near the pay control; the element draws none.
            elementState.mandateText?.let { mandate -> EffyNote(mandate) }
        }
        EffyPinnedBar {
            EffyPrimaryButton(
                // Naming the method is what stops "Pay" being a leap of faith.
                label = elementState.selectedLabel
                    ?.let { "Pay ${formatAmount(state.amount, state.currency)} with $it" }
                    ?: "Pay ${formatAmount(state.amount, state.currency)}",
                onClick = { viewModel.pay(element) },
                // A double press must not start a second payment.
                enabled = elementState.canConfirm && !state.paying,
                loading = state.paying,
            )
            SecureNote()
        }
    }
}

/**
 * Under Pay: the lock beside a short first line, which never wraps, and the sentence centred under it - an icon beside a wrapped,
 * centred block sits against no line at all.
 */
@Composable
private fun SecureNote() {
    Column(
        modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs), verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(Res.drawable.lucide_lock), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
            Text("Encrypted end to end", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = MaterialTheme.colorScheme.onSurface)
        }
        Text(
            "Effy never sees or stores your card number.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

/** What will be charged, as the page's headline: the amount, then what it includes and that it is exact. */
@Composable
private fun TotalDue(amount: String, currency: String) {
    EffyPageHero(
        icon = Res.drawable.lucide_lock,
        body = "Total due",
        detail = "Includes GST and delivery. This is the exact amount we will charge.",
    ) {
        Text(
            formatAmount(amount, currency),
            style = EffyPageHeroTitle.copy(fontFeatureSettings = "tnum"),
            modifier = Modifier.semantics { heading() },
        )
    }
}

/** The caption over the provider's methods, as every part of these pages is captioned. */
@Composable
private fun PayCaption() {
    Text("How you'll pay", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.semantics { heading() })
}

/** The page before the provider's element is ready: the headline's place, the caption, the element's place, and why. */
@Composable
private fun PreparingPayment(modifier: Modifier) {
    EffyLoading(modifier.fillMaxSize(), label = "Preparing payment") {
        Column(
            Modifier.fillMaxSize().padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.xl),
        ) {
            EffyPageHero(icon = Res.drawable.lucide_lock, body = "Total due") {
                EffySkeletonText(EffyPageHeroTitle, Modifier.fillMaxWidth(), widthFraction = 0.35f)
            }
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                PayCaption()
                MethodsSkeleton()
            }
            EffyNote("Preparing payment…")
        }
    }
}

/**
 * The payment methods while they load, in their own shape: a few method rows - a card mark and its name - under one another,
 * as the provider's list draws them.
 */
@Composable
private fun MethodsSkeleton() {
    Column(Modifier.fillMaxWidth()) {
        listOf(0.45f, 0.6f, 0.38f).forEach { width ->
            Row(
                Modifier.fillMaxWidth().height(EffySize.row),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
            ) {
                EffySkeletonBlock(Modifier.size(width = 36.dp, height = 24.dp), radius = EffyStorefrontShape.sm)
                EffySkeletonBlock(Modifier.fillMaxWidth(width).height(16.dp))
            }
        }
    }
}

/** "14.60" + "AUD" → "$14.60". Money is a decimal string end to end; no float ever touches it. */
internal fun formatAmount(amount: String, currency: String): String =
    if (currency.equals("AUD", ignoreCase = true)) "$$amount" else "$amount $currency"
