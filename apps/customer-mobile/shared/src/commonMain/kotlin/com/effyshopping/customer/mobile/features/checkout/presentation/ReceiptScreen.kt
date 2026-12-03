package com.effyshopping.customer.mobile.features.checkout.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyRowText
import com.effyshopping.customer.mobile.resources.lucide_message_circle
import com.effyshopping.customer.mobile.resources.lucide_circle_help
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import androidx.compose.ui.unit.em
import androidx.compose.foundation.layout.aspectRatio
import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.core.presentation.EffyPageHeroTitle
import com.effyshopping.customer.mobile.core.presentation.EffyRows
import com.effyshopping.customer.mobile.resources.lucide_package
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.ui.semantics.heading
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import androidx.compose.runtime.LaunchedEffect
import com.effyshopping.customer.mobile.features.notifications.offers.OffersAskSheet
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.presentation.AgeBadge
import com.effyshopping.customer.mobile.resources.lucide_message_square
import com.effyshopping.customer.mobile.resources.lucide_x
import com.effyshopping.customer.mobile.resources.lucide_circle_check
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.core.presentation.EffyCheckboxRow
import com.effyshopping.customer.mobile.core.presentation.EffyTextArea
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffyConfirmSheet
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import androidx.compose.foundation.layout.height
import androidx.compose.ui.draw.clip
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySuccessTick
import com.effyshopping.customer.mobile.core.presentation.EffyStatusKind
import com.effyshopping.customer.mobile.core.presentation.EffyStatusPill
import com.effyshopping.customer.mobile.features.checkout.domain.OrderDelivery
import com.effyshopping.customer.mobile.features.checkout.domain.OrderTracking
import androidx.compose.ui.platform.LocalUriHandler
import com.effyshopping.mobile.kit.live.LiveKind
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryWindowText
import com.effyshopping.customer.mobile.core.platform.melbourneOffsetSeconds
import com.effyshopping.customer.mobile.features.saved.domain.ToggleOutcome
import com.effyshopping.customer.mobile.features.saved.presentation.ListChooserSheet
import com.effyshopping.customer.mobile.features.deliveryinstructions.presentation.DeliveryInstructionsText
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.effyshopping.customer.mobile.features.checkout.domain.CancelOrderResult
import com.effyshopping.customer.mobile.features.checkout.domain.CustomerRefundState
import com.effyshopping.customer.mobile.features.checkout.domain.RefundRequestInput
import com.effyshopping.customer.mobile.features.checkout.domain.RefundRequestItem
import com.effyshopping.customer.mobile.features.checkout.domain.RefundRequestResult
import com.effyshopping.customer.mobile.features.checkout.domain.ResendReceiptResult
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.effyshopping.customer.mobile.features.saved.presentation.SaveControl
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import org.jetbrains.compose.resources.DrawableResource
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.resources.lucide_map_pin
import com.effyshopping.customer.mobile.resources.lucide_mail
import com.effyshopping.customer.mobile.resources.lucide_credit_card
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.features.checkout.domain.GetReceipt
import com.effyshopping.customer.mobile.features.checkout.domain.ArrivalEstimate
import com.effyshopping.customer.mobile.features.checkout.domain.OrderStage
import com.effyshopping.customer.mobile.features.checkout.domain.OrderStageWords
import com.effyshopping.customer.mobile.features.checkout.domain.PaymentMethodSummary
import com.effyshopping.customer.mobile.features.checkout.domain.Receipt
import com.effyshopping.customer.mobile.features.checkout.domain.ReceiptItem
import com.effyshopping.mobile.design.EffySpacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import androidx.compose.runtime.mutableStateMapOf
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySnackbarHost
import com.effyshopping.customer.mobile.resources.lucide_refresh_cw
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Icon
import org.jetbrains.compose.resources.painterResource
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.border
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.semantics

private sealed interface ReceiptUiState {
    data object Loading : ReceiptUiState
    data class Ready(val receipt: Receipt) : ReceiptUiState
    data object Pending : ReceiptUiState
}

private class ReceiptViewModel(
    private val orderId: String,
    private val getReceipt: GetReceipt,
    /** "your orders changed, or the channel just (re)connected: read now". */
    private val liveChanges: Flow<Unit>,
) : ViewModel() {
    private val _state = MutableStateFlow<ReceiptUiState>(ReceiptUiState.Loading)
    val state: StateFlow<ReceiptUiState> = _state.asStateFlow()

    /** The first read answered "not there" (404): Order details falls back (109); a receipt still says `Pending`. */
    private val _gone = MutableStateFlow(false)
    val gone: StateFlow<Boolean> = _gone.asStateFlow()

    init {
        viewModelScope.launch {
            try {
                _state.value = ReceiptUiState.Ready(getReceipt(orderId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if ((e as? AppException)?.error == AppError.NotFound) _gone.value = true
                _state.value = ReceiptUiState.Pending
            }
        }
        // The order's progress changes while the shopper is looking at it; re-read quietly when
        // told. It is also what turns a `Pending` receipt into the real one the moment payment lands.
        viewModelScope.launch { liveChanges.collect { refresh() } }
    }

    /**
     * Re-read the receipt without clearing the screen.
     *
     * Worth having on this screen in particular: a receipt carries the order's fulfilment progress, which
     * changes while the shopper is looking at it - a shop receives it, picks it, marks it ready. It is also
     * the natural place to retry from when the receipt was still `Pending` (the webhook had not landed yet).
     */
    suspend fun refresh() {
        try {
            _state.value = ReceiptUiState.Ready(getReceipt(orderId))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // Keep what is on screen - including a Pending state, which is itself informative.
        }
    }
}

/**
 * The receipt: the webhook-authoritative order, itemized by product, with no shop identity; a read failure
 * or lag shows "confirming". As `Receipt` it ends checkout (the stack was replaced: no back arrow, one
 * action at the bottom); as `OrderDetail` it sits on the Orders tab with a back arrow and [onDone] null.
 */
@Composable
fun ReceiptScreen(
    container: AppContainer,
    orderId: String,
    title: String,
    doneLabel: String? = null,
    onDone: (() -> Unit)? = null,
    /** 087 (Confirmation board) - "Track this order": this order's details, in the Orders tab. */
    onTrack: (() -> Unit)? = null,
    /** 087 (Order board) - after "Buy again", the snackbar's "View cart". */
    onViewCart: (() -> Unit)? = null,
    /**
     * 109 - the order is not this shopper's to open (404). Only Order details passes it: after checkout a 404 means
     * the payment is still being confirmed, which `Pending` says.
     */
    onGone: (() -> Unit)? = null,
    /** 111 - the end of checkout asks, once ever, whether the shopper wants offers. Order details never does. */
    askAboutOffers: Boolean = false,
    /** A line's product, from the line (as the cart's lines open theirs). */
    onProductClick: ((productId: String) -> Unit)? = null,
) {
    val vm = viewModel(key = orderId) { ReceiptViewModel(orderId, container.getReceipt, container.live.changes(LiveKind.ORDERS)) }
    val offersAsk = remember(orderId) { container.offersAsk() }
    var askingOffers by remember(orderId) { mutableStateOf(false) }
    LaunchedEffect(orderId, askAboutOffers) { if (askAboutOffers && offersAsk.shouldAsk()) askingOffers = true }
    val state by vm.state.collectAsState()
    val scope = rememberCoroutineScope()
    val snackbarHost = remember { SnackbarHostState() }
    val gone by vm.gone.collectAsState()
    LaunchedEffect(gone) { if (gone) onGone?.invoke() }

    /**
     * Put this order back in the cart, and tell the shopper what could not come - the same
     * report the Orders list gives. Silently adding a subset is the one outcome they cannot detect.
     */
    fun buyAgain() {
        scope.launch {
            val outcome = container.reorderPastOrder(orderId)
            val message = when {
                outcome == null -> "We couldn’t reorder that just now."
                outcome.cart.lines.isEmpty() && outcome.skipped.isNotEmpty() -> "Nothing from that order is available right now."
                outcome.skipped.isEmpty() -> "Added to your cart."
                else -> {
                    val n = outcome.skipped.size
                    "Added to your cart. $n item${if (n == 1) "" else "s"} couldn’t be added."
                }
            }
            val added = outcome != null && outcome.cart.lines.isNotEmpty()
            val result = snackbarHost.showSnackbar(message, actionLabel = if (added && onViewCart != null) "View cart" else null)
            if (result == SnackbarResult.ActionPerformed) onViewCart?.invoke()
        }
    }

    Box(Modifier.fillMaxSize()) {
    Column(modifier = Modifier.fillMaxSize()) {
        EffyAppBar(title = title)
        EffyPullToRefresh(onRefresh = vm::refresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
        // The end of checkout keeps its gutter; Order details runs its rows edge to edge, as the Account pages do.
        val details = onDone == null
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = if (details) 0.dp else EffySpacing.lg).padding(top = EffySpacing.s, bottom = EffySpacing.xl),
            verticalArrangement = Arrangement.spacedBy(if (details) 0.dp else EffySpacing.xl),
        ) {
            when (val s = state) {
                ReceiptUiState.Loading -> Box(Modifier.padding(horizontal = if (details) EffySpacing.lg else 0.dp)) { ReceiptSkeleton() }
                ReceiptUiState.Pending -> EffyPageHero(
                    title = "We’re confirming your payment",
                    icon = Res.drawable.lucide_refresh_cw,
                    body = "Your order will appear in your order history shortly.",
                    modifier = Modifier.padding(horizontal = if (details) EffySpacing.lg else 0.dp),
                )
                is ReceiptUiState.Ready ->
                    if (details) OrderDetailBody(container, s.receipt, onProductClick)
                    else ReceiptBody(container, s.receipt, onProductClick = onProductClick)
            }
        }
        }

        // The way on is pinned (Confirmation / Order boards): "Track this order" + "Keep
        // shopping" at the end of checkout; "Buy again" on a past order.
        val ready = state is ReceiptUiState.Ready
        if (onDone != null) {
            EffyPinnedBar {
                if (onTrack != null && ready) EffyPrimaryButton("Track this order", onClick = onTrack)
                if (onTrack != null && ready) EffySecondaryButton(doneLabel ?: "Keep shopping", onClick = onDone)
                else EffyPrimaryButton(doneLabel ?: "Keep shopping", onClick = onDone)
            }
        } else if (ready) {
            EffyPinnedBar {
                EffyPrimaryButton(
                    "Buy again",
                    onClick = ::buyAgain,
                    leading = { Icon(painterResource(Res.drawable.lucide_refresh_cw), contentDescription = null, modifier = Modifier.size(18.dp)) },
                )
            }
        }
    }
    // Above the pinned bar, and the floating tab bar under it when this is the order confirmation (a tab's own page).
    EffySnackbarHost(snackbarHost, modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 96.dp + LocalBarRoom.current))
    }

    if (askingOffers) {
        OffersAskSheet(onAnswer = { yes ->
            askingOffers = false
            scope.launch { offersAsk.answer(yes) }
        })
    }
}

@Composable
private fun ReceiptBody(
    container: AppContainer,
    receipt: Receipt,
    onProductClick: ((String) -> Unit)?,
) {
    val savedIds by container.savedStore.saved.collectAsState()
    val scope = rememberCoroutineScope()
    // The list chooser, for a line whose product is in a list the shopper named.
    var chooserFor by remember { mutableStateOf<String?>(null) }
    chooserFor?.let { productId ->
        ListChooserSheet(container = container, productId = productId, onDismiss = { chooserFor = null })
    }

    // The end of checkout (Confirmation board): the drawn tick and "Thank you", then the order's parts as captioned sections.
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        EffySuccessTick(modifier = Modifier.padding(top = EffySpacing.md))
        EffyStatusPill(if (receipt.paid) "Payment received" else "Order received", kind = EffyStatusKind.Done)
        Text("Thank you", style = MaterialTheme.typography.displayLarge)
        Text(
            ReceiptText.orderTitle(receipt.orderNumber) + if (receipt.paid) " · A receipt is on its way to your email" else "",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }

    // When it arrives, and how far along
    Section("Delivery") {
        ArrivalSection(receipt)
        OrderTracker(receipt.stage, Modifier.padding(top = EffySpacing.s))
    }

    // What was bought: the lines, a hairline between each two.
    Section("Items") {
        EffyRows {
            receipt.items.forEach { item ->
                ReceiptLine(
                    item = item,
                    currency = receipt.currency,
                    onOpen = onProductClick?.let { open -> { open(item.productId) } },
                    saved = item.productId in savedIds,
                    onToggleSaved = { wanted ->
                        scope.launch {
                            val outcome = runCatching { container.toggleSaved(item.productId, wanted) }.getOrNull()
                            // In a list the shopper named, so the tap removed nothing.
                            if (outcome == ToggleOutcome.OPEN_CHOOSER) chooserFor = item.productId
                        }
                    },
                )
            }
        }
    }

    // The document: every line must add up - items − discount + delivery = total = what was charged.
    Section("Payment", trailing = { if (receipt.paid) EffyStatusPill("Paid", EffyStatusKind.Done) }) {
        DeliveryWindowText.formatStamp(receipt.placedAt)?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        PaymentLines(receipt)
        val paidWith = paidWithLine(receipt)
        // How it was paid, then "Send the receipt again" with who sold this (the trading name and the customer mailbox only -
        // no legal identifiers until the operator supplies them): rows under the total.
        EffyRows(Modifier.padding(top = EffySpacing.s), bleed = EffySpacing.lg, inset = EffySpacing.lg) {
            paidWith?.let { InfoRow(Res.drawable.lucide_credit_card, it) }
            ResendReceiptRow(container, receipt.id, sellerLine = "Sold by Effy · hello@effyshopping.com")
        }
    }

    // Where it goes: the address, and what the shopper told the driver (only when they said something).
    Section("Delivery details") {
        EffyRows(bleed = EffySpacing.lg, inset = EffySpacing.lg) {
            InfoRow(Res.drawable.lucide_map_pin, receipt.recipientName, receipt.addressLine)
            receipt.deliveryInstructions?.takeUnless { it.isEmpty }?.let { said ->
                val note = said.note?.takeIf { it.isNotBlank() }
                InfoRow(Res.drawable.lucide_message_square, said.handover?.label ?: note.orEmpty(), if (said.handover != null) note else null)
            }
        }
    }

    // Nothing at all when there are no refunds - not an empty section.
    if (receipt.refunds.isNotEmpty()) {
        Section(if (receipt.fullyRefunded) "This order was refunded" else "Refunds on this order") { RefundSection(receipt) }
    }

    // Cancelling it - only when the server says so, never worked out here from `stage`.
    if (receipt.cancellable) {
        Section("Need help with this order?") {
            EffyRows(bleed = EffySpacing.lg, inset = EffySpacing.lg) {
                CancelOrderRow(container, currency = receipt.currency, orderId = receipt.id)
            }
        }
    }

    // What this document is: no ABN, no GST amount, and it does not call itself a tax invoice. The reserved tax-invoice block is
    // deliberately not rendered: the ABN is an unsupplied operator identifier and per-item GST treatment is unmodelled. Last, quietly.
    Text(
        "This is a record of payment. Prices include GST where it applies. Need a tax invoice? Ask us from Help.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/** Which sheet Order details has open. */
private enum class OrderSheet { PHOTOS, RECEIPT, HELP }

/**
 * Order details (2026-12-03): where the order is and when it comes, first - the stage, the arrival, the tracker; then where it went
 * (and, once delivered, a row for the photo of where it was left), the items, and two rows: Total paid (the receipt, in a sheet) and
 * Help with this order (cancel, report a problem, the receipt by email, contact us - in a sheet). Buy again stays pinned below.
 */
@Composable
private fun OrderDetailBody(container: AppContainer, receipt: Receipt, onProductClick: ((String) -> Unit)?) {
    val savedIds by container.savedStore.saved.collectAsState()
    val scope = rememberCoroutineScope()
    var chooserFor by remember { mutableStateOf<String?>(null) }
    chooserFor?.let { productId -> ListChooserSheet(container = container, productId = productId, onDismiss = { chooserFor = null }) }
    var sheet by remember(receipt.id) { mutableStateOf<OrderSheet?>(null) }
    val itemCount = receipt.items.sumOf { it.quantity }

    // Where it is, and when it comes.
    Column(Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s, bottom = EffySpacing.xl), verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        val status = if (receipt.fullyRefunded) "Refunded" to EffyStatusKind.Inert else stagePill(receipt.stage)
        status?.let { (word, kind) ->
            Text(
                word.uppercase(),
                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.1.em),
                color = when (kind) {
                    EffyStatusKind.Done -> EffyRoles.brand
                    EffyStatusKind.InProgress -> MaterialTheme.colorScheme.primary
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                },
            )
        }
        val delivery = receipt.delivery
        if (delivery.type == DeliveryType.COURIER && delivery.courierEstimate != null) {
            ArrivalSection(receipt)
        } else {
            val arrival = receipt.arrivalEstimates.firstOrNull()
            Text(arrivalLabel(arrival), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
            Text(
                listOfNotNull("Same-day".takeIf { arrival?.method == "same_day" }, DeliveryTypeWords.EFFY).joinToString(" · "),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            MovedNote(delivery)
        }
        OrderTracker(receipt.stage, Modifier.padding(top = EffySpacing.md))
        Text(
            ReceiptText.orderTitle(receipt.orderNumber) + " · " + ReceiptText.placedLine(receipt.placedAt, itemCount),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = EffySpacing.s),
        )
    }
    EffyHairline(inset = false)

    // Pilot fix 24: the door photo, once a driver has left one - a row that opens it, never a block that pushes the order down.
    receipt.deliveryPhotos.firstOrNull()?.let { photo ->
        DetailRow(
            leading = {
                Box(Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)).background(EffySurface.tint)) {
                    ProductImage(photo.url, "Your order where the driver left it", Modifier.fillMaxSize())
                }
            },
            title = if (receipt.deliveryPhotos.size == 1) "Where we left it" else "Where we left them",
            supporting = "Tap to see the photo",
            onClick = { sheet = OrderSheet.PHOTOS },
        )
    }
    // Where it went, and what the shopper told the driver.
    val said = receipt.deliveryInstructions?.takeUnless { it.isEmpty }
    DetailRow(
        leading = { DetailIcon(Res.drawable.lucide_map_pin) },
        title = receipt.addressLine,
        supporting = listOfNotNull(receipt.recipientName, said?.handover?.label, said?.note?.takeIf { it.isNotBlank() }).joinToString(" · "),
    )
    EffyHairline(inset = false)

    Text(
        "Items · $itemCount",
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.xl, bottom = EffySpacing.s).semantics { heading() },
    )
    EffyRows(Modifier.padding(horizontal = EffySpacing.lg).padding(bottom = EffySpacing.lg)) {
        receipt.items.forEach { item ->
            ReceiptLine(
                item = item,
                currency = receipt.currency,
                onOpen = onProductClick?.let { open -> { open(item.productId) } },
                saved = item.productId in savedIds,
                onToggleSaved = { wanted ->
                    scope.launch {
                        val outcome = runCatching { container.toggleSaved(item.productId, wanted) }.getOrNull()
                        // In a list the shopper named, so the tap removed nothing.
                        if (outcome == ToggleOutcome.OPEN_CHOOSER) chooserFor = item.productId
                    }
                },
            )
        }
    }
    EffyHairline(inset = false)

    DetailRow(
        leading = { DetailIcon(Res.drawable.lucide_credit_card) },
        title = "Total paid ${money(receipt.grandTotalAmount, receipt.currency)}",
        supporting = listOfNotNull(
            receipt.paymentMethod?.let { paymentLabel(it) } ?: receipt.paymentSplit?.let { "Effy points" },
            receipt.refunds.takeIf { it.isNotEmpty() }?.let { "Refunded ${money(receipt.refundedTotal, receipt.currency)}" },
            "See the receipt",
        ).joinToString(" · "),
        onClick = { sheet = OrderSheet.RECEIPT },
    )
    EffyHairline()
    DetailRow(
        leading = { DetailIcon(Res.drawable.lucide_circle_help) },
        title = "Help with this order",
        supporting = listOfNotNull(
            "cancel".takeIf { receipt.cancellable },
            "report a problem".takeIf { receipt.paid },
            "email the receipt".takeIf { receipt.paid },
            "contact us",
        ).joinToString(", ").replaceFirstChar { it.uppercase() },
        onClick = { sheet = OrderSheet.HELP },
    )

    val close = { sheet = null }
    when (sheet) {
        OrderSheet.PHOTOS -> EffySheet(
            title = if (receipt.deliveryPhotos.size == 1) "Where we left it" else "Where we left them",
            onDismiss = close, primaryLabel = "Done", onPrimary = close, cancelLabel = null, fullHeight = true,
        ) {
            receipt.deliveryPhotos.forEach { photo ->
                ProductImage(
                    photo.url,
                    "Your order where the driver left it",
                    Modifier.fillMaxWidth().aspectRatio(3f / 4f).clip(RoundedCornerShape(12.dp)),
                )
            }
        }
        OrderSheet.RECEIPT -> EffySheet(title = "Receipt", onDismiss = close, primaryLabel = "Done", onPrimary = close, cancelLabel = null, fullHeight = true) {
            PaymentLines(receipt)
            paidWithLine(receipt)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            // Nothing at all when there are no refunds - not an empty section.
            if (receipt.refunds.isNotEmpty()) {
                Section(if (receipt.fullyRefunded) "This order was refunded" else "Refunds on this order") { RefundSection(receipt) }
            }
            Section("Billing") {
                Text(
                    if (receipt.billingSameAsShipping) "Same as delivery"
                    else listOfNotNull(receipt.billingRecipientName, receipt.billingAddressLine).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            if (receipt.paid) Section("Documents") { OrderDocumentsSection(container, receipt.id) }
            // What this document is: no ABN, no GST amount, and it does not call itself a tax invoice. The reserved tax-invoice
            // block is deliberately not rendered: the ABN is an unsupplied operator identifier and per-item GST treatment is
            // unmodelled.
            Text(
                "Sold by Effy · hello@effyshopping.com. This is a record of payment. Prices include GST where it applies. " +
                    "Need a tax invoice? Ask us from Help.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        OrderSheet.HELP -> EffySheet(title = "Help with this order", onDismiss = close, cancelLabel = null) {
            val uriHandler = LocalUriHandler.current
            EffyRows(bleed = EffySpacing.lg, inset = EffySpacing.lg) {
                // Cancelling only when the server says so, never worked out here from `stage`.
                if (receipt.cancellable) CancelOrderRow(container, currency = receipt.currency, orderId = receipt.id)
                if (receipt.paid) {
                    RequestRefundRow(container, receipt)
                    ResendReceiptRow(container, receipt.id, sellerLine = "To your sign-in email")
                }
                EffyNavRow(
                    "Contact us",
                    supporting = "hello@effyshopping.com",
                    leading = { EffyRowIcon(Res.drawable.lucide_message_circle) },
                    onClick = { uriHandler.openUri("mailto:hello@effyshopping.com?subject=Order%20${receipt.orderNumber}") },
                )
            }
        }
        null -> Unit
    }
}

/** A row of Order details: what leads it, a line and a quieter one, and a chevron when it opens something. */
@Composable
private fun DetailRow(leading: @Composable () -> Unit, title: String, supporting: String?, onClick: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.rowWithSubtitle)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.lg),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        leading()
        EffyRowText(title, Modifier.weight(1f), detail = supporting?.takeIf { it.isNotBlank() })
        if (onClick != null) EffyChevron()
    }
}

@Composable
private fun DetailIcon(icon: DrawableResource) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(EffySurface.tint), contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(20.dp))
    }
}

/** What was charged, line by line - items − discounts + delivery = total = what was charged. */
@Composable
private fun PaymentLines(receipt: Receipt) {
    Column {
        SummaryRow("Items subtotal", money(receipt.itemSubtotalAmount, receipt.currency))
        // What the code took off, as computed at payment and stored on the order.
        // One row per promotion as sold; an order from before 094 has one code.
        val sold = receipt.promotions.filter { it.goodsAmount != "0.00" }
        if (sold.isNotEmpty()) {
            sold.forEach { p ->
                SummaryRow(
                    if (p.code != null) "${p.headline} (${p.code})" else p.headline,
                    "−" + money(p.goodsAmount, receipt.currency),
                    valueColor = EffyRoles.brand,
                )
            }
        } else if (receipt.discountAmount != null && receipt.discountAmount != "0.00") {
            SummaryRow(
                ReceiptText.discountLabel(receipt.promoCode),
                "−" + money(receipt.discountAmount, receipt.currency),
                valueColor = EffyRoles.brand,
            )
        }
        receipt.deliveryDiscountAmount?.takeIf { it != "0.00" }?.let {
            SummaryRow("Delivery offer", "−" + money(it, receipt.currency), valueColor = EffyRoles.brand)
        }
        // A zero fee stays omitted: on a financial record "nothing" and "unknown" differ.
        // An order placed since the fee engine shows the lines it was sold with, in the shared
        // words; a free delivery is shown as what was waived. Before 077, the single row.
        val feeLines = receipt.deliveryFee?.lines.orEmpty()
        if (feeLines.isNotEmpty()) {
            feeLines.forEach { line ->
                val saving = line.amount.startsWith("-")
                SummaryRow(
                    DeliveryFeeWords.label(line.kind),
                    if (saving) "−" + money(line.amount.removePrefix("-"), receipt.currency) else money(line.amount, receipt.currency),
                    valueColor = if (saving) EffyRoles.brand else Color.Unspecified,
                )
            }
        } else if (receipt.deliveryFeeAmount != null && receipt.deliveryFeeAmount != "0.00") {
            SummaryRow("Delivery", money(receipt.deliveryFeeAmount, receipt.currency))
        }
        EffyHairline(Modifier.padding(vertical = EffySpacing.s), inset = false)
        SummaryRow("Total paid", money(receipt.grandTotalAmount, receipt.currency), bold = true)
    }
}

/**
 * How it was paid, in one sentence: points (a way of paying, never a discount), then the card. Null when never captured - omitted,
 * never blanked.
 */
private fun paidWithLine(receipt: Receipt): String? {
    val split = receipt.paymentSplit
    val method = receipt.paymentMethod?.let { paymentLabel(it) }
    return when {
        split != null -> "Paid with ${split.pointsUsed.toString().reversed().chunked(3).joinToString(",").reversed()} Effy points " +
            "(${money(split.pointsAmount, receipt.currency)})" +
            (if (split.cardAmount != "0.00") " and ${money(split.cardAmount, receipt.currency)} by card" else "") +
            (if (method != null && split.cardAmount != "0.00") " · $method" else "")
        method != null -> "Paid with $method"
        else -> null
    }
}

/** A fact about the order as a row: its glyph, a line, and a quieter second line - in the list's gutter. */
@Composable
private fun InfoRow(icon: DrawableResource, title: String, supporting: String? = null) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = if (supporting != null) EffySize.rowWithSubtitle else EffySize.row)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        EffyRowText(title, Modifier.weight(1f), detail = supporting?.takeIf { it.isNotBlank() })
    }
}

/** One part of the order, captioned as every group under Account is - on the ground, never in a card. */
@Composable
private fun Section(caption: String, trailing: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                caption,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            trailing?.invoke()
        }
        content()
    }
}

/** The order's stage as a pill (Order board header). Nothing for a stage this build does not know. */
private fun stagePill(stage: OrderStage): Pair<String, EffyStatusKind>? = when (stage) {
    OrderStage.Delivered -> OrderStageWords.of(stage)!!.label to EffyStatusKind.Done
    OrderStage.AttemptFailed -> OrderStageWords.of(stage)!!.label to EffyStatusKind.Problem
    OrderStage.Unknown -> null
    else -> OrderStageWords.of(stage)!!.label to EffyStatusKind.InProgress
}

/**
 * How far along the order is (2026-12-02): one segment per step - reached steps Effy green, the current one blue, the rest grey -
 * then the current step's name and line in words. The stage is the server's, rendered, never recomputed; an unknown stage draws
 * every segment grey and says nothing rather than asserting progress it cannot justify. A failed attempt takes "On the way"'s
 * place in its own words.
 */
@Composable
private fun OrderTracker(stage: OrderStage, modifier: Modifier = Modifier) {
    val steps = OrderStageWords.TRACK
    val current = OrderStageWords.step(stage)
    val words = when {
        current < 0 -> null
        stage == OrderStage.AttemptFailed -> OrderStageWords.of(OrderStage.AttemptFailed)
        else -> OrderStageWords.of(steps[current])
    }
    Column(modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            steps.indices.forEach { i ->
                val done = i < current || (i == current && i == steps.lastIndex)
                val fill = when {
                    done -> EffyRoles.brandFill
                    i == current -> MaterialTheme.colorScheme.primary
                    else -> MaterialTheme.colorScheme.outlineVariant
                }
                Box(Modifier.weight(1f).height(4.dp).clip(CircleShape).background(fill))
            }
        }
        words?.let { w ->
            Column {
                Text(w.label, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                Text(w.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/**
 * The paid indicator.
 *
 * The DOT carries the colour and the label stays on the ramp. Remove the hue and this
 * still reads correctly, which is what keeps the bounded palette inside Principle V.
 */

/**
 * When the order arrives, and how far along it is.
 *
 * Dates, never times. The platform has no delivery time window; an earlier draft of
 * this design showed a "5–8 pm" slot, which is a promise the business has not made.
 */
@Composable
private fun ArrivalSection(receipt: Receipt) {
    // A courier delivers: no window and no day to state. Who delivers, and the estimate the
    // order was sold, in the words the website prints. Never the arrival estimates - a courier
    // order has none, and "We'll confirm your delivery date" would be a promise nobody made.
    val delivery = receipt.delivery
    if (delivery.type == DeliveryType.COURIER && delivery.courierEstimate != null) {
        val (partner, estimate) = DeliveryTypeWords.courierLines(delivery.courierEstimate)
        Column(modifier = Modifier.fillMaxWidth()) {
            Text(
                DeliveryTypeWords.COURIER,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(partner, style = MaterialTheme.typography.titleMedium)
            Text(estimate, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            // 080 Q8 - one consignment: its tracking link; several: each parcel's tracking by email.
            // Never a count.
            when (val t = delivery.tracking) {
                is OrderTracking.Link -> {
                    val uriHandler = LocalUriHandler.current
                    EffyTextLink(trackingLinkLabel(t), onClick = { uriHandler.openUri(t.url) })
                }
                OrderTracking.ByEmail -> Text(DeliveryTypeWords.TRACKING_BY_EMAIL, style = MaterialTheme.typography.bodyMedium)
                null -> Unit
            }
            MovedNote(delivery)
        }
        return
    }
    val arrival = receipt.arrivalEstimates.firstOrNull()
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f, fill = false)) {
            Text(
                DeliveryTypeWords.EFFY,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(arrivalLabel(arrival), style = MaterialTheme.typography.titleMedium)
            MovedNote(delivery)
        }
        if (arrival != null && arrival.method == "same_day") {
            EffyStatusPill("Same-day", kind = EffyStatusKind.InProgress)
        }
    }
}

/**
 * Effy moved the order to courier delivery (or back): what changed, and what the customer
 * received, in the one wording (`DeliveryTypeWords.movedLines`, pinned to the website's). Never why.
 */
@Composable
private fun MovedNote(delivery: OrderDelivery?) {
    for (line in DeliveryTypeWords.movedLines(delivery?.moved)) {
        Text(line, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = EffySpacing.xs))
    }
}

/** One item row: image, name, unit price × qty, line total, and the save control; the row opens its product. */
@Composable
private fun ReceiptLine(
    item: ReceiptItem,
    currency: String,
    onOpen: (() -> Unit)?,
    saved: Boolean,
    onToggleSaved: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth()
            .then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClickLabel = "Open ${item.productName}", onClick = onOpen) else Modifier)
            .padding(vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
    ) {
        // The item's picture (it was a grey box though `imageUrl` was on the line since 052).
        // Decoration only: a line with no picture is still a whole line.
        Box(Modifier.size(56.dp).clip(EffyStorefrontShape.card).background(EffySurface.tint)) {
            ProductImage(item.imageUrl, item.productName, modifier = Modifier.fillMaxSize())
        }
        Column(Modifier.weight(1f)) {
            Text(item.productName, style = MaterialTheme.typography.bodyMedium)
            // The size as it was sold.
            item.variantLabel?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            if (item.ageRestricted) AgeBadge(Modifier.padding(top = 2.dp))
            // The unit price. It has been on the wire since 019 and this screen never showed it
            // it is what makes a line checkable rather than merely stated.
            Text(
                money(item.unitPriceAmount, currency) + " each · Qty " + item.quantity,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Text(money(item.lineSubtotalAmount, currency), style = MaterialTheme.typography.bodyMedium)
        // Save from a past order. The product may have been archived since, so the save
        // can 404 - runCatching swallows it and the control simply does not stick.
        SaveControl(saved = saved, onToggle = onToggleSaved)
    }
}

/** "Visa ending 4242" / "Klarna" - never any card field beyond last4. */
private fun paymentLabel(m: PaymentMethodSummary): String {
    val base = m.brand?.replace('_', ' ')
        ?: if (m.type == "pay_over_time") "pay over time" else m.type
    val nice = base.replaceFirstChar { it.uppercase() }
    return ReceiptText.cardLabel(nice, m.last4)
}

/** The arrival, in [DeliveryWindowText]'s words; with no promise it says so rather than inventing a date. */
@OptIn(kotlin.time.ExperimentalTime::class)
internal fun arrivalLabel(a: ArrivalEstimate?): String {
    if (a == null) return DeliveryWindowText.UNCONFIRMED
    return DeliveryWindowText.formatArrival(
        promisedFrom = a.promisedFrom,
        promisedTo = a.promisedTo,
        windowStart = a.windowStart,
        windowEnd = a.windowEnd,
        nowEpochMillis = kotlin.time.Clock.System.now().toEpochMilliseconds(),
    )
}

/** The receipt before it reads, in its own shape: the headline, the Delivery and Payment sections with their fixed words, values as bones. */
@Composable
private fun ReceiptSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(label = "Loading your receipt") {
        Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.xl)) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                EffySkeletonText(type.headlineMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.45f)
            }
            Section("Delivery") {
                EffySkeletonText(type.titleMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.45f)
            }
            Section("Items") {
                EffyRows {
                    repeat(3) { i ->
                        Row(Modifier.fillMaxWidth().padding(vertical = EffySpacing.s), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                            EffySkeletonBlock(Modifier.size(56.dp))
                            EffySkeletonText(type.bodyMedium, Modifier.weight(1f), widthFraction = if (i % 2 == 0) 0.7f else 0.5f)
                            EffySkeletonText(type.bodyMedium, Modifier.width(56.dp))
                        }
                    }
                }
            }
            Section("Payment") {
                listOf("Items subtotal", "Delivery", "Total paid").forEachIndexed { i, label ->
                    val style = if (i == 2) type.titleMedium else type.bodyMedium
                    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(label, style = style, color = if (i == 2) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                        EffySkeletonText(style, Modifier.width(64.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun SummaryRow(label: String, value: String, bold: Boolean = false, valueColor: Color = Color.Unspecified) {
    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = if (bold) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium, color = if (bold) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = if (bold) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium, color = valueColor)
    }
}

/**
 * "Send the receipt again", as a row with who sold the order under it. Success, the limit and failure are all said in the
 * shopper's terms, under the row - a silent rate-limited tap reads as broken.
 */
@Composable
private fun ResendReceiptRow(container: AppContainer, orderId: String, sellerLine: String) {
    var state by remember(orderId) { mutableStateOf<ResendUiState>(ResendUiState.Idle) }
    val scope = rememberCoroutineScope()
    Column {
        EffyNavRow(
            when (state) {
                is ResendUiState.Sending -> "Sending…"
                is ResendUiState.Sent -> "Sent - check your inbox"
                else -> "Send the receipt again"
            },
            supporting = sellerLine,
            leading = { EffyRowIcon(Res.drawable.lucide_mail) },
            showChevron = false,
            enabled = state !is ResendUiState.Sending && state !is ResendUiState.Sent,
            onClick = {
                state = ResendUiState.Sending
                scope.launch {
                    state = when (container.resendReceipt(orderId)) {
                        ResendReceiptResult.Queued -> ResendUiState.Sent
                        ResendReceiptResult.RateLimited -> ResendUiState.Message(
                            "We've already sent this a few times recently. Check your inbox and spam folder, then try again later.",
                        )
                        ResendReceiptResult.Unavailable -> ResendUiState.Message("We can't send a receipt for this order.")
                        ResendReceiptResult.Failed -> ResendUiState.Message("We couldn't send it just now. Please try again.")
                    }
                }
            },
        )
        (state as? ResendUiState.Message)?.let {
            Text(
                it.text,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, bottom = EffySpacing.s),
            )
        }
    }
}

private sealed interface ResendUiState {
    data object Idle : ResendUiState
    data object Sending : ResendUiState
    data object Sent : ResendUiState
    data class Message(val text: String) : ResendUiState
}

/**
 * Cancelling an order.
 *
 * It confirms first, because this returns money and empties an order the shopper may have spent
 * time building. The confirmation names what happens rather than asking "are you sure?", which tells
 * nobody anything.
 *
 * And it says a refund is coming. Cancelling *is* refunding on this platform - the money was taken
 * when the order was paid - and a shopper who believes nothing was charged will not go
 * looking for a refund that has not arrived.
 *
 * The refusal points at a human. A shop can start preparing between this screen loading and the
 * tap, and staff can still cancel after that - so the wording must never say the order can
 * never be cancelled, or a shopper who would have rung up simply gives up.
 */
@Composable
private fun CancelOrderRow(container: AppContainer, orderId: String, currency: String) {
    var state by remember(orderId) { mutableStateOf<CancelUiState>(CancelUiState.Idle) }
    val scope = rememberCoroutineScope()

    // 087 (Order board): a row that opens a confirm sheet with its actions pinned - no inline buttons,
    // no dialog. The sheet names what happens (refund of everything) rather than asking "are you sure?".
    when (val current = state) {
        is CancelUiState.Done -> RowNote(current.text)
        else -> EffyNavRow(
            if (state is CancelUiState.Cancelling) "Cancelling…" else "Cancel this order",
            leading = { EffyRowIcon(Res.drawable.lucide_x) },
            onClick = { if (state !is CancelUiState.Cancelling) state = CancelUiState.Confirming },
            showChevron = false,
        )
    }
    (state as? CancelUiState.Message)?.let { EffyInlineError(it.text, Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s)) }

    if (state is CancelUiState.Confirming || state is CancelUiState.Cancelling) {
        EffyConfirmSheet(
            title = "Cancel this order?",
            body = "We'll refund everything you paid, including delivery, to your original payment method.",
            confirmLabel = "Yes, cancel it",
            cancelLabel = "Keep my order",
            busy = state is CancelUiState.Cancelling,
            onDismiss = { if (state !is CancelUiState.Cancelling) state = CancelUiState.Idle },
            onConfirm = {
                state = CancelUiState.Cancelling
                scope.launch {
                    state = when (val result = container.cancelOrder(orderId)) {
                        // "on its way", never "refunded" - the bank has not moved it.
                        is CancelOrderResult.Cancelled -> CancelUiState.Done(ReceiptText.cancelled(result.amount, currency))
                        CancelOrderResult.AlreadyBeingPrepared -> CancelUiState.Message(
                            "Someone has already started preparing this order. Contact us and we'll see what we can do.",
                        )
                        CancelOrderResult.NotAllowed -> CancelUiState.Message("We can't cancel this order. Contact us and we'll help.")
                        CancelOrderResult.Failed -> CancelUiState.Message("We couldn't cancel it just now. Please try again, or contact us.")
                    }
                }
            },
        )
    }
}

/** What an action on this order came to, where its row was: a note with a tick, in the row's gutter. */
@Composable
private fun RowNote(text: String) {
    EffyNote(text, Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md), icon = Res.drawable.lucide_circle_check)
}

private sealed interface CancelUiState {
    data object Idle : CancelUiState
    data object Confirming : CancelUiState
    data object Cancelling : CancelUiState
    data class Done(val text: String) : CancelUiState
    data class Message(val text: String) : CancelUiState
}

/**
 * What happened to the shopper's money - the mobile half of customer-web's
 * `RefundBlock`, at parity.
 *
 * It sits alongside the receipt and never inside it. What was charged is a historical
 * record; a document that silently rewrote itself after a refund could not be reconciled against a
 * bank statement, which is the one thing a receipt is for.
 *
 * No colour carries meaning. A refund that had a problem is marked by the words, not by a tint a
 * colour-blind reader loses entirely.
 */
@Composable
private fun RefundSection(receipt: Receipt) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(EffySpacing.xs),
    ) {
        receipt.refunds.forEach { refund ->
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = EffySpacing.xs),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    refundStateLabel(refund.state),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(money(refund.amount, receipt.currency), style = MaterialTheme.typography.bodyMedium)
            }
        }

        // The arithmetic a shopper checks against their bank. 051 and 052 each shipped a receipt
        // whose lines did not add up, and a refund puts a second set of figures on the same document.
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = EffySpacing.s),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                "Refunded",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(money(receipt.refundedTotal, receipt.currency), style = MaterialTheme.typography.bodyMedium)
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("You paid", style = MaterialTheme.typography.titleSmall)
            Text(money(receipt.amountPaidAfterRefunds, receipt.currency), style = MaterialTheme.typography.titleSmall)
        }

        // The published policy's own sentence, and the same one customer-web renders.
        // Three places describing this timing would drift; the one that drifts is whichever a
        // developer edits without opening the legal document.
        //
        // It promises no credit line. A refund issued soon after payment often appears as a
        // reversal - the original charge simply vanishes and no separate credit ever shows up.
        // A shopper told to look for a credit will not find one, and will contact us
        // about money that has already been returned.
        EffyNote(
            "Refunds go back to the card or payment method you paid with, usually within a few " +
                "business days - though when it appears depends on your bank. It may show as the " +
                "original charge disappearing rather than as a separate credit.",
            Modifier.padding(top = EffySpacing.s),
        )
    }
}

/**
 * Five internal states arrive as three, and none of them says why. "Your bank rejected the refund"
 * is staff information: a shopper cannot act on it, and surfacing it invites them to argue with a
 * message that will not change.
 */
internal fun refundStateLabel(state: CustomerRefundState): String = when (state) {
    CustomerRefundState.OnItsWay -> "On its way back to you"
    CustomerRefundState.Completed -> "Refunded"
    CustomerRefundState.ThereWasAProblem -> "There was a problem - we're looking into it"
}

/**
 * Asking for a refund - the mobile half of customer-web's `RequestRefund`.
 *
 * It moves no money and must not read as a decision. The confirmation says the ask was received,
 * never that a refund is coming: a person decides, and promising one here would be a commitment
 * nobody has made.
 *
 * Naming items is optional. A shopper who cannot point at one line - "the whole thing arrived
 * warm" - must still be able to ask, or they are pushed back to the generic inbox this replaces.
 */
@Composable
private fun RequestRefundRow(container: AppContainer, receipt: Receipt) {
    var state by remember(receipt.id) { mutableStateOf<RequestUiState>(RequestUiState.Idle) }
    var message by remember(receipt.id) { mutableStateOf("") }
    val selected = remember(receipt.id) { mutableStateMapOf<String, Int>() }
    val scope = rememberCoroutineScope()

    // A row that says what it is for; it opens a full-height sheet - message, optional items, pinned Send.
    when (val current = state) {
        is RequestUiState.Done -> RowNote(current.text)
        else -> EffyNavRow(
            "Report a problem",
            leading = { EffyRowIcon(Res.drawable.lucide_message_square) },
            supporting = "Tell us what happened and we'll sort it out.",
            onClick = { state = RequestUiState.Composing },
        )
    }

    val composing = state is RequestUiState.Composing || state is RequestUiState.Sending || state is RequestUiState.Error
    if (composing) {
        val sending = state is RequestUiState.Sending
        EffySheet(
            title = "What went wrong?",
            onDismiss = { state = RequestUiState.Idle },
            fullHeight = true,
            dirty = message.isNotBlank() && !sending,
            busy = sending,
            primaryLabel = if (sending) "Sending…" else "Send",
            primaryEnabled = message.isNotBlank() && !sending,
            primaryLoading = sending,
            onPrimary = {
                state = RequestUiState.Sending
                scope.launch {
                    val input = RefundRequestInput(
                        message = message.trim(),
                        items = selected.map { (id, qty) -> RefundRequestItem(id, qty) },
                    )
                    state = when (container.requestRefund(receipt.id, input)) {
                        RefundRequestResult.Received -> RequestUiState.Done(
                            "Thanks - we've got it and we'll look into this order. We'll be in touch about what happens next.",
                        )
                        RefundRequestResult.AlreadyOpen -> RequestUiState.Done("You've already told us about this order - we're looking into it.")
                        RefundRequestResult.NotAllowed -> RequestUiState.Error("We can't take a request for this order. Contact us and we'll help.")
                        RefundRequestResult.Failed -> RequestUiState.Error("We couldn't send that just now. Please try again.")
                    }
                }
            },
        ) {
            EffyTextArea(
                label = "Tell us what happened",
                value = message,
                onValueChange = { message = it },
                placeholder = "e.g. two cartons of milk were missing",
            )
            if (receipt.items.isNotEmpty()) {
                // Naming items is optional - "the whole thing arrived warm" must still be askable.
                Text("Which items, if it helps?", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                receipt.items.forEach { item ->
                    // Keyed on the line id, never the product id - see ReceiptItem.orderItemId.
                    EffyCheckboxRow(
                        label = item.productName,
                        checked = selected.containsKey(item.orderItemId),
                        onCheckedChange = { on -> if (on) selected[item.orderItemId] = item.quantity else selected.remove(item.orderItemId) },
                    )
                }
            }
            (state as? RequestUiState.Error)?.let { EffyInlineError(it.text) }
        }
    }
}

private sealed interface RequestUiState {
    data object Idle : RequestUiState
    data object Composing : RequestUiState
    data object Sending : RequestUiState
    data class Done(val text: String) : RequestUiState
    data class Error(val text: String) : RequestUiState
}

/** "Track your parcel with Test Courier" - the website's words, with the courier's name when given. */
internal fun trackingLinkLabel(t: OrderTracking.Link): String =
    if (t.courierName.isBlank()) DeliveryTypeWords.TRACK_PARCEL else "${DeliveryTypeWords.TRACK_PARCEL} with ${t.courierName}"

/**
 * The receipt's own sentences, as pure functions.
 *
 * Why these exist: four of them were written `"Order ${'$'}{receipt.orderNumber}"` - an escaped
 * dollar, which Kotlin prints literally. Every receipt said "Order ${receipt.orderNumber}" instead of the
 * number, and the cancel confirmation printed the template instead of the amount. Pulled out here so
 * `ReceiptTextTest` can render each one and fail on any `$`-template left in the output.
 */
internal object ReceiptText {
    fun orderTitle(orderNumber: String): String = "Order $orderNumber"

    /** "Placed Wed 2 Dec 2026, 4:21 pm · 11 items" - the date is left out when unknown, never printed as it came. */
    fun placedLine(placedAt: String, itemCount: Int, offsetAt: (Long) -> Int = ::melbourneOffsetSeconds): String {
        val items = "$itemCount item${if (itemCount == 1) "" else "s"}"
        return DeliveryWindowText.formatStamp(placedAt, offsetAt)?.let { "Placed $it · $items" } ?: items
    }

    fun discountLabel(promoCode: String?): String = promoCode?.let { "Discount ($it)" } ?: "Discount"

    fun cardLabel(brand: String, last4: String?): String = last4?.let { "$brand ending $it" } ?: brand

    /** "on its way", never "refunded" - the bank has not moved it yet. */
    fun cancelled(amount: String, currency: String): String =
        "Your order is cancelled. ${money(amount, currency)} is on its way back to you."
}
