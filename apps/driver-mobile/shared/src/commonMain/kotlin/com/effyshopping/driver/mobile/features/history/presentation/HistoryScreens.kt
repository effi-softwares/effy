package com.effyshopping.driver.mobile.features.history.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverDetailRow
import com.effyshopping.driver.mobile.core.presentation.DriverDetailSkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverGroup
import com.effyshopping.driver.mobile.core.presentation.DriverHistorySkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverLargeTitleBar
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverRows
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.core.presentation.DriverStopRow
import com.effyshopping.driver.mobile.core.presentation.LocalBarRoom
import com.effyshopping.driver.mobile.core.presentation.dayText
import com.effyshopping.driver.mobile.core.presentation.timeText
import com.effyshopping.driver.mobile.features.route.domain.DropOutcome
import com.effyshopping.driver.mobile.features.route.domain.HistoryStop
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.RouteSummary
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.presentation.minutesWords
import com.effyshopping.driver.mobile.features.route.presentation.words
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_history
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_warehouse
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh

/** History (canvas `History`): the routes the driver drove, by day. Counts only, never money. */
@Composable
fun HistoryScreen(
    state: HistoryUiState,
    onOpenRoute: (routeId: String, title: String) -> Unit,
    onRefresh: () -> Unit,
    onPull: suspend () -> Unit,
    onLoadMore: () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        DriverLargeTitleBar("History")
        EffyPullToRefresh(onRefresh = onPull, modifier = Modifier.weight(1f).fillMaxWidth()) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 8.dp + LocalBarRoom.current),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val days = state.days
                when {
                    days == null && state.isLoading -> Column(Modifier.padding(horizontal = DriverSize.gutter)) { DriverHistorySkeleton() }
                    days == null -> Column(Modifier.padding(horizontal = DriverSize.gutter)) {
                        DriverState(
                            Res.drawable.lucide_circle_alert, "Your history didn't load", state.message ?: "That's on us. Check your signal and try again.",
                            actionLabel = "Try again", onAction = onRefresh,
                        )
                    }
                    days.isEmpty() -> Column(Modifier.padding(horizontal = DriverSize.gutter)) {
                        DriverState(Res.drawable.lucide_history, "Nothing finished yet", "Routes you finish show here.")
                    }
                    else -> {
                        days.forEach { day ->
                            Column {
                                DriverListLabel(dayText(day.dateIso))
                                DriverRows(inset = DriverSize.gutter) {
                                    day.routes.forEach { r ->
                                        val title = routeTitle(r)
                                        DriverListRow(title, Res.drawable.lucide_truck, meta = summaryWords(r), onClick = { onOpenRoute(r.routeId, title) })
                                    }
                                }
                            }
                        }
                        if (state.nextBefore != null) {
                            DriverButton(
                                "Show earlier days", onClick = onLoadMore, style = DriverButtonStyle.Ghost, loading = state.loadingMore,
                                modifier = Modifier.fillMaxWidth().padding(horizontal = DriverSize.gutter),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** One route as it ended: its figures, then every stop - delivered, not delivered, or taken off. */
@Composable
fun HistoryDetailScreen(state: HistoryUiState, title: String, onBack: () -> Unit, onRetry: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(title, backLabel = "History", onBack = onBack)
        val detail = state.detail
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            when {
                detail == null && state.detailLoading -> Column(Modifier.padding(horizontal = DriverSize.gutter)) { DriverDetailSkeleton("Stops", label = "Loading the route") }
                detail == null -> Column(Modifier.padding(horizontal = DriverSize.gutter)) {
                    DriverState(Res.drawable.lucide_circle_alert, "This route didn't load", state.detailMessage ?: "That's on us. Check your signal and try again.", actionLabel = "Try again", onAction = onRetry)
                }
                else -> {
                    Column(Modifier.padding(horizontal = DriverSize.gutter)) {
                        DriverGroup {
                            DriverDetailRow("Day", dayText(detail.route.dateIso))
                            DriverDetailRow("Delivered", "${detail.route.delivered}")
                            if (detail.route.failed > 0) DriverDetailRow("Not delivered", "${detail.route.failed}")
                            if (detail.route.removed > 0) DriverDetailRow("Taken off", "${detail.route.removed}")
                            DriverDetailRow("Length", "${(detail.route.lengthKm * 10).toLong() / 10.0} km · ${minutesWords(detail.route.minutes)}")
                        }
                    }
                    Column {
                        DriverListLabel("Stops")
                        detail.stops.forEachIndexed { i, s ->
                            DriverStopRow(
                                number = null, title = stopTitle(s), meta = stopWords(s), last = i == detail.stops.lastIndex,
                                done = s.state == StopState.DONE,
                                icon = if (s.kind == StopKind.DROP) null else Res.drawable.lucide_warehouse,
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun routeTitle(r: RouteSummary): String = "Route" + (r.runTime?.let { " · run $it" } ?: "")

private fun summaryWords(r: RouteSummary): String = listOfNotNull(
    "${r.delivered} delivered",
    "${r.failed} not delivered".takeIf { r.failed > 0 },
    "${(r.lengthKm * 10).toLong() / 10.0} km",
    "ended early".takeIf { r.status == "ended" },
).joinToString(" · ")

private fun stopTitle(s: HistoryStop): String = when (s.kind) {
    StopKind.PICKUP -> "Pickup · ${s.place}"
    StopKind.RETURN -> "Return · ${s.place}"
    StopKind.DROP -> listOfNotNull(s.orderNumber, s.place).joinToString(" · ")
}

private fun stopWords(s: HistoryStop): String = when (s.state) {
    StopState.REMOVED -> "Taken off the route"
    else -> when (val o = s.outcome) {
        is DropOutcome.Delivered -> listOfNotNull("Delivered", timeText(o.atIso), o.method?.let { methodWords(it) }).joinToString(" · ")
        is DropOutcome.Failed -> listOfNotNull("Not delivered", timeText(o.atIso), o.reason?.words()?.lowercase()).joinToString(" · ")
        null -> listOfNotNull(if (s.state == StopState.DONE) "Done" else "Not done", s.finishedAtIso?.let { timeText(it) }).joinToString(" · ")
    }
}

private fun methodWords(m: ProofMethod): String = when (m) {
    ProofMethod.PHOTO -> "photo"
    ProofMethod.SIGNATURE -> "signature"
    ProofMethod.CONTACTLESS -> "left safely"
}
