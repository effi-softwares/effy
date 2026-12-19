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
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverRows
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.scan.HandMethod
import com.effyshopping.driver.mobile.core.scan.HandedOver
import com.effyshopping.driver.mobile.core.scan.ScanItem
import com.effyshopping.driver.mobile.core.scan.ScanPanel
import com.effyshopping.driver.mobile.features.route.domain.DropOutcome
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.Handover
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_house
import com.effyshopping.driver.mobile.resources.lucide_navigation
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_phone
import com.effyshopping.driver.mobile.resources.lucide_scan_line
import com.effyshopping.driver.mobile.resources.lucide_snowflake

/** Where the drop screen is: the stop, scanning the bags, choosing proof, the camera, the signature, the review, not delivered. */
private enum class DropStep { Stop, Scan, Choose, Camera, Signature, Review, Fail, FailCamera }

/**
 * A drop (135): the address, the customer's instructions, the bags and how cold they are, Navigate ("Open in Maps") and
 * Call. Drops wait for the pickups ("Finish your pickups first"). Delivered: scan the bags at the door (or hand over
 * without scanning), then proof - a photo, a signature, or left safely with a photo. Not delivered: why, a photo of the
 * door and a note; the bags stay in the van and a return stop is added.
 */
@Composable
fun DropScreen(
    route: Route,
    stop: Stop,
    state: RouteUiState,
    startScanning: Boolean,
    onBack: () -> Unit,
    onArrive: () -> Unit,
    onDeliver: (method: ProofMethod, bytes: ByteArray, note: String?, handed: List<HandedOver>) -> Unit,
    onFail: (reason: FailureReason, note: String?, photo: ByteArray?) -> Unit,
    onNavigate: (String) -> Unit,
    onDial: (String) -> Unit,
    onNext: (stopId: String) -> Unit,
    onDoneShown: () -> Unit,
    onCallDispatch: (() -> Unit)?,
) {
    val (position, of) = route.positionOf(stop)
    val blocked = route.pickupsLeft
    var step by rememberSaveable(stop.stopId) { mutableStateOf(if (startScanning && !blocked && !stop.settled) DropStep.Scan else DropStep.Stop) }
    var method by rememberSaveable(stop.stopId) { mutableStateOf(stop.proofLead ?: if (stop.handover == Handover.LeaveAtDoor) ProofMethod.CONTACTLESS else ProofMethod.PHOTO) }
    var handed by remember(stop.stopId) { mutableStateOf<List<HandedOver>>(emptyList()) }
    var photo by remember(stop.stopId) { mutableStateOf<ByteArray?>(null) }
    var failPhoto by remember(stop.stopId) { mutableStateOf<ByteArray?>(null) }

    val done = state.done?.takeIf { it.stopId == stop.stopId }
    if (done != null) {
        val next = route.next
        val nextName = next?.let { stopName(it) }
        val onNextStop = { onDoneShown(); next?.let { onNext(it.stopId) } ?: onBack() }
        val toRoute = { onDoneShown(); onBack() }
        if (done.reason != null) {
            NotDeliveredView(stop, done, nextName, onNext = onNextStop, onBackToRoute = toRoute, onCallDispatch = onCallDispatch)
        } else {
            val total = route.stops.count { it.kind == stop.kind && it.state != StopState.REMOVED }
            DeliveredView(stop, done, nextName, route.dropsDone, total, onNext = onNextStop, onBackToRoute = toRoute)
        }
        return
    }

    when (step) {
        DropStep.Scan -> {
            ScanPanel(
                title = stop.address?.street ?: "Drop $position",
                backLabel = "Drop",
                context = dropContext(route, stop),
                items = stop.dropBags.map { b -> ScanItem(b.code, b.code, mono = true, meta = storageWord(b.storage)) },
                listTitle = { s, t -> "Bags · $s of $t scanned" },
                idleSub = "${stop.address?.suburb.orEmpty()} · ${bagsWord(stop.dropBags.size)}",
                completeVerb = "handing over",
                working = false,
                onBack = { step = DropStep.Stop },
                onComplete = { scanned -> handed = scanned; step = DropStep.Choose },
                fallbackLabel = "Can't scan? Hand over without scanning",
                onFallback = { handed = stop.dropBags.map { HandedOver(it.code, HandMethod.MANUAL) }; step = DropStep.Choose },
                onFallbackWith = { scanned ->
                    val got = scanned.map { it.code }.toSet()
                    handed = scanned + stop.dropBags.filter { it.code !in got }.map { HandedOver(it.code, HandMethod.MANUAL) }
                    step = DropStep.Choose
                },
            )
            return
        }
        DropStep.Camera -> {
            ProofCamera(method, onClose = { step = DropStep.Choose }, onCaptured = { photo = it; step = DropStep.Review }, onDenied = { step = DropStep.Choose })
            return
        }
        DropStep.Review -> {
            val bytes = photo
            if (bytes == null) {
                step = DropStep.Camera
                return
            }
            ProofReview(stop, method, bytes, state.working, state.message, onRetake = { step = DropStep.Camera }) { note -> onDeliver(method, bytes, note, handed) }
            return
        }
        DropStep.Signature -> {
            ProofSignatureScreen(stop, state.working, state.message, onBack = { step = DropStep.Choose }) { png, note -> onDeliver(ProofMethod.SIGNATURE, png, note, handed) }
            return
        }
        DropStep.Fail -> {
            FailScreen(
                stop, state.working, state.message, onBack = { step = DropStep.Stop },
                onCall = stop.address?.phone?.let { phone -> { onDial(phone) } },
                photo = failPhoto, onAddPhoto = { step = DropStep.FailCamera }, onRemovePhoto = { failPhoto = null },
            ) { reason, note -> onFail(reason, note, failPhoto) }
            return
        }
        DropStep.FailCamera -> {
            ProofCamera(
                ProofMethod.PHOTO, onClose = { step = DropStep.Fail }, onCaptured = { failPhoto = it; step = DropStep.Fail }, onDenied = { step = DropStep.Fail },
                title = "The door · photo", hint = "Get the door and the house number in one shot.",
            )
            return
        }
        DropStep.Stop, DropStep.Choose -> Unit
    }

    if (step == DropStep.Choose) {
        ProofChooser(
            stop, method, onSelect = { method = it },
            onContinue = { step = if (method == ProofMethod.SIGNATURE) DropStep.Signature else DropStep.Camera },
            onDismiss = { step = DropStep.Stop },
        )
    }

    val address = stop.address
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar("Drop $position of $of", backLabel = "Route", onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter).padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            state.message?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(address?.street ?: "Drop", style = MaterialTheme.typography.headlineLarge)
                Text(
                    listOfNotNull(address?.let { "${it.suburb} ${it.postcode}" }, address?.customerName, stop.orderNumber).joinToString(" · "),
                    style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                stop.destination?.let { to ->
                    DriverButton("Open in Maps", onClick = { onNavigate(to) }, style = DriverButtonStyle.Outline, icon = Res.drawable.lucide_navigation, modifier = Modifier.weight(1f))
                }
                address?.phone?.let { phone ->
                    DriverButton("Call", onClick = { onDial(phone) }, style = DriverButtonStyle.Outline, icon = Res.drawable.lucide_phone, modifier = Modifier.weight(1f))
                }
            }
            when (val o = stop.outcome) {
                is DropOutcome.Delivered -> DriverAlert(DriverAlertKind.Muted, Res.drawable.lucide_check, title = "Delivered", description = "This drop is done.")
                is DropOutcome.Failed -> DriverAlert(
                    DriverAlertKind.Muted, Res.drawable.lucide_package, title = "Not delivered",
                    description = o.reason?.words()?.let { "$it. The bags go back to their warehouse." } ?: "The bags go back to their warehouse.",
                )
                null -> if (blocked && !stop.settled) {
                    DriverAlert(DriverAlertKind.Info, Res.drawable.lucide_package, title = "Finish your pickups first", description = "Drops open once every bag is in the van.")
                }
            }
            if (stop.handover != null || stop.instructionNote != null) {
                DriverAlert(
                    DriverAlertKind.Info, Res.drawable.lucide_house,
                    title = stop.handover?.driverSentence ?: "From the customer",
                    description = stop.instructionNote,
                )
            }
            DriverListLabel("Bags · ${stop.dropBags.size}")
            DriverRows {
                stop.dropBags.forEach { b ->
                    DriverListRow(
                        b.code, if (b.storage == Storage.AMBIENT) Res.drawable.lucide_package else Res.drawable.lucide_snowflake,
                        meta = storageWord(b.storage), chevron = false,
                    )
                }
            }
        }
        if (!stop.settled) {
            DriverActionBar {
                if (stop.state == StopState.PENDING) {
                    DriverButton("I'm here", onClick = onArrive, style = DriverButtonStyle.Outline, enabled = !blocked, loading = state.working, modifier = Modifier.fillMaxWidth())
                }
                DriverButton("Hand over - scan bags", onClick = { step = DropStep.Scan }, enabled = !blocked, icon = Res.drawable.lucide_scan_line, modifier = Modifier.fillMaxWidth())
                DriverButton("Not delivered", onClick = { step = DropStep.Fail }, enabled = !blocked, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

/** What a stop is called on a "Next ·" button and in lists. */
internal fun stopName(stop: Stop): String = when (stop.kind) {
    com.effyshopping.driver.mobile.features.route.domain.StopKind.DROP -> stop.address?.street ?: "Next drop"
    com.effyshopping.driver.mobile.features.route.domain.StopKind.PICKUP -> stop.warehouseName ?: "Next pickup"
    com.effyshopping.driver.mobile.features.route.domain.StopKind.RETURN -> "Return to ${stop.warehouseName ?: "the warehouse"}"
}
