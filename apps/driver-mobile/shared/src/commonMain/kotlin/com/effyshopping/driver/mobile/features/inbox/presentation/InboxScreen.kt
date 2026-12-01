package com.effyshopping.driver.mobile.features.inbox.presentation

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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import com.effyshopping.driver.mobile.resources.lucide_check_check
import com.effyshopping.driver.mobile.resources.lucide_chevron_down
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.stateDescription
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_archive
import com.effyshopping.driver.mobile.resources.lucide_bell
import com.effyshopping.driver.mobile.resources.lucide_wifi_off
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter

/**
 * Notifications (110 US3, redesigned in 123): every notification about the driver's work, including ones that reached no
 * phone. Each run is ONE row - its newest word, with what was said before folded under it. Important ones stay on top
 * in ink until read. Tabs: All, Unread, Work, From Effy. Mark all read and settings are icons in the bar. Tap to open
 * the run (or Today), swipe to archive with Undo. Opening it clears the bell on Today.
 */
@Composable
fun InboxScreen(
    state: InboxUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onTab: (InboxTab) -> Unit,
    onLoadMore: () -> Unit,
    onTap: (InboxItem) -> Unit,
    /** Recorded as read without going anywhere: a message opens its sheet first (112). */
    onRead: (InboxItem) -> Unit = {},
    onArchive: (InboxRow) -> Unit,
    onMarkAllRead: () -> Unit,
    onSettings: () -> Unit = {},
) {
    var detail by remember { mutableStateOf<InboxItem?>(null) }
    val now = remember(state.items, state.pinned) { nowEpochMillis() }
    val today = localDateIso(now)
    val dayOf: (String) -> String? = { iso -> isoToMillis(iso)?.let(::localDateIso) }

    fun tap(item: InboxItem) {
        if (item.opensDetail) {
            detail = item
            onRead(item)
        } else {
            onTap(item)
        }
    }

    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(
            title = "Notifications",
            backLabel = "Today",
            onBack = onBack,
            actions = {
                if (state.anyUnread) DriverIconButton(Res.drawable.lucide_check_check, "Mark all read", onMarkAllRead)
                DriverIconButton(Res.drawable.lucide_settings, "Notification settings", onSettings)
            },
        )
        if (state.showTabs) Tabs(state.tab, state.anyUnread, onTab)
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
            state.empty -> DriverState(
                icon = Res.drawable.lucide_bell,
                title = if (state.tab == InboxTab.ALL) "No notifications yet" else "Nothing here",
                body = when (state.tab) {
                    InboxTab.ALL -> "When work is assigned or changed, it appears here as well as on your phone."
                    InboxTab.UNREAD -> "You've read everything."
                    else -> "Nothing of this kind yet."
                },
                actionLabel = if (state.tab != InboxTab.ALL) "Show all" else null,
                onAction = if (state.tab != InboxTab.ALL) ({ onTab(InboxTab.ALL) }) else null,
            )
            else -> {
                val list = rememberLazyListState()
                LaunchedEffect(list, state.nextCursor) {
                    snapshotFlow { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
                        .distinctUntilChanged()
                        .filter { it >= list.layoutInfo.totalItemsCount - 4 }
                        .collect { onLoadMore() }
                }
                val groups = remember(state.items, today) { groupByDay(state.rows, today, dayOf) }
                LazyColumn(state = list, modifier = Modifier.weight(1f).fillMaxWidth()) {
                    items(state.pinned, key = { "p-${it.id}" }) { item ->
                        Swipe(InboxRow(item), onArchive) { ImportantRow(item, today, dayOf) { tap(item) } }
                    }
                    for (group in groups) {
                        item(key = "h-${group.heading}") { Label(group.heading) }
                        // A hairline between two messages of a day (outside the swipe, so it stays put).
                        itemsIndexed(group.rows, key = { _, it -> it.key }) { i, row ->
                            Column {
                                if (i > 0) DriverDivider(Modifier.padding(horizontal = 16.dp))
                                Swipe(row, onArchive) { InboxThreadRow(row, today, dayOf) { tap(row.lead) } }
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

    detail?.let { item ->
        DriverSheet(title = item.title, onDismiss = { detail = null }, glyph = DriverGlyph.Bell, beside = true) {
            item.imageUrl?.let { url ->
                AsyncImage(
                    model = url,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(8.dp)),
                )
            }
            Text(item.body, style = MaterialTheme.typography.bodyLarge)
            if (item.isMessage && item.destination != null) {
                DriverButton(label = "Open", onClick = { detail = null; onTap(item) }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
            }
        }
    }
}

@Composable
private fun Label(text: String) {
    DriverSectionLabel(text, modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp))
}

/** Plain tabs on a hairline; the chosen one in ink with a line under it. Unread carries a dot while anything is. */
@Composable
private fun Tabs(selected: InboxTab, anyUnread: Boolean, onTab: (InboxTab) -> Unit) {
    val ink = MaterialTheme.colorScheme.onSurface
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp).selectableGroup()) {
            for (tab in InboxTab.entries) {
                val on = tab == selected
                val marked = tab == InboxTab.UNREAD && anyUnread
                Column(
                    Modifier
                        .heightIn(min = DriverSize.target)
                        .selectable(selected = on, role = Role.Tab, onClick = { onTab(tab) })
                        .padding(horizontal = 10.dp)
                        .then(if (marked) Modifier.semantics { stateDescription = "has new" } else Modifier),
                ) {
                    Row(Modifier.heightIn(min = DriverSize.target - 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(tab.label, fontSize = 16.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal, color = if (on) ink else MaterialTheme.colorScheme.onSurfaceVariant)
                        if (marked) Box(Modifier.size(7.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                    }
                    Box(Modifier.align(Alignment.CenterHorizontally).fillMaxWidth().height(2.dp).background(if (on) ink else Color.Transparent))
                }
            }
        }
        DriverDivider()
    }
}

/** Swipe towards the start to archive the whole row; screen readers get the same as a named action. */
@Composable
private fun Swipe(row: InboxRow, onArchive: (InboxRow) -> Unit, content: @Composable () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val state = rememberSwipeToDismissBoxState()
    LaunchedEffect(state.currentValue) {
        if (state.currentValue == SwipeToDismissBoxValue.EndToStart) {
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            onArchive(row)
        }
    }
    SwipeToDismissBox(
        state = state,
        modifier = Modifier.semantics { customActions = listOf(CustomAccessibilityAction("Archive") { onArchive(row); true }) },
        enableDismissFromStartToEnd = false,
        backgroundContent = {
            Row(
                Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 20.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DriverIcon(Res.drawable.lucide_archive, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Archive", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 8.dp))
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

@Composable
private fun Tile(item: InboxItem, unread: Boolean, important: Boolean = false) {
    Box(Modifier.size(40.dp)) {
        Box(
            Modifier.fillMaxSize().clip(CircleShape).background(if (important) EffyRoles.problemMuted else MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            DriverIcon(
                if (important) Res.drawable.lucide_circle_alert else InboxCategories.icon(item.category),
                tint = if (important) EffyRoles.problem else MaterialTheme.colorScheme.onSurfaceVariant,
            )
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
                item.title, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = if (unread) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).alignByBaseline(),
            )
            Text(time, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.alignByBaseline())
        }
        Text(item.body, fontSize = 15.sp, lineHeight = 20.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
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
                .padding(horizontal = 16.dp, vertical = 14.dp)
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
            Text(if (n == 1) "1 earlier update" else "$n earlier updates", fontSize = 14.sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            DriverIcon(Res.drawable.lucide_chevron_down, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.rotate(if (unfolded) 180f else 0f))
        }
        AnimatedVisibility(unfolded) {
            Column(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
                for (e in row.earlier) {
                    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape))
                        Text(e.title, fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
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
    Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(horizontal = 16.dp, vertical = 6.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant)
                .clickable(role = Role.Button, onClick = onClick)
                .padding(14.dp)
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
