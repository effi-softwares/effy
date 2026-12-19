package com.effyshopping.driver.mobile.features.route.presentation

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
import com.effyshopping.driver.mobile.core.presentation.DriverActionBar
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverProgress
import com.effyshopping.driver.mobile.core.presentation.DriverRunSkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.core.presentation.DriverStopRow
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_navigation
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_warehouse
import com.effyshopping.driver.mobile.resources.lucide_x

/**
 * The route (135): pickups, then drops in the order the driver goes, then any return stops - each numbered within its kind,
 * with what is done ticked. Re-read when the driver's work changes (a drop moved, the route ended), never on a timer.
 */
@Composable
fun RouteScreen(
    state: RouteUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onOpenStop: (stopId: String, scan: Boolean) -> Unit,
) {
    val route = state.route
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(route?.let { "Route ${it.number}" } ?: "Your route", backLabel = "Today", onBack = onBack)
        when {
            route == null && state.isLoading -> Column(Modifier.padding(horizontal = DriverSize.gutter)) { DriverRunSkeleton("Stops", label = "Loading your route") }
            route == null && state.loadFailed -> Column(Modifier.padding(DriverSize.gutter)) {
                DriverState(Res.drawable.lucide_circle_alert, "Your route didn't load", state.message ?: "That's on us. Check your signal and try again.", actionLabel = "Try again", onAction = onRetry, actionIcon = Res.drawable.lucide_refresh_cw)
            }
            route == null -> Column(Modifier.padding(DriverSize.gutter)) {
                DriverState(Res.drawable.lucide_truck, "No route now", "This route is finished, or was ended. Today says what's next.", actionLabel = "Back to Today", onAction = onBack, primaryAction = true)
            }
            else -> RouteBody(route, state, onOpenStop)
        }
    }
}

@Composable
private fun RouteBody(route: Route, state: RouteUiState, onOpenStop: (String, Boolean) -> Unit) {
    val next = route.next
    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(Modifier.padding(horizontal = DriverSize.gutter), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                state.message?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
                if (state.today?.stale == true) {
                    Text("Last loaded copy - changes since then won't show.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text(routeLine(route), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                val total = route.stops.count { it.state != StopState.REMOVED }
                val done = route.stops.count { it.settled && it.state != StopState.REMOVED }
                if (total > 0) DriverProgress(done.toFloat() / total)
            }
            listOf(StopKind.PICKUP to "Pickups", StopKind.DROP to "Drops", StopKind.RETURN to "Returns").forEach { (kind, label) ->
                val stops = route.stops.filter { it.kind == kind }
                if (stops.isEmpty()) return@forEach
                Column {
                    DriverListLabel(label)
                    stops.forEachIndexed { i, s ->
                        DriverStopRow(
                            number = if (kind == StopKind.RETURN) null else route.positionOf(s).first.takeIf { s.state != StopState.REMOVED },
                            title = stopName(s),
                            meta = stopMeta(s),
                            last = i == stops.lastIndex,
                            done = s.settled,
                            icon = when {
                                s.state == StopState.REMOVED -> Res.drawable.lucide_x
                                kind == StopKind.RETURN -> Res.drawable.lucide_warehouse
                                else -> null
                            },
                            onClick = if (s.state == StopState.REMOVED) null else ({ onOpenStop(s.stopId, false) }),
                        )
                    }
                }
            }
        }
        if (next != null) {
            DriverActionBar {
                DriverButton("Next · ${stopName(next)}", onClick = { onOpenStop(next.stopId, false) }, icon = Res.drawable.lucide_navigation, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

/** "Run 13:00 · van ABC123 · 23.4 km · about 1 h 35 min · 9 drops". */
internal fun routeLine(route: Route): String = listOfNotNull(
    route.runTime?.let { "Run $it" },
    "van ${route.vanRegistration}",
    "${(route.lengthKm * 10).toLong() / 10.0} km",
    "about ${minutesWords(route.minutes)}",
    if (route.drops == 1) "1 drop" else "${route.drops} drops",
).joinToString(" · ")

internal fun minutesWords(m: Int): String = when {
    m < 60 -> "$m min"
    m % 60 == 0 -> "${m / 60} h"
    else -> "${m / 60} h ${m % 60} min"
}

private fun stopMeta(s: Stop): String? = when {
    s.state == StopState.REMOVED -> "Taken off your route"
    s.kind == StopKind.PICKUP -> listOfNotNull(s.warehouseAddress, bagsWord(s.bagCount)).joinToString(" · ")
    s.kind == StopKind.DROP -> listOfNotNull(
        s.address?.let { "${it.suburb} ${it.postcode}" },
        bagsWord(s.dropBags.size),
        "cold".takeIf { s.coldBags > 0 },
        when (s.state) {
            StopState.DONE -> "delivered"
            StopState.FAILED -> "not delivered"
            else -> null
        },
    ).joinToString(" · ")
    else -> "${s.bagsIn} of ${bagsWord(s.bagsExpected)} back"
}

/**
 * A return stop (135): after a failed drop, the bags go back to their warehouse. The warehouse scans them in; when every
 * bag is in, the stop is done by itself and the route can finish.
 */
@Composable
fun ReturnStopScreen(route: Route, stop: Stop, state: RouteUiState, onBack: () -> Unit, onNavigate: (String) -> Unit) {
    val left = (stop.bagsExpected - stop.bagsIn).coerceAtLeast(0)
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar("Return", backLabel = "Route", onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            state.message?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Return to ${stop.warehouseName ?: "the warehouse"}", style = MaterialTheme.typography.headlineLarge)
                stop.warehouseAddress?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            stop.destination?.let { to ->
                DriverButton("Navigate", onClick = { onNavigate(to) }, style = DriverButtonStyle.Outline, icon = Res.drawable.lucide_navigation, modifier = Modifier.fillMaxWidth())
            }
            if (stop.settled) {
                DriverAlert(DriverAlertKind.Muted, Res.drawable.lucide_warehouse, title = "Every bag is back", description = "This stop is done.")
            } else {
                DriverAlert(
                    DriverAlertKind.Info, Res.drawable.lucide_warehouse,
                    title = "Hand the bags to the warehouse to scan in",
                    description = "${stop.bagsIn} of ${bagsWord(stop.bagsExpected)} back · $left to go. The stop is done once they're all scanned in.",
                )
            }
            Text(routeLine(route), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
