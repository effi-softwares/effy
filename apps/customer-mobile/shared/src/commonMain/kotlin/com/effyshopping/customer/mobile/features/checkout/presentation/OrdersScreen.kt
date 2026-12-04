package com.effyshopping.customer.mobile.features.checkout.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyShape
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import com.effyshopping.customer.mobile.resources.lucide_package
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryWindowText
import com.effyshopping.customer.mobile.features.checkout.domain.OrderStage
import com.effyshopping.customer.mobile.features.checkout.domain.OrderStageWords
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyStatusKind
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import kotlinx.coroutines.launch
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.effyshopping.mobile.kit.live.LiveKind
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.customer.mobile.features.checkout.domain.ListOrders
import com.effyshopping.customer.mobile.features.checkout.domain.OrderSummary
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType

private sealed interface OrdersUiState {
    data object Loading : OrdersUiState
    data class Ready(val orders: List<OrderSummary>) : OrdersUiState
    data object Error : OrdersUiState
}

private class OrdersViewModel(
    private val listOrders: ListOrders,
    /** "your orders changed, or the channel just (re)connected: read now". */
    private val liveChanges: Flow<Unit>,
) : ViewModel() {
    private val _state = MutableStateFlow<OrdersUiState>(OrdersUiState.Loading)
    val state: StateFlow<OrdersUiState> = _state.asStateFlow()

    init {
        load()
        // The same quiet re-read a pull-to-refresh does: what is on screen stays on screen.
        viewModelScope.launch { liveChanges.collect { refresh() } }
    }

    /** Extracted from `init` so the error state can offer a retry. */
    /**
     * Reload without clearing the screen - what a pull-to-refresh needs.
     *
     * [load] flips the state to Loading first, which replaces the whole screen with a spinner. That is
     * right on first open and wrong on a refresh: the shopper is looking at this content and asking for a
     * newer version of it, not asking for it to disappear. A failure here keeps what is on screen for the
     * same reason - "we could not check" must never read as "there is nothing here".
     */
    suspend fun refresh() {
        try {
            _state.value = OrdersUiState.Ready(listOrders())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // Keep what is on screen.
        }
    }

    fun load() {
        _state.value = OrdersUiState.Loading
        viewModelScope.launch {
            try {
                _state.value = OrdersUiState.Ready(listOrders())
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _state.value = OrdersUiState.Error
            }
        }
    }
}

/** Order history. Most-recent-first; tap a row to open its receipt. Signed-in only. */
@Composable
fun OrdersScreen(
    container: AppContainer,
    onOpen: (String) -> Unit,
    /** An empty order list offers a route back into the catalogue. */
    onBrowse: () -> Unit = {},
) {
    val vm = viewModel { OrdersViewModel(container.listOrders, container.live.changes(LiveKind.ORDERS)) }
    val state by vm.state.collectAsState()

    // The Account pages' style (2026-12-01): one list in two captioned sections - what is still coming first, then
    // past orders - each order a row on the ground with a hairline between. No toggle: an order on its way is never a tap away.
    Column(modifier = Modifier.fillMaxSize()) {
        EffyAppBar(title = "Orders")

        when (val s = state) {
            OrdersUiState.Loading -> OrdersSkeleton()

            OrdersUiState.Error -> EffyErrorState(
                title = "We couldn’t load your orders",
                body = "Please try again in a moment.",
                onRetry = vm::load,
            )

            is OrdersUiState.Ready -> {
                if (s.orders.isEmpty()) {
                    // An empty order list offers a route back into the catalogue.
                    EffyEmptyState(
                        title = "No orders yet",
                        icon = Res.drawable.lucide_package,
                        body = "When you place an order, you can follow it here.",
                        actionLabel = "Start shopping",
                        onAction = onBrowse,
                    )
                } else {
                    val (ongoing, past) = s.orders.partition { isOngoing(it.status) }
                    EffyPullToRefresh(onRefresh = vm::refresh, modifier = Modifier.fillMaxSize()) {
                        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = EffySpacing.s, bottom = EffySpacing.xl)) {
                            section("In progress", ongoing, first = true, onOpen)
                            section("Past orders", past, first = ongoing.isEmpty(), onOpen)
                        }
                    }
                }
            }
        }
    }
}

/** One captioned section of the list, its rows ruled between; nothing when it has no orders. */
private fun LazyListScope.section(
    caption: String,
    orders: List<OrderSummary>,
    first: Boolean,
    onOpen: (String) -> Unit,
) {
    if (orders.isEmpty()) return
    item(key = "caption:$caption") { Caption(caption, first) }
    itemsIndexed(orders, key = { _, it -> it.id }) { i, order ->
        Column(Modifier.animateItem()) {
            if (i > 0) EffyHairline()
            OrderRow(order, onOpen)
        }
    }
}

/** A section's caption, as every group under Account is captioned. */
@Composable
private fun Caption(text: String, first: Boolean) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = EffySpacing.lg).padding(top = if (first) 0.dp else EffySpacing.xl, bottom = EffySpacing.xs).semantics { heading() },
    )
}

/** The list before it reads: a section's caption and rows laid out as [OrderRow] lays them out, ruled the same. */
@Composable
private fun OrdersSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading your orders") {
        Column(Modifier.fillMaxSize().padding(top = EffySpacing.s)) {
            Caption("In progress", first = true)
            repeat(4) { i ->
                if (i > 0) EffyHairline()
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EffySkeletonBlock(Modifier.size(PicturesSize), radius = 12.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        EffySkeletonText(type.titleSmall, Modifier.fillMaxWidth(), widthFraction = 0.4f)
                        EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = if (i % 2 == 0) 0.6f else 0.45f)
                        EffySkeletonText(type.bodySmall, Modifier.fillMaxWidth(), widthFraction = 0.3f)
                    }
                }
            }
        }
    }
}

/**
 * Is this order still in progress from the customer's point of view?
 *
 * Deliberately conservative: anything not known to be finished counts as in progress, so a status this
 * app has not seen before shows up first rather than among past orders.
 */
private fun isOngoing(status: String): Boolean = status !in setOf("delivered", "cancelled", "refunded")

/**
 * One order, every row the same height: its pictures in one tile, the number, where it is - on one line, in its colour - and items ·
 * total. The whole row opens the order; buying it again is there. The arrival is said only through the receipt's wording.
 */
@Composable
private fun OrderRow(order: OrderSummary, onOpen: (String) -> Unit) {
    val (status, kind) = orderStatusLine(order)
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Open order") { onOpen(order.id) }
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        OrderPictures(order.thumbnails, order.itemCount)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(order.orderNumber, style = MaterialTheme.typography.titleSmall)
            val color = when (kind) {
                EffyStatusKind.Done -> EffyRoles.brand
                EffyStatusKind.InProgress -> scheme.primary
                EffyStatusKind.Inert -> scheme.onSurfaceVariant
                else -> scheme.onSurface
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(color))
                Text(
                    status, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = color,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                "${order.itemCount} item${if (order.itemCount == 1) "" else "s"} · ${orderMoney(order.grandTotalAmount, order.currency)}",
                style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                color = scheme.onSurfaceVariant,
            )
        }
        EffyChevron()
    }
}

private val PicturesSize = 56.dp

/**
 * An order's pictures in one tile, always the same size: one fills it; two side by side; three - one across the top, two below;
 * four in a 2 × 2 grid; more - three and a "+n". An item with no picture is a plain square.
 */
@Composable
private fun OrderPictures(thumbnails: List<String?>, itemCount: Int) {
    val shown = thumbnails.take(if (itemCount > 4) 3 else 4)
    val more = itemCount - shown.size
    val gap = 2.dp
    @Composable
    fun Cell(i: Int, modifier: Modifier) {
        Box(modifier.fillMaxHeight().background(EffySurface.tint), contentAlignment = Alignment.Center) {
            when {
                i < shown.size -> shown[i]?.let { ProductImage(it, "", modifier = Modifier.fillMaxSize()) }
                more > 0 -> Text("+$more", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
            }
        }
    }
    val cells = (shown.size + if (more > 0) 1 else 0).coerceIn(1, 4)
    Column(Modifier.size(PicturesSize).clip(EffyShape.thumb), verticalArrangement = Arrangement.spacedBy(gap)) {
        when (cells) {
            1 -> Row(Modifier.weight(1f)) { Cell(0, Modifier.weight(1f)) }
            2 -> Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(gap)) { Cell(0, Modifier.weight(1f)); Cell(1, Modifier.weight(1f)) }
            3 -> {
                Row(Modifier.weight(1f)) { Cell(0, Modifier.weight(1f)) }
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(gap)) { Cell(1, Modifier.weight(1f)); Cell(2, Modifier.weight(1f)) }
            }
            else -> {
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(gap)) { Cell(0, Modifier.weight(1f)); Cell(1, Modifier.weight(1f)) }
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(gap)) { Cell(2, Modifier.weight(1f)); Cell(3, Modifier.weight(1f)) }
            }
        }
    }
}

/** Where an order is, in one line: when it came ("Delivered Sat 7 Nov"), else its stage and when it comes, else its stage. */
internal fun orderStatusLine(order: OrderSummary): Pair<String, EffyStatusKind> {
    val (word, kind) = orderStageWord(order)
    val arrival = orderArrivalLine(order) ?: return word to kind
    return (if (order.deliveredAt != null) arrival else "$word · $arrival") to kind
}

/**
 * The stage pill: the server's stage when the list carries it, else the payment status. An order that ended unpaid
 * (failed or abandoned) is never listed (113), so it has no word here.
 */
internal fun orderStageWord(order: OrderSummary): Pair<String, EffyStatusKind> = when {
    order.fullyRefunded -> "Refunded" to EffyStatusKind.Inert
    order.status == "cancelled" -> "Cancelled" to EffyStatusKind.Inert
    order.status == "pending_payment" -> "Awaiting payment" to EffyStatusKind.Problem
    order.stage == OrderStage.Delivered -> OrderStageWords.of(OrderStage.Delivered)!!.label to EffyStatusKind.Done
    // Pilot fix 16: the shared words, with a failed attempt and a scheduled order.
    order.stage == OrderStage.AttemptFailed -> OrderStageWords.of(OrderStage.AttemptFailed)!!.label to EffyStatusKind.Problem
    order.stage != null && order.stage != OrderStage.Unknown -> OrderStageWords.of(order.stage)!!.label to EffyStatusKind.InProgress
    else -> statusLabel(order.status) to EffyStatusKind.InProgress
}

/** The arrival line - only ever as sold, only through the pinned wording. */
internal fun orderArrivalLine(order: OrderSummary): String? {
    order.deliveredAt?.let { at -> DeliveryWindowText.epochMillisOrNull(at)?.let { return "Delivered ${DeliveryWindowText.formatDay(DeliveryWindowText.melbourneDay(it))}" } }
    if (order.status in setOf("cancelled", "refunded") || order.fullyRefunded) return null
    val delivery = order.delivery
    if (delivery.type == DeliveryType.COURIER) {
        return delivery.courierEstimate?.let { DeliveryTypeWords.courierEstimateSentence(it) }
    }
    val arrival = order.arrivals.firstOrNull() ?: return null
    return arrivalLabel(arrival)
}

private fun statusLabel(status: String) = when (status) {
    "paid" -> "Paid"
    "pending_payment" -> "Awaiting payment"
    else -> status
}

private fun orderMoney(amount: String, currency: String): String =
    if (currency == "AUD") "$$amount" else "$currency $amount"
