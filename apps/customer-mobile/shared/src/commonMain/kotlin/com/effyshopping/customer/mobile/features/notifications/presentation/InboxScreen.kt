package com.effyshopping.customer.mobile.features.notifications.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.stateDescription
import com.effyshopping.customer.mobile.core.presentation.EffyIconButton
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffyTab
import com.effyshopping.customer.mobile.core.presentation.EffyTabs
import com.effyshopping.customer.mobile.features.notifications.domain.InboxRow
import com.effyshopping.customer.mobile.resources.lucide_check_check
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.resources.lucide_circle_alert
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.platform.rememberSetAppBadge
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffySwipeRow
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.features.notifications.domain.InboxCategories
import com.effyshopping.customer.mobile.features.notifications.offers.MarketingStop
import com.effyshopping.customer.mobile.features.notifications.domain.InboxFilter
import com.effyshopping.customer.mobile.features.notifications.domain.InboxGrouping
import com.effyshopping.customer.mobile.features.notifications.domain.InboxItem
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_bell
import com.effyshopping.customer.mobile.resources.lucide_settings
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.live.LiveKind
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.painterResource

/**
 * Notifications (110 US1, redesigned in 123): everything Effy told the shopper, newest first, under its day on Effy's
 * clock, important ones set apart on top. Everything about one order is ONE row, with the earlier words folded under it.
 * Mark all read and settings are icons in the header; plain tabs filter a longer inbox. Tap to open what it is about
 * (and it is read); swipe to archive, with Undo. Opening it clears the bell. Live: nothing is re-read on a timer.
 *
 * [onOpen] routes an item's destination through the shell's push router; an item this build cannot open shows its
 * detail sheet instead (FR-013). No centred dialog, no drop-down (customer app rule).
 */
@Composable
fun InboxScreen(container: AppContainer, snackbar: SnackbarHostState, onOpen: (InboxItem) -> Unit, onSettings: () -> Unit = {}) {
    val setAppBadge = rememberSetAppBadge()
    val vm = viewModel {
        InboxViewModel(
            inbox = container.inbox,
            liveChanges = container.live.changes(LiveKind.INBOX),
            onCount = container.inboxBadge::set,
            track = container.analyticsDriver::capture,
            clearAppBadge = { setAppBadge(0) },
        )
    }
    val state by vm.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<InboxItem?>(null) }
    val now = remember(state.items, state.pinned) { kotlin.time.Clock.System.now().toEpochMilliseconds() }

    val marketingStop = remember { MarketingStop(container.notificationPreferences, container.analyticsDriver::capture) }

    fun tap(item: InboxItem) {
        vm.opened(item)
        // 111 FR-024: an offer or news item opens its detail first, where it can be stopped; so does a message from
        // Effy (112), whose words and picture are the point.
        if (item.opensDetail) detail = item else onOpen(item)
    }

    fun stopMarketing(item: InboxItem) {
        detail = null
        scope.launch {
            if (!marketingStop.stop(item.category)) {
                snackbar.showSnackbar("We couldn't change that. Try again in Notification settings.")
                return@launch
            }
            val result = snackbar.showSnackbar(MarketingStop.stopped(item.category), actionLabel = "Undo", duration = SnackbarDuration.Short)
            if (result == SnackbarResult.ActionPerformed) marketingStop.undo(item.category)
        }
    }

    fun archive(row: InboxRow) {
        val archived = vm.archive(row) ?: return
        scope.launch {
            val result = snackbar.showSnackbar("Notification archived", actionLabel = "Undo", duration = SnackbarDuration.Short)
            if (result == SnackbarResult.ActionPerformed) vm.undo(archived)
        }
    }

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(
            title = "Notifications",
            actions = {
                if (state.anyUnread) EffyIconButton(Res.drawable.lucide_check_check, contentDescription = "Mark all read", onClick = vm::markAllRead)
                EffyIconButton(Res.drawable.lucide_settings, contentDescription = "Notification settings", onClick = onSettings)
            },
        )
        if (state.showTabs) {
            EffyTabs(
                listOf(
                    EffyTab("All", selected = !state.filtered) { vm.selectFilter(InboxFilter.ALL) },
                    EffyTab("Unread", selected = state.filter == InboxFilter.UNREAD, marked = state.anyUnread) { vm.selectFilter(InboxFilter.UNREAD) },
                ) + state.chips.map { chip -> EffyTab(chip.label, selected = state.category == chip.key) { vm.selectCategory(chip.key) } },
            )
        }
        when {
            state.loading -> InboxSkeleton()
            state.loadFailed -> EffyErrorState(title = "We couldn't load your notifications", onRetry = vm::load)
            state.empty && state.filtered -> EffyEmptyState(
                title = "Nothing here",
                body = if (state.filter == InboxFilter.UNREAD) "You've read everything." else "No notifications of this kind yet.",
                icon = Res.drawable.lucide_bell,
                actionLabel = "Show all",
                onAction = { vm.selectFilter(InboxFilter.ALL) },
                modifier = Modifier.weight(1f),
            )
            state.empty -> EffyEmptyState(
                title = "You're all caught up",
                body = "When there's news about an order or your points, we'll tell you here and on your phone.",
                icon = Res.drawable.lucide_bell,
                modifier = Modifier.weight(1f),
            )
            else -> {
                val list = rememberLazyListState()
                LaunchedEffect(list, state.nextCursor) {
                    snapshotFlow { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
                        .distinctUntilChanged()
                        .filter { it >= list.layoutInfo.totalItemsCount - 4 }
                        .collect { vm.loadMore() }
                }
                val groups = remember(state.items, now) { InboxGrouping.group(state.rows, now) }
                // The Account pages' style (2026-12-01): captioned sections - what is important first, then each day - and a
                // hairline between two rows, none above the first or below the last.
                LazyColumn(state = list, modifier = Modifier.weight(1f).fillMaxWidth()) {
                    if (state.pinned.isNotEmpty()) {
                        item(key = "h-important") { DayHeading("Important") }
                        itemsIndexed(state.pinned, key = { _, it -> "p-${it.id}" }) { i, item ->
                            Ruled(i) { EffySwipeRow(onSwiped = { archive(InboxRow(item)) }) { ImportantRow(item, now, onClick = { tap(item) }) } }
                        }
                    }
                    for (group in groups) {
                        item(key = "h-${group.heading}") { DayHeading(group.heading) }
                        itemsIndexed(group.rows, key = { _, it -> it.key }) { i, row ->
                            Ruled(i) { EffySwipeRow(onSwiped = { archive(row) }) { InboxThreadRow(row, now, onClick = { tap(row.lead) }) } }
                        }
                    }
                    item(key = "end") {
                        when {
                            state.loadingMore -> Column(Modifier.padding(EffySpacing.lg)) { RowSkeleton() }
                            state.nextCursor == null -> Text(
                                "That's everything from the last 6 months.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().padding(EffySpacing.lg),
                            )
                        }
                    }
                }
            }
        }
    }

    detail?.let { item ->
        val marketing = MarketingStop.isMarketing(item.category)
        val goes = item.destination != null && (marketing || item.isMessage)
        EffySheet(
            title = null,
            onDismiss = { detail = null },
            // Somewhere to go: that is the main button and Close the second. Nowhere: Done is the one button.
            primaryLabel = if (goes) (if (item.category == "offers") "See offer" else "Open") else "Done",
            onPrimary = if (goes) ({ detail = null; onOpen(item) }) else ({ detail = null }),
            cancelLabel = if (goes) "Close" else null,
        ) {
            item.imageUrl?.let { url ->
                ProductImage(
                    url,
                    item.title,
                    modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(MaterialTheme.shapes.medium),
                )
            }
            Column {
                val kick = listOfNotNull(InboxCategories.of(item.category)?.label, item.endsLabel).joinToString(" · ")
                if (kick.isNotBlank()) Text(kick, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(item.title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
            }
            Text(item.body, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (marketing) {
                EffyTextLink(MarketingStop.label(item.category), onClick = { stopMarketing(item) })
            }
        }
    }
}

/** A section's caption ("Important", "Today", "Earlier"), as every group under Account is captioned. */
@Composable
private fun DayHeading(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.lg, bottom = EffySpacing.xs)
            .semantics { heading() },
    )
}

/** A row with the hairline that separates it from the one before it in its section ([index] 0 has none). */
@Composable
private fun Ruled(index: Int, row: @Composable () -> Unit) {
    Column {
        if (index > 0) EffyHairline()
        row()
    }
}

/** The kind's icon in a quiet circle - or the message's own picture - with a mark on its corner while it is unread. */
@Composable
private fun RowTile(item: InboxItem, unread: Boolean, important: Boolean = false) {
    val ground = if (important) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.surfaceVariant
    Box(Modifier.size(40.dp)) {
        val picture = item.imageUrl
        if (picture != null) {
            ProductImage(picture, item.title, modifier = Modifier.fillMaxSize().clip(MaterialTheme.shapes.medium))
        } else {
            Box(Modifier.fillMaxSize().clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
                Icon(
                    painterResource(if (important) Res.drawable.lucide_circle_alert else InboxCategories.icon(item.category)),
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                    tint = if (important) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (unread) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 2.dp, y = (-2).dp)
                    .size(12.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.background)
                    .padding(2.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary),
            )
        }
    }
}

/** Title with its time on the same line, up to two lines of words, and the order or the end. */
@Composable
private fun RowWords(item: InboxItem, time: String, unread: Boolean, modifier: Modifier = Modifier) {
    Column(modifier) {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            Text(
                item.title,
                style = MaterialTheme.typography.bodyLarge.copy(fontWeight = if (unread) FontWeight.SemiBold else FontWeight.Medium),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).alignByBaseline(),
            )
            Text(time, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.alignByBaseline())
        }
        Text(
            item.body,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        metaOf(item)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

private fun metaOf(item: InboxItem): String? =
    listOfNotNull(item.orderNumber?.let { "Order $it" }, item.endsLabel).joinToString(" · ").ifBlank { null }

private fun spoken(item: InboxItem, time: String, unread: Boolean): String =
    listOfNotNull(if (unread) "Unread" else null, item.title, item.body, metaOf(item), time.ifBlank { null }).joinToString(". ")

@Composable
private fun InboxThreadRow(row: InboxRow, now: Long, onClick: () -> Unit) {
    val item = row.lead
    val time = InboxGrouping.timeLabel(item, now)
    val unread = !row.read
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button, onClick = onClick)
                .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)
                .semantics(mergeDescendants = true) { contentDescription = spoken(item, time, unread) },
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            RowTile(item, unread)
            RowWords(item, time, unread, Modifier.weight(1f))
        }
        if (row.earlier.isNotEmpty()) EarlierUpdates(row, now)
    }
}

/** "2 earlier updates": unfolds what was said before, newest first, without opening the order. */
@Composable
private fun EarlierUpdates(row: InboxRow, now: Long) {
    var unfolded by rememberSaveable(row.key) { mutableStateOf(false) }
    val n = row.earlier.size
    Column(Modifier.fillMaxWidth().padding(start = EffySpacing.lg + 40.dp + EffySpacing.md, end = EffySpacing.lg)) {
        Row(
            modifier = Modifier
                .offset(y = (-8).dp)
                .heightIn(min = EffySize.target)
                .clickable(role = Role.Button) { unfolded = !unfolded }
                .semantics { stateDescription = if (unfolded) "shown" else "hidden" },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs),
        ) {
            Text(
                if (n == 1) "1 earlier update" else "$n earlier updates",
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Icon(
                painterResource(Res.drawable.lucide_chevron_down),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(16.dp).rotate(if (unfolded) 180f else 0f),
            )
        }
        AnimatedVisibility(unfolded) {
            Column(Modifier.fillMaxWidth().padding(bottom = EffySpacing.md)) {
                for (earlier in row.earlier) {
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(8.dp).border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape))
                        Text(
                            earlier.title,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            InboxGrouping.timeLabel(earlier, now),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

/**
 * An important item still pinned, until it is read or its time ends: in its own section at the top, its icon in ink - set
 * apart by where it is and how it is marked, not by a box.
 */
@Composable
private fun ImportantRow(item: InboxItem, now: Long, onClick: () -> Unit) {
    val time = InboxGrouping.timeLabel(item, now)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.background)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)
            .semantics(mergeDescendants = true) { contentDescription = "Important. ${spoken(item, time, !item.read)}" },
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        RowTile(item, unread = false, important = true)
        RowWords(item, time, unread = true, modifier = Modifier.weight(1f))
    }
}

/** The inbox's own shape while it loads: a heading and rows with an icon, a title and two lines (skeleton rule). */
@Composable
private fun InboxSkeleton() {
    Column(Modifier.fillMaxWidth()) {
        DayHeading("Today")
        repeat(6) { i -> Ruled(i) { Column(Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)) { RowSkeleton() } } }
    }
}

@Composable
private fun RowSkeleton() {
    Row(verticalAlignment = Alignment.Top) {
        EffySkeletonBlock(Modifier.size(40.dp), radius = 20.dp)
        Column(Modifier.weight(1f).padding(start = EffySpacing.md)) {
            EffySkeletonText(MaterialTheme.typography.bodyLarge, widthFraction = 0.5f)
            EffySkeletonText(MaterialTheme.typography.bodyMedium, widthFraction = 0.9f)
            Spacer(Modifier.size(2.dp))
            EffySkeletonText(MaterialTheme.typography.bodySmall, widthFraction = 0.25f)
        }
    }
}
