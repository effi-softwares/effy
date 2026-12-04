package com.effyshopping.customer.mobile.features.points.presentation

import androidx.compose.foundation.background
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffyNumberRoll
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryWindowText
import com.effyshopping.customer.mobile.features.points.domain.PointsBalance
import com.effyshopping.customer.mobile.features.points.domain.PointsLine
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_clock
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.resources.lucide_gift
import com.effyshopping.customer.mobile.resources.lucide_shopping_basket
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.live.LiveKind
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * Effy points: the balance large and white on Effy blue - running up under the status bar - with what expires next; one "How points
 * work" row that opens a sheet; then every change to the balance, by month.
 */
@Composable
fun PointsScreen(container: AppContainer, onBack: () -> Unit, onTopIcons: (Boolean?) -> Unit) {
    val vm = viewModel { PointsViewModel(container.getPoints, container.getOlderPoints, container.live.changes(LiveKind.POINTS)) }
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { container.analyticsDriver.capture(AnalyticsEvent.PointsViewed) }
    // Light status-bar icons on the blue; given back when the page leaves.
    DisposableEffect(Unit) {
        onTopIcons(true)
        onDispose { onTopIcons(null) }
    }
    var explaining by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(
            title = "Effy points", ground = EffyRoles.promoBlue, ink = Color.White,
            modifier = Modifier.background(EffyRoles.promoBlue).statusBarsPadding(),
        )
        val balance = state.balance
        when {
            state.loading -> PointsSkeleton()
            state.loadFailed || balance == null -> EffyErrorState(
                title = "We couldn't load your points",
                onRetry = vm::load,
            )
            else -> Box(Modifier.fillMaxSize()) {
                // While the list sits at its top, the band's blue is painted behind it, so a pull - which moves the page down - opens
                // a gap in blue rather than the page's white. As tall as the band, which covers it at rest.
                val list = rememberLazyListState()
                val atTop by remember(list) { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset == 0 } }
                var bandHeight by remember { mutableIntStateOf(0) }
                if (atTop) Box(Modifier.fillMaxWidth().height(with(LocalDensity.current) { bandHeight.toDp() }).background(EffyRoles.promoBlue))
                EffyPullToRefresh(onRefresh = { vm.refresh() }, modifier = Modifier.fillMaxSize()) {
                    LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = EffySpacing.xl)) {
                        item(key = "balance") { BalanceBand(balance, Modifier.onSizeChanged { bandHeight = it.height }) }
                        item(key = "how") { HowPointsWorkRow(onOpen = { explaining = true }) }
                        if (state.lines.isEmpty()) {
                            item(key = "empty") { NoPointsYet() }
                        } else {
                            itemsIndexed(state.lines, key = { _, it -> it.id }) { i, line ->
                                val month = monthOf(line)
                                Column(Modifier.animateItem()) {
                                    if (i == 0 || monthOf(state.lines[i - 1]) != month) {
                                        Text(
                                            month, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.lg, bottom = EffySpacing.xs),
                                        )
                                    } else {
                                        EffyHairline()
                                    }
                                    LineRow(line)
                                }
                            }
                            if (state.nextCursor != null) {
                                item(key = "older") {
                                    EffySecondaryButton(
                                        if (state.loadingOlder) "Loading…" else "Show older",
                                        onClick = vm::loadOlder,
                                        enabled = !state.loadingOlder,
                                        loading = state.loadingOlder,
                                        modifier = Modifier.padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.md),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (explaining) {
        EffySheet(title = "How points work", onDismiss = { explaining = false }, primaryLabel = "Got it", onPrimary = { explaining = false }, cancelLabel = null) {
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                HowLine(Res.drawable.lucide_gift, "Effy adds points to your account - for example, to make up for a problem with an order.")
                HowLine(Res.drawable.lucide_shopping_cart, "At checkout, turn on \"Use my Effy points\" - any rest is paid by card. Delivery included.")
                HowLine(Res.drawable.lucide_clock, "Each lot has a use-by date. Points have no cash value.")
            }
        }
    }
}

/**
 * The balance, large and white on blue; what it is worth; and the points that run out next. Before the balance has read
 * ([balance] null) the band keeps its room and shows only its label - the numbers appear when they arrive, never bones.
 */
@Composable
private fun BalanceBand(balance: PointsBalance?, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().background(EffyRoles.promoBlue).padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.lg, bottom = 32.dp)) {
        Text(
            "YOUR BALANCE",
            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.12.em),
            color = Color.White.copy(alpha = 0.8f),
        )
        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = EffySpacing.s)) {
            EffyNumberRoll(
                balance?.let { formatPoints(it.points) } ?: "",
                style = BalanceStyle,
                color = Color.White,
                modifier = Modifier.semantics { heading() },
            )
            if (balance != null) {
                Text("points", style = MaterialTheme.typography.titleLarge, color = Color.White, modifier = Modifier.padding(start = 8.dp, bottom = 8.dp))
            }
        }
        Text(
            when {
                balance == null -> ""
                balance.points > 0 -> "${money(balance.valueAmount, "AUD")} to spend at checkout"
                else -> "Points from Effy will show here"
            },
            style = MaterialTheme.typography.bodyLarge,
            color = Color.White.copy(alpha = 0.92f),
        )
        balance?.nextExpiry?.let { expiry ->
            Row(
                Modifier.padding(top = EffySpacing.md).clip(MaterialTheme.shapes.small).background(Color.White.copy(alpha = 0.16f))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.s),
            ) {
                Icon(painterResource(Res.drawable.lucide_clock), contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                Text(
                    "${formatPoints(expiry.points)} points can be used until ${DeliveryWindowText.formatDay(expiry.date)}",
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = Color.White,
                )
            }
        }
    }
}

private val BalanceStyle = TextStyle(fontSize = 46.sp, lineHeight = 50.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.03).em, fontFeatureSettings = "tnum")  // off the ladder on purpose: a hero figure

@Composable
private fun HowPointsWorkRow(onOpen: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).clickable(role = Role.Button, onClick = onOpen)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RowIcon(Res.drawable.lucide_coins, ground = EffyRoles.primaryMuted, tint = MaterialTheme.colorScheme.primary)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("How points work", style = MaterialTheme.typography.titleSmall)
            Text("Turn them on at checkout · any rest by card", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        EffyChevron()
    }
}

@Composable
private fun HowLine(icon: DrawableResource, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 2.dp).size(18.dp))
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun NoPointsYet() {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = EffySpacing.xl).padding(top = EffySpacing.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        RowIcon(Res.drawable.lucide_coins, size = 52.dp)
        Text(
            "No points yet. When Effy gives you some, each one shows here with its use-by date.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

/** The page before it reads: the band with only its label, then history rows. */
@Composable
private fun PointsSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading your points") {
        Column(Modifier.fillMaxSize()) {
            BalanceBand(null)
            repeat(4) { i ->
                if (i > 0) EffyHairline()
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        EffySkeletonText(type.titleSmall, Modifier.fillMaxWidth(), widthFraction = if (i % 2 == 0) 0.6f else 0.45f)
                        EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.3f)
                    }
                    EffySkeletonText(type.titleSmall, Modifier.width(48.dp))
                }
            }
        }
    }
}

@Composable
private fun LineRow(line: PointsLine) {
    val credit = line.points > 0
    val day = DeliveryWindowText.epochMillisOrNull(line.at)?.let { DeliveryWindowText.formatDay(DeliveryWindowText.melbourneDay(it)) } ?: ""
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // The server sends the words and the amount, not a kind: the icon says only which way the points went.
        RowIcon(if (credit) Res.drawable.lucide_coins else Res.drawable.lucide_shopping_basket)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(line.words, style = MaterialTheme.typography.titleSmall)
            Text(
                if (credit && line.usableUntil != null) "$day · use by ${DeliveryWindowText.formatDay(line.usableUntil)}" else day,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Text(
            (if (credit) "+" else "−") + formatPoints(kotlin.math.abs(line.points)),
            style = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum"),
            // A credit is good news - Effy green (the storefront's savings colour). A use is plain.
            color = if (credit) EffyRoles.brand else MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun RowIcon(
    icon: DrawableResource,
    size: Dp = 40.dp,
    ground: Color = EffySurface.tint,
    tint: Color = MaterialTheme.colorScheme.onSurface,
) {
    Box(Modifier.size(size).clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), contentDescription = null, tint = tint, modifier = Modifier.size(size / 2))
    }
}

/** "December 2026" - the month a line happened in, on Effy's clock. */
private fun monthOf(line: PointsLine): String {
    val day = DeliveryWindowText.epochMillisOrNull(line.at)?.let { DeliveryWindowText.melbourneDay(it) } ?: return ""
    return "${MONTHS[day.substring(5, 7).toInt() - 1]} ${day.substring(0, 4)}"
}

private val MONTHS = listOf(
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
)

/** "1,250" - grouped thousands, no locale API needed. */
internal fun formatPoints(n: Long): String = n.toString().reversed().chunked(3).joinToString(",").reversed()
