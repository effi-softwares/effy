package com.effyshopping.customer.mobile.features.points.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.core.presentation.EffyPageHeroTitle
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.effyshopping.customer.mobile.resources.lucide_coins
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.PaddingValues
import com.effyshopping.customer.mobile.resources.lucide_info
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.core.presentation.money
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyNumberRoll
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryWindowText
import com.effyshopping.customer.mobile.features.points.domain.PointsLine
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.live.LiveKind

/**
 * Effy points - the balance and every change to it.
 *
 * The storefront identity permits cards (constitution v3.3.0): the balance is a card, the
 * history stays a list of rows.
 */
@Composable
fun PointsScreen(container: AppContainer, onBack: () -> Unit) {
    val vm = viewModel { PointsViewModel(container.getPoints, container.getOlderPoints, container.live.changes(LiveKind.POINTS)) }
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { container.analyticsDriver.capture(AnalyticsEvent.PointsViewed) }

    // The Account pages' style (2026-12-01): the balance is the page's hero, the history rows on the ground beneath it.
    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Effy points")
        val balance = state.balance
        when {
            state.loading -> PointsSkeleton()
            state.loadFailed || balance == null -> EffyErrorState(
                title = "We couldn't load your points",
                onRetry = vm::load,
            )
            else -> EffyPullToRefresh(onRefresh = { vm.load() }, modifier = Modifier.fillMaxSize()) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.s, bottom = EffySpacing.xl),
                ) {
                    item(key = "balance") {
                        EffyPageHero(
                            icon = Res.drawable.lucide_coins,
                            iconTint = MaterialTheme.colorScheme.primary,
                            body = "Worth ${money(balance.valueAmount, "AUD")} to spend",
                            detail = balance.nextExpiry?.let { "${formatPoints(it.points)} can be used until ${DeliveryWindowText.formatDay(it.date)}" },
                        ) {
                            EffyNumberRoll(
                                "${formatPoints(balance.points)} points",
                                style = EffyPageHeroTitle.copy(fontFeatureSettings = "tnum"),
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.semantics { heading() },
                            )
                        }
                    }
                    item(key = "about") { EffyNote(ABOUT_POINTS, Modifier.padding(top = EffySpacing.xl), icon = Res.drawable.lucide_info) }
                    if (state.lines.isEmpty()) {
                        item(key = "empty") {
                            Text(
                                "You don't have any points yet. If Effy gives you points, they'll show up here.",
                                style = MaterialTheme.typography.bodyLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = EffySpacing.xl),
                            )
                        }
                    } else {
                        item(key = "history") { HistoryCaption() }
                        itemsIndexed(state.lines, key = { _, it -> it.id }) { i, line ->
                            Column(Modifier.animateItem()) {
                                if (i > 0) EffyHairline(inset = false)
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
                                    modifier = Modifier.padding(top = EffySpacing.md),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/** What points are, said once, under the balance. */
private const val ABOUT_POINTS = "Points are credit from Effy. Use them on anything at checkout, delivery included. They have no cash value."

/** The caption over the history, as every group under Account is captioned. */
@Composable
private fun HistoryCaption() {
    Text(
        "History",
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = EffySpacing.xl, bottom = EffySpacing.xs),
    )
}

/** The page before it reads, drawn from the same parts: the hero's glyph and bones for its words, the note, history rows. */
@Composable
private fun PointsSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading your points") {
        Column(Modifier.fillMaxSize().padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s)) {
            EffyPageHero(icon = Res.drawable.lucide_coins, iconTint = MaterialTheme.colorScheme.primary) {
                EffySkeletonText(EffyPageHeroTitle, Modifier.fillMaxWidth(), widthFraction = 0.5f)
                EffySkeletonText(type.bodyLarge, Modifier.fillMaxWidth(), widthFraction = 0.35f)
            }
            EffyNote(ABOUT_POINTS, Modifier.padding(top = EffySpacing.xl), icon = Res.drawable.lucide_info)
            HistoryCaption()
            repeat(4) { i ->
                if (i > 0) EffyHairline(inset = false)
                Row(
                    Modifier.fillMaxWidth().heightIn(min = EffySize.row).padding(vertical = EffySpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        EffySkeletonText(type.bodyLarge, Modifier.fillMaxWidth(), widthFraction = if (i % 2 == 0) 0.6f else 0.45f)
                        EffySkeletonText(type.bodySmall, Modifier.fillMaxWidth(), widthFraction = 0.3f)
                    }
                    EffySkeletonText(type.bodyLarge, Modifier.width(48.dp))
                }
            }
        }
    }
}

@Composable
private fun LineRow(line: PointsLine) {
    val credit = line.points > 0
    val day = DeliveryWindowText.epochMillisOrNull(line.at)?.let { DeliveryWindowText.formatDay(DeliveryWindowText.melbourneDay(it)) } ?: ""
    Row(Modifier.fillMaxWidth().heightIn(min = EffySize.row).padding(vertical = EffySpacing.md), horizontalArrangement = Arrangement.spacedBy(EffySpacing.md), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(line.words, style = MaterialTheme.typography.bodyLarge)
            Text(
                if (credit && line.usableUntil != null) "$day · use by ${DeliveryWindowText.formatDay(line.usableUntil)}" else day,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Text(
            (if (credit) "+" else "−") + formatPoints(kotlin.math.abs(line.points)),
            style = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum"),
            fontWeight = FontWeight.SemiBold,
            // A credit is good news - Effy green (the storefront's savings colour). A use is plain.
            color = if (credit) EffyRoles.brand else MaterialTheme.colorScheme.onSurface,
        )
    }
}

/** "1,250" - grouped thousands, no locale API needed. */
internal fun formatPoints(n: Long): String = n.toString().reversed().chunked(3).joinToString(",").reversed()
