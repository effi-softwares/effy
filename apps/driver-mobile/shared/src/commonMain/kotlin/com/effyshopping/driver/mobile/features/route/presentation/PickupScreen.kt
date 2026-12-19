package com.effyshopping.driver.mobile.features.route.presentation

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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverActionBar
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverChoice
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverRows
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.core.scan.ScanContext
import com.effyshopping.driver.mobile.core.scan.ScanItem
import com.effyshopping.driver.mobile.core.scan.ScanPanel
import com.effyshopping.driver.mobile.features.route.domain.BagState
import com.effyshopping.driver.mobile.features.route.domain.MissingPickup
import com.effyshopping.driver.mobile.features.route.domain.MissingReason
import com.effyshopping.driver.mobile.features.route.domain.PickupBag
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_navigation
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_scan_line
import com.effyshopping.driver.mobile.resources.lucide_snowflake

/**
 * A pickup at an Effy warehouse (135): scan every bag on the shelf for this route - "{x} of {y} bags". A bag for another
 * warehouse on the route is a hard stop naming it. A bag that isn't there is declared Not found or Damaged: its whole order
 * comes off the route (never split) and the warehouse is told. Every bag is scanned or declared; nothing moves by silence.
 */
@Composable
fun PickupScreen(
    route: Route,
    stop: Stop,
    state: RouteUiState,
    startScanning: Boolean,
    onBack: () -> Unit,
    onArrive: () -> Unit,
    onPickup: (List<MissingPickup>) -> Unit,
    onNavigate: (String) -> Unit,
) {
    val (position, of) = route.positionOf(stop)
    val toScan = stop.pickupBags.filter { it.state == BagState.TO_PICK_UP }
    val canScan = !stop.settled && toScan.isNotEmpty()
    var scanning by rememberSaveable(stop.stopId) { mutableStateOf(startScanning && canScan) }
    var missing by remember(stop.stopId) { mutableStateOf<List<HandedOver>?>(null) }

    if (scanning) {
        missing?.let { scanned ->
            val done = scanned.map { it.code }.toSet()
            BagsNotHereSheet(
                bags = toScan.filter { it.code !in done },
                working = state.working,
                message = state.message,
                onDismiss = { missing = null },
                onConfirm = onPickup,
            )
        }
        ScanPanel(
            title = stop.warehouseName ?: "Warehouse",
            backLabel = "Route",
            context = pickupContext(route, stop),
            items = toScan.map { b -> ScanItem(b.code, "${b.orderNumber} · ${storageWord(b.storage)}", mono = true, meta = storageWord(b.storage)) },
            listTitle = { s, t -> "Bags · $s of $t scanned" },
            idleSub = "${stop.warehouseName.orEmpty()} · ${bagsWord(toScan.size)}",
            completeVerb = "picking up",
            working = state.working,
            message = state.message,
            onBack = onBack,
            onComplete = { onPickup(emptyList()) },
            fallbackLabel = "A bag isn't here",
            onFallback = { missing = emptyList() },
            onFallbackWith = { scanned -> missing = scanned },
        )
        return
    }

    Column(Modifier.fillMaxSize()) {
        DriverInlineBar("Pickup $position of $of", backLabel = "Route", onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            state.message?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(stop.warehouseName ?: "Warehouse", style = MaterialTheme.typography.headlineLarge)
                stop.warehouseAddress?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            stop.destination?.let { to ->
                DriverButton("Navigate", onClick = { onNavigate(to) }, style = DriverButtonStyle.Outline, icon = Res.drawable.lucide_navigation, modifier = Modifier.fillMaxWidth())
            }
            if (stop.settled) {
                DriverAlert(DriverAlertKind.Muted, Res.drawable.lucide_check, title = "Picked up", description = "This stop is done.")
            }
            val held = stop.pickupBags.count { it.state == BagState.MISSING }
            if (held > 0) {
                DriverAlert(
                    DriverAlertKind.Info, Res.drawable.lucide_package, title = "${bagsWord(held)} not here",
                    description = "Their orders came off your route. The warehouse has been told.",
                )
            }
            DriverListLabel("Bags · ${stop.pickupBags.size}")
            DriverRows {
                stop.pickupBags.forEach { b ->
                    DriverListRow(
                        b.orderNumber, if (b.storage == Storage.AMBIENT) Res.drawable.lucide_package else Res.drawable.lucide_snowflake,
                        meta = "${b.code} · ${storageWord(b.storage)}",
                        value = when (b.state) {
                            BagState.TO_PICK_UP -> "To pick up"
                            BagState.WITH_DRIVER -> "In the van"
                            BagState.MISSING -> "Not here"
                        },
                        chevron = false,
                    )
                }
            }
        }
        if (!stop.settled) {
            DriverActionBar {
                if (stop.state == StopState.PENDING) {
                    DriverButton("I'm here", onClick = onArrive, style = DriverButtonStyle.Outline, loading = state.working, modifier = Modifier.fillMaxWidth())
                }
                DriverButton(
                    "Scan bags", onClick = { scanning = true }, enabled = canScan, icon = Res.drawable.lucide_scan_line, modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Scanning the last bag picks up the stop.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** Each bag not scanned: Not found, or Damaged. The pickup waits until every one is answered. */
@Composable
private fun BagsNotHereSheet(
    bags: List<PickupBag>,
    working: Boolean,
    message: String?,
    onDismiss: () -> Unit,
    onConfirm: (List<MissingPickup>) -> Unit,
) {
    val answers = remember(bags) { mutableStateMapOf<String, MissingReason>() }
    DriverSheet(
        title = "Which bags aren't here?",
        description = "Say what happened to each bag you didn't scan. Its order comes off your route and the warehouse is told.",
        onDismiss = onDismiss,
        locked = working,
    ) {
        message?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
        if (bags.isEmpty()) Text("Every bag is scanned.", style = MaterialTheme.typography.bodyMedium)
        bags.forEach { b ->
            Text("${b.orderNumber} · ${b.code}", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MissingReason.entries.forEach { r ->
                    DriverChoice(r.words, answers[b.parcelId] == r, { answers[b.parcelId] = r }, modifier = Modifier.weight(1f), iconTile = false)
                }
            }
        }
        DriverButton(
            "Pick up the rest",
            onClick = { onConfirm(bags.map { MissingPickup(it.parcelId, answers.getValue(it.parcelId)) }) },
            enabled = bags.all { it.parcelId in answers },
            loading = working,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        )
    }
}

/** This pickup's bags; another pickup's bag on the route is the hard stop, named by its warehouse. */
internal fun pickupContext(route: Route, stop: Stop): ScanContext = ScanContext(
    expected = stop.pickupBags.filter { it.state == BagState.TO_PICK_UP }.map { it.code }.toSet(),
    elsewhere = route.stops
        .filter { it.kind == StopKind.PICKUP && it.stopId != stop.stopId }
        .flatMap { other -> other.pickupBags.map { it.code to (other.warehouseName ?: "another warehouse") } }
        .toMap(),
)

/** This drop's bags; another drop's bag is the hard stop - the wrong customer's bag - named by its number and suburb. */
internal fun dropContext(route: Route, stop: Stop): ScanContext = ScanContext(
    expected = stop.dropBags.map { it.code }.toSet(),
    elsewhere = route.stops
        .filter { it.kind == StopKind.DROP && it.stopId != stop.stopId }
        .flatMap { other ->
            val label = "Drop ${route.positionOf(other).first} · ${other.address?.suburb.orEmpty()}"
            other.dropBags.map { it.code to label }
        }
        .toMap(),
)

internal fun storageWord(s: Storage): String = when (s) {
    Storage.FROZEN -> "Frozen"
    Storage.CHILLED -> "Chilled"
    Storage.AMBIENT -> "Room temperature"
}
