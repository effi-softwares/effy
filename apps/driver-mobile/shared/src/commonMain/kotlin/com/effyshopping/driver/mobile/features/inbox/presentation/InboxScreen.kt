package com.effyshopping.driver.mobile.features.inbox.presentation

import com.effyshopping.driver.mobile.core.presentation.DriverShape
import com.effyshopping.driver.mobile.core.presentation.DriverDivider
import com.effyshopping.driver.mobile.core.presentation.DriverGlyph
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.platform.localDateIso
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.core.presentation.dayText
import com.effyshopping.driver.mobile.core.presentation.isoToMillis
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.presentation.timeText
import com.effyshopping.driver.mobile.features.inbox.domain.InboxCategories
import com.effyshopping.driver.mobile.features.inbox.domain.InboxItem
import com.effyshopping.driver.mobile.features.inbox.domain.InboxRow
import com.effyshopping.driver.mobile.features.inbox.domain.InboxTab
import com.effyshopping.driver.mobile.features.inbox.domain.daysBetween
import com.effyshopping.driver.mobile.features.inbox.domain.groupByDay
import com.effyshopping.driver.mobile.core.presentation.DriverIconButton
import com.effyshopping.driver.mobile.resources.lucide_chevron_down
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.stateDescription
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_archive
import com.effyshopping.driver.mobile.resources.lucide_archive_restore
import com.effyshopping.driver.mobile.core.presentation.DriverChip
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.driver.mobile.resources.lucide_bell
import com.effyshopping.driver.mobile.resources.lucide_wifi_off
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter

/**
 * Notifications (110 US3, redesigned in 123): every notification about the driver's work, including ones that reached no
 * phone. Each run is ONE row - its newest word, with what was said before folded under it. Important ones stay on top
 * in ink until read. Chips: All, Unread, Work, From Effy, Archived (where a swipe brings a row back). Settings in the bar,
 * Mark all read under the chips. Tap to open the run (or Today) - or, with nowhere to go, the notification itself; swipe
 * to archive with Undo; pull to re-read. Opening it clears the bell on Today.
 */
@Composable
fun InboxScreen(
    state: InboxUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onTab: (InboxTab) -> Unit,
    onLoadMore: () -> Unit,
    onTap: (InboxItem) -> Unit,
    /** Recorded as read without going anywhere: one with nowhere to go opens on its own. */
    onRead: (InboxItem) -> Unit = {},
    /** Archive, or in Archived restore. */
    onSwiped: (InboxRow) -> Unit,
    onMarkAllRead: () -> Unit,
    onRefresh: suspend () -> Unit,
    onSettings: () -> Unit = {},
    /** A push tapped with nowhere else to go: shown here once the list has it, then [onOpenShown]. */
    openId: String? = null,
    onOpenShown: () -> Unit = {},
) {
    var detail by remember { mutableStateOf<InboxItem?>(null) }
    val now = remember(state.items, state.pinned) { nowEpochMillis() }
    val today = localDateIso(now)
    val dayOf: (String) -> String? = { iso -> isoToMillis(iso)?.let(::localDateIso) }

    fun tap(item: InboxItem) {
        if (item.leadsSomewhere) {
            onTap(item)
        } else {
            detail = item
            onRead(item)
        }
    }

    LaunchedEffect(openId, state.items, state.pinned) {
        val id = openId ?: return@LaunchedEffect
        if (state.loading) return@LaunchedEffect
        onOpenShown()
        (state.pinned + state.items).firstOrNull { it.id == id }?.let { tap(it) }
    }

    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(
            title = "Notifications",
            backLabel = "Today",
            onBack = onBack,
            actions = { DriverIconButton(Res.drawable.lucide_settings, "Notification settings", onSettings) },
        )
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            for (tab in InboxTab.entries) DriverChip(tab.label, selected = tab == state.tab, onClick = { onTab(tab) })
        }
        if (state.anyUnread && !state.archivedView) {
            Text(
                "Mark all read",
                style = MaterialTheme.typography.labelLarge,
                color = EffyRoles.link,
                modifier = Modifier.align(Alignment.End).heightIn(min = DriverSize.target).clickable(role = Role.Button, onClick = onMarkAllRead)
                    .padding(horizontal = 16.dp, vertical = 16.dp),
            )
        }
        when {
            state.loading -> DriverLoading(label = "Loading notifications") {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                    DriverSectionLabel("Today")
                    repeat(5) { RowSkeleton() }
                }
            }
            state.loadFailed -> DriverState(
                icon = Res.drawable.lucide_wifi_off,
                title = "We couldn't load your notifications",
                body = "Check your signal and try again.",
                actionLabel = "Try again",
                onAction = onRetry,
            )
            // Pull to refresh: a quiet re-read - what is shown stays until the answer comes. Empty pages pull too.
            else -> EffyPullToRefresh(onRefresh = onRefresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
                if (state.empty) {
                    WholePage {
                        DriverState(
                            icon = if (state.archivedView) Res.drawable.lucide_archive else Res.drawable.lucide_bell,
                            title = if (state.tab == InboxTab.ALL) "No notifications yet" else "Nothing here",
                            body = when (state.tab) {
                                InboxTab.ALL -> "When work is assigned or changed, it appears here as well as on your phone."
                                InboxTab.UNREAD -> "You've read everything."
                                InboxTab.ARCHIVED -> "Swipe a notification to the left to archive it."
                                else -> "Nothing of this kind yet."
                            },
                            actionLabel = if (state.tab != InboxTab.ALL) "Show all" else null,
                            onAction = if (state.tab != InboxTab.ALL) ({ onTab(InboxTab.ALL) }) else null,
                        )
                    }
                } else {
                    val list = rememberLazyListState()
                    LaunchedEffect(list, state.nextCursor) {
                        snapshotFlow { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
                            .distinctUntilChanged()
                            .filter { it >= list.layoutInfo.totalItemsCount - 4 }
                            .collect { onLoadMore() }
                    }
                    val groups = remember(state.items, today) { groupByDay(state.rows, today, dayOf) }
                    LazyColumn(state = list, modifier = Modifier.fillMaxSize()) {
                        items(state.pinned, key = { "p-${it.id}" }) { item ->
                            Swipe(InboxRow(item), state.archivedView, onSwiped) { ImportantRow(item, today, dayOf) { tap(item) } }
                        }
                        for (group in groups) {
                            item(key = "h-${group.heading}") { Label(group.heading) }
                            // A hairline between two messages of a day (outside the swipe, so it stays put).
                            itemsIndexed(group.rows, key = { _, it -> it.key }) { i, row ->
                                Column {
                                    if (i > 0) DriverDivider(Modifier.padding(horizontal = 16.dp))
                                    Swipe(row, state.archivedView, onSwiped) { InboxThreadRow(row, today, dayOf) { tap(row.lead) } }
                                }
                            }
                        }
                        item(key = "end") {
                            when {
                                state.loadingMore -> Column(Modifier.padding(16.dp)) { RowSkeleton() }
                                state.nextCursor == null -> Text(
                                    "That's everything from the last 90 days.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    detail?.let { item -> NotificationSheet(item, onClose = { detail = null }) }
}

/** A one-screen state (nothing here) in a list, so a pull reaches the refresh. */
@Composable
private fun WholePage(content: @Composable () -> Unit) {
    LazyColumn(Modifier.fillMaxSize()) { item { Box(Modifier.fillParentMaxSize()) { content() } } }
}

/** A notification with nowhere to go, on its own: what kind it is, when, its picture and its words in full. */
@Composable
private fun NotificationSheet(item: InboxItem, onClose: () -> Unit) {
    DriverSheet(title = item.title, onDismiss = onClose, glyph = DriverGlyph.Bell, beside = true) {
        val kick = listOfNotNull(
            if (item.isMessage) "From Effy" else InboxCategories.of(item.category)?.label,
            "Important".takeIf { item.important },
            isoToMillis(item.createdAt)?.let { "${dayText(localDateIso(it))}, ${timeText(item.createdAt)}" },
        ).joinToString(" · ")
        if (kick.isNotBlank()) Text(kick, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        item.imageUrl?.let { url ->
            AsyncImage(
                model = url,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(DriverShape.card),
            )
        }
        Text(item.body, style = MaterialTheme.typography.bodyLarge)
        DriverButton(label = "Done", onClick = onClose, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
    }
}

@Composable
private fun Label(text: String) {
    DriverSectionLabel(text, modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp))
}

/**
 * Swipe towards the start to archive the whole row (in Archived, to restore it), on a blue strip; screen readers get the
 * same as a named action.
 */
@Composable
private fun Swipe(row: InboxRow, archivedView: Boolean, onSwiped: (InboxRow) -> Unit, content: @Composable () -> Unit) {
    val label = if (archivedView) "Restore" else "Archive"
    val haptics = LocalHapticFeedback.current
    val state = rememberSwipeToDismissBoxState()
    LaunchedEffect(state.currentValue) {
        if (state.currentValue == SwipeToDismissBoxValue.EndToStart) {
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            onSwiped(row)
        }
    }
    SwipeToDismissBox(
        state = state,
        modifier = Modifier.semantics { customActions = listOf(CustomAccessibilityAction(label) { onSwiped(row); true }) },
        enableDismissFromStartToEnd = false,
        backgroundContent = {
            Row(
                Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary).padding(horizontal = 20.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DriverIcon(if (archivedView) Res.drawable.lucide_archive_restore else Res.drawable.lucide_archive, tint = MaterialTheme.colorScheme.onPrimary)
                Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.padding(start = 8.dp))
            }
        },
    ) { content() }
}

/** "2:51 pm" today and yesterday, "Fri" this week, "6 Nov" before (123 R6). */
private fun timeLabel(iso: String, today: String, dayOf: (String) -> String?): String {
    val day = dayOf(iso) ?: return ""
    val days = daysBetween(day, today) ?: return ""
    if (days <= 1) return timeText(iso)
    val words = dayText(day) // "Fri 6 Nov"
    return if (days <= 6) words.substringBefore(' ') else words.substringAfter(' ')
}

/** The kind's icon on its own tint - work blue, important rose, the rest quiet - with a dot while it is unread. */
@Composable
private fun Tile(item: InboxItem, unread: Boolean, important: Boolean = false) {
    val (ground, ink) = when {
        important -> EffyRoles.problemMuted to EffyRoles.problem
        item.category == "work" -> EffyRoles.primaryMuted to MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Box(Modifier.size(40.dp)) {
        Box(Modifier.fillMaxSize().clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
            DriverIcon(if (important) Res.drawable.lucide_circle_alert else InboxCategories.icon(item.category), tint = ink)
        }
        if (unread) {
            Box(
                Modifier.align(Alignment.TopEnd).offset(x = 2.dp, y = (-2).dp).size(13.dp).clip(CircleShape)
                    .background(MaterialTheme.colorScheme.background).padding(2.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
            )
        }
    }
}

@Composable
private fun Words(item: InboxItem, time: String, unread: Boolean, modifier: Modifier = Modifier) {
    Column(modifier) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                item.title, style = MaterialTheme.typography.titleMedium, fontWeight = if (unread) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).alignByBaseline(),
            )
            Text(time, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.alignByBaseline())
        }
        Text(item.body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun InboxThreadRow(row: InboxRow, today: String, dayOf: (String) -> String?, onClick: () -> Unit) {
    val item = row.lead
    val time = timeLabel(item.createdAt, today, dayOf)
    val unread = !row.read
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button, onClick = onClick)
                .heightIn(min = 64.dp)
                .padding(horizontal = 16.dp, vertical = 16.dp)
                .semantics(mergeDescendants = true) {
                    contentDescription = listOfNotNull(if (unread) "Unread" else null, item.title, item.body, time).joinToString(". ")
                },
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Tile(item, unread)
            Words(item, time, unread, Modifier.weight(1f))
        }
        if (row.earlier.isNotEmpty()) Earlier(row, today, dayOf)
    }
}

/** "2 earlier updates": unfolds what was said before about this run, without opening it. */
@Composable
private fun Earlier(row: InboxRow, today: String, dayOf: (String) -> String?) {
    var unfolded by rememberSaveable(row.key) { mutableStateOf(false) }
    val n = row.earlier.size
    Column(Modifier.fillMaxWidth().padding(start = 68.dp, end = 16.dp)) {
        Row(
            Modifier.offset(y = (-8).dp).heightIn(min = DriverSize.target).clickable(role = Role.Button) { unfolded = !unfolded }
                .semantics { stateDescription = if (unfolded) "shown" else "hidden" },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(if (n == 1) "1 earlier update" else "$n earlier updates", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            DriverIcon(Res.drawable.lucide_chevron_down, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.rotate(if (unfolded) 180f else 0f))
        }
        AnimatedVisibility(unfolded) {
            Column(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
                for (e in row.earlier) {
                    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape))
                        Text(e.title, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                        Text(timeLabel(e.createdAt, today, dayOf), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

/** Important and still pinned: on a quiet ground, its icon in ink, until read or its time ends. */
@Composable
private fun ImportantRow(item: InboxItem, today: String, dayOf: (String) -> String?, onClick: () -> Unit) {
    val time = timeLabel(item.createdAt, today, dayOf)
    Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(horizontal = 16.dp, vertical = 8.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(DriverShape.card)
                .background(MaterialTheme.colorScheme.surfaceVariant)
                .clickable(role = Role.Button, onClick = onClick)
                .padding(16.dp)
                .semantics(mergeDescendants = true) { contentDescription = "Important. ${item.title}. ${item.body}. $time" },
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Tile(item, unread = false, important = true)
            Words(item, time, unread = true, modifier = Modifier.weight(1f))
        }
    }
}

@Composable
private fun RowSkeleton() {
    Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.Top) {
        DriverSkeleton(Modifier.size(40.dp), height = 40.dp)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            DriverSkeletonText(MaterialTheme.typography.titleMedium, widthFraction = 0.5f)
            DriverSkeletonText(MaterialTheme.typography.bodyMedium, widthFraction = 0.9f)
        }
    }
}
