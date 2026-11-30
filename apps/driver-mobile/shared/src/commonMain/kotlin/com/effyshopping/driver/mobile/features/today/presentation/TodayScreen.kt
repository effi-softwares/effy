package com.effyshopping.driver.mobile.features.today.presentation

import com.effyshopping.driver.mobile.core.presentation.LocalBarRoom
import com.effyshopping.driver.mobile.resources.lucide_bell_off
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import com.effyshopping.driver.mobile.resources.lucide_phone
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import androidx.compose.foundation.layout.offset
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.platform.localDateIso
import com.effyshopping.driver.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverEdge
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverSegments
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverSkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverStopRow
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.presentation.StatusBarOn
import com.effyshopping.driver.mobile.core.presentation.dayText
import com.effyshopping.driver.mobile.core.presentation.driverStep
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.presentation.rememberIsOpen
import com.effyshopping.driver.mobile.core.presentation.rememberMinutesUntil
import com.effyshopping.driver.mobile.core.presentation.rememberWindowState
import com.effyshopping.driver.mobile.core.presentation.timeText
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.features.account.EndShiftSheet
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckAnswer
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions
import com.effyshopping.driver.mobile.features.today.domain.Phase
import com.effyshopping.driver.mobile.features.today.domain.Today
import com.effyshopping.driver.mobile.features.today.domain.TodayItem
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_info
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_navigation
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_power
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_scan_line
import com.effyshopping.driver.mobile.resources.lucide_scroll_text
import com.effyshopping.driver.mobile.resources.lucide_store
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_warehouse
import org.jetbrains.compose.resources.DrawableResource

/**
 * Today (the canvas's "Home B"): a block whose colour says the driver's state from across the van - black off duty, green
 * waiting or done, blue working, orange due now, rose late - with the one thing to do now; under it, what comes next.
 * Duty, the phone's lock and notifications are small, in the same place on every one.
 *
 * No currency, ever. Every number here is a count.
 */
@Composable
fun TodayScreen(
    driver: Driver,
    state: TodayUiState,
    onToggleDuty: () -> Unit,
    onRefresh: () -> Unit,
    onOpenRun: (runId: String, phase: Phase) -> Unit,
    onOpenItem: (item: TodayItem, scan: Boolean) -> Unit,
    onOpenReturn: (runId: String, scan: Boolean) -> Unit,
    onNavigate: (String) -> Unit,
    banners: @Composable () -> Unit = {},
    /** Answer today's vehicle check. */
    onSubmitVehicleCheck: (List<VehicleCheckAnswer>) -> Unit = {},
    /** The notifications bell (110), with its unseen count. */
    bell: @Composable () -> Unit = {},
    /** 124: this is an Effy phone: its lock, and End shift behind the duty pill. */
    phone: PhoneActions? = null,
    onCallDispatch: (() -> Unit)? = null,
    /** Steps saved on this phone and not sent yet. */
    pendingUpdates: Int = 0,
) {
    var sheet by remember { mutableStateOf<TodaySheet?>(null) }
    val today = state.today
    val onDuty = state.dutyStatus == DutyStatus.ON_DUTY
    val open = rememberIsOpen(today?.opening)
    val hubTo = driver.hubDestination ?: today?.map?.hub?.let { "${it.lat},${it.lng}" }
    val block = homeBlock(
        driver, state, date = dayText(localDateIso(nowEpochMillis())), open = open, minutes = rememberMinutesUntil(waitedFor(today)),
        window = rememberWindowState(today?.active?.window), hubTo = hubTo,
    )
    val working = state.isTogglingDuty || state.isReturning
    val act: (HomeAction) -> Unit = { a ->
        when (a) {
            HomeAction.GoOn -> onToggleDuty()
            HomeAction.GoOff -> sheet = TodaySheet.GoOff
            HomeAction.Retry -> onRefresh()
            is HomeAction.LookThrough -> onOpenRun(a.runId, a.phase)
            is HomeAction.Load -> onOpenRun(a.runId, Phase.DELIVERY)
            is HomeAction.Scan -> onOpenItem(a.item, true)
            is HomeAction.CheckIn -> onOpenItem(a.item, false)
            is HomeAction.Return -> onOpenReturn(a.runId, a.scan)
        }
    }
    StatusBarOn(dark = true)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // What is under the block takes the room it needs, up to a share; the block takes all the rest. Never a gap.
        val bar = LocalBarRoom.current
        val page = maxHeight - bar
        val under = bar + page * when {
            block.key == "check" -> 0.58f
            page < 620.dp -> 0.3f
            else -> 0.42f
        }
        Column(Modifier.fillMaxSize()) {
            HomeBlockView(
                block, onDuty, Modifier.weight(1f), busy = working,
                onDutyPill = { sheet = TodaySheet.Duty }, onLock = phone?.lock, bell = bell, onAct = act, onNavigate = onNavigate,
                onOpen = { onOpenItem(it, false) },
            )
            Column(Modifier.fillMaxWidth().heightIn(max = under).verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 4.dp + bar)) {
                Column(Modifier.padding(horizontal = DriverEdge)) {
                    banners()
                    DriverMessage(state.message?.let { DriverSaid(it) }, Modifier.padding(vertical = 4.dp), centred = false)
                }
                when {
                    !onDuty -> WhereYouWork(driver, hubTo, onNavigate, onCallDispatch)
                    state.vehicleCheck == VehicleCheckStatus.DUE -> Column(Modifier.padding(horizontal = DriverEdge)) {
                        VehicleCheckForm(state.isSubmittingCheck, onSubmitVehicleCheck)
                    }
                    today == null && state.loadFailed -> WhereYouWork(driver, hubTo, onNavigate, onCallDispatch)
                    today == null -> TodaySkeleton()
                    else -> UnderTheBlock(driver, state, today, open, onOpenRun, onOpenItem) { WhereYouWork(driver, hubTo, onNavigate, onCallDispatch) }
                }
            }
        }
    }
    when (sheet) {
        TodaySheet.Duty -> DutySheet(
            driver, phone, onGoOff = { sheet = TodaySheet.GoOff }, onEndShift = { sheet = TodaySheet.EndShift }, onDismiss = { sheet = null },
        )
        TodaySheet.GoOff -> GoOffDutySheet(today, driver.hub, onConfirm = { sheet = null; onToggleDuty() }, onDismiss = { sheet = null })
        TodaySheet.EndShift -> if (phone != null) {
            EndShiftSheet(
                phone.phoneName, onDuty, today?.remainingCount, today?.toReturn?.count, pendingUpdates,
                onConfirm = { offDuty -> sheet = null; phone.endShift(offDuty) }, onDismiss = { sheet = null },
            )
        }
        null -> Unit
    }
}

private enum class TodaySheet { Duty, GoOff, EndShift }

private fun HomeTone.ground(): Color = when (this) {
    HomeTone.Off -> EffyRoles.blockOff
    HomeTone.Ready -> EffyRoles.blockReady
    HomeTone.Run -> EffyRoles.blockRun
    HomeTone.Due -> EffyRoles.blockDue
    HomeTone.Late -> EffyRoles.blockLate
}

private val BlockShape = RoundedCornerShape(bottomStart = 32.dp, bottomEnd = 32.dp)
private val KeyShape = RoundedCornerShape(20.dp)
private val Veil: Color get() = EffyRoles.blockInk.copy(alpha = 0.18f)

@Composable
private fun HomeBlockView(
    block: HomeBlock, onDuty: Boolean, modifier: Modifier, busy: Boolean,
    onDutyPill: () -> Unit, onLock: (() -> Unit)?, bell: @Composable () -> Unit, onAct: (HomeAction) -> Unit, onNavigate: (String) -> Unit, onOpen: (TodayItem) -> Unit,
) {
    val still = LocalReducedMotion.current
    val ground by animateColorAsState(block.tone.ground(), if (still) snap() else tween(420), label = "ground")
    Box(modifier.fillMaxWidth().clip(BlockShape).background(ground).statusBarsPadding()) {
        block.art?.let { HomeArtView(it, Modifier.align(Alignment.TopEnd).offset(x = 48.dp, y = 30.dp).fillMaxHeight(0.5f).aspectRatio(1f, matchHeightConstraintsFirst = true)) }
        Row(
            Modifier.fillMaxWidth().padding(start = DriverEdge, end = 16.dp, top = 4.dp).heightIn(min = 52.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            DutyPill(onDuty, busy, onDutyPill)
            Spacer(Modifier.weight(1f))
            onLock?.let { BlockIcon(Res.drawable.lucide_lock, SharedPhoneWords.of("account.lock"), it) }
            bell()
        }
        AnimatedContent(
            block, Modifier.align(Alignment.BottomStart).padding(top = 64.dp), contentKey = { it.key },
            transitionSpec = { driverStep(forward = true, still = still) }, contentAlignment = Alignment.BottomStart, label = "block",
        ) { b ->
            if (b.key == "loading") {
                BlockSkeleton()
                return@AnimatedContent
            }
            Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge).padding(bottom = 24.dp)) {
                // The words scroll on a short phone or with large text; the button never leaves the block.
                Column(
                    Modifier.weight(1f, fill = false).fillMaxWidth()
                        .then(b.opens?.let { item -> Modifier.clickable(role = Role.Button, onClickLabel = "Open it") { onOpen(item) } } ?: Modifier)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    b.kicker?.let { Text(it, fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold, color = EffyRoles.blockInk) }
                    BigWords(b.big)
                    if (b.lines.isNotEmpty()) {
                        Text(b.lines.joinToString("\n"), fontSize = 18.sp, lineHeight = 25.sp, fontWeight = FontWeight.Medium, color = EffyRoles.blockInk)
                    }
                }
                b.action?.let { action ->
                    Row(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        b.navigateTo?.let { to ->
                            Box(
                                Modifier.size(72.dp).clip(KeyShape).background(Veil).clickable(role = Role.Button) { onNavigate(to) }.semantics { contentDescription = "Navigate" },
                                contentAlignment = Alignment.Center,
                            ) { DriverIcon(Res.drawable.lucide_navigation, size = 28.dp, tint = EffyRoles.blockInk) }
                        }
                        val (label, icon) = action.words(b)
                        BlockButton(label, icon, b.tone.ground(), busy, Modifier.weight(1f)) { onAct(action) }
                    }
                }
            }
        }
    }
}

private fun HomeAction.words(block: HomeBlock): Pair<String, DrawableResource> = when (this) {
    HomeAction.GoOn -> "Go on duty" to Res.drawable.lucide_power
    HomeAction.GoOff -> "Go off duty" to Res.drawable.lucide_power
    HomeAction.Retry -> "Try again" to Res.drawable.lucide_refresh_cw
    is HomeAction.LookThrough -> "Look through the run" to Res.drawable.lucide_scroll_text
    is HomeAction.Load -> "Load the van" to Res.drawable.lucide_scan_line
    is HomeAction.Scan -> (if (block.key.startsWith("stop-")) "Scan packages" else "I'm here - scan") to Res.drawable.lucide_scan_line
    is HomeAction.CheckIn -> "Check in" to Res.drawable.lucide_warehouse
    is HomeAction.Return -> (if (scan) "Scan in" else "Check in") to Res.drawable.lucide_scan_line
}

/** As big as the longest word allows, so a street name is never broken in the middle. */
@Composable
private fun BigWords(text: String) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val longest = text.split(' ').maxOf { it.length }.coerceAtLeast(1)
        val scale = LocalDensity.current.fontScale
        val size = (maxWidth.value / (longest * 0.6f)).coerceIn(30f, if (text.length <= 12) 60f else 50f) / scale.coerceAtLeast(1f)
        Text(
            text, fontSize = size.sp, lineHeight = (size * 1.05f).sp, letterSpacing = (-size * 0.034f).sp, fontWeight = FontWeight.Bold, color = EffyRoles.blockInk,
            modifier = Modifier.semantics { heading() },
        )
    }
}

@Composable
private fun DutyPill(onDuty: Boolean, busy: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.height(44.dp).clip(CircleShape).background(Veil).then(if (onDuty) Modifier.clickable(enabled = !busy, role = Role.Button, onClick = onClick) else Modifier)
            .semantics(mergeDescendants = true) { if (onDuty) contentDescription = "On duty. Tap to go off duty." }.padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(if (onDuty) EffyRoles.blockOn else EffyRoles.blockInk.copy(alpha = 0.6f)))
        Text(if (onDuty) "On duty" else "Off duty", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = EffyRoles.blockInk)
    }
}

@Composable
private fun BlockIcon(icon: DrawableResource, label: String, onClick: () -> Unit) {
    Box(
        Modifier.size(DriverSize.target).clip(CircleShape).background(Veil).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { DriverIcon(icon, size = 21.dp, tint = EffyRoles.blockInk) }
}

/** The block's one button: white, in the block's own colour. */
@Composable
private fun BlockButton(label: String, icon: DrawableResource, ink: Color, busy: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f, tween(90), label = "press")
    Row(
        modifier.graphicsLayer { scaleX = scale; scaleY = scale }.heightIn(min = 72.dp).clip(KeyShape).background(EffyRoles.blockInk)
            .clickable(interactionSource = press, indication = LocalIndication.current, enabled = !busy, role = Role.Button, onClick = onClick).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(22.dp), color = ink, strokeWidth = 2.5.dp) else DriverIcon(icon, size = 24.dp, tint = ink)
        Text(label, fontSize = 19.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, color = ink, textAlign = TextAlign.Center)
    }
}

/** The block before it reads: its own lines and its button, as bones. */
@Composable
private fun BlockSkeleton() = DriverLoading(label = "Loading today") {
    Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        listOf(0.3f to 18.dp, 0.75f to 46.dp, 0.5f to 46.dp, 0.6f to 18.dp).forEach { (w, h) ->
            Box(Modifier.fillMaxWidth(w).height(h).clip(EffyStorefrontShape.control).background(Veil))
        }
        Box(Modifier.fillMaxWidth().padding(top = 12.dp).height(72.dp).clip(KeyShape).background(Veil))
    }
}

@Composable
private fun TodaySkeleton() = DriverLoading(label = "Loading today") {
    Column {
        repeat(3) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(horizontal = DriverEdge), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                DriverSkeleton(Modifier.size(36.dp).clip(CircleShape), height = 36.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    DriverSkeleton(Modifier.fillMaxWidth(0.6f))
                    DriverSkeleton(Modifier.fillMaxWidth(0.4f), height = 12.dp)
                }
            }
        }
    }
}

@Composable
private fun WhereYouWork(driver: Driver, hubTo: String?, onNavigate: (String) -> Unit, onCallDispatch: (() -> Unit)?) {
    driver.hub?.takeIf { it.isNotBlank() }?.let { hub ->
        DriverListRow(hub, Res.drawable.lucide_map_pin, meta = driver.hubAddress, onClick = hubTo?.let { to -> { onNavigate(to) } })
    }
    listOfNotNull(driver.vehicle.type, driver.vehicle.plate).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null }
        ?.let { DriverListRow(it, Res.drawable.lucide_truck) }
    onCallDispatch?.let { DriverListRow("Call dispatch", Res.drawable.lucide_phone, onClick = it) }
}

/** What comes after the one thing to do now. */
@Composable
private fun UnderTheBlock(
    driver: Driver, state: TodayUiState, today: Today, open: Boolean,
    onOpenRun: (String, Phase) -> Unit, onOpenItem: (TodayItem, Boolean) -> Unit,
    whereYouWork: @Composable () -> Unit,
) {
    val runId = today.activeRunId ?: today.loadStep?.runId ?: today.toReturn?.runId
    Column(Modifier.padding(horizontal = DriverEdge)) {
        if (state.vehicleCheck == VehicleCheckStatus.UNSAFE) {
            DriverAlert(
                DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = "Your vehicle check found something unsafe",
                description = "Dispatch has been told. You'll get work once it's fixed and cleared.",
            )
        }
        today.changedNote?.let { note ->
            var seen by rememberSaveable(runId, note) { mutableStateOf(false) }
            if (!seen) {
                DriverAlert(
                    DriverAlertKind.Info, Res.drawable.lucide_info, title = "Dispatch changed this run", description = note,
                    actions = { TextLink("Got it") { seen = true } },
                )
            }
        }
        if (today.stale) {
            Text("Last loaded copy - changes since then won't show.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (runId != null && open) {
        progressWords(today)?.let { words ->
            val p = today.progress!!
            Column(
                Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Open the run") { onOpenRun(runId, today.phase) }.padding(horizontal = DriverEdge, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                DriverSegments(p.total, p.done, p.notDelivered, words)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(words, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                    DriverIcon(Res.drawable.lucide_chevron_right, size = 18.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    // Before it opens the block is the run's, not the first stop's: the first stop heads the list.
    val stops = (if (open) emptyList() else listOfNotNull(today.active)) + today.upNext
    if (stops.isNotEmpty()) {
        var n = (today.progress?.done ?: 0) + 1 + (if (open && today.active != null) 1 else 0)
        stops.forEachIndexed { i, item ->
            val hubRow = item.kind == TodayItem.Kind.HUB_CHECKIN
            val collection = item.kind == TodayItem.Kind.COLLECTION_STOP
            DriverStopRow(
                number = if (hubRow) null else n++,
                title = if (hubRow) "Hub check-in" else (item.street ?: item.title),
                meta = if (hubRow) listOfNotNull(driver.hub?.takeIf { it.isNotBlank() }, "hand over every package · ends the run").joinToString(" · ") else upNextMeta(item, collection),
                last = i == stops.lastIndex, icon = if (hubRow) Res.drawable.lucide_warehouse else null,
                onClick = { onOpenItem(item, false) },
            )
        }
    }
    // The first of these is the block's own when nothing else is in hand.
    val later = if (runId == null) today.upcoming.drop(1) else today.upcoming
    if (later.isNotEmpty()) {
        DriverListLabel("Later today", Modifier.padding(top = 14.dp))
        later.forEach { r ->
            val collection = r.phase == Phase.COLLECTION
            DriverListRow(
                if (collection) "Collection run" else "Delivery run", if (collection) Res.drawable.lucide_store else Res.drawable.lucide_truck,
                meta = laterWords(r), onClick = { onOpenRun(r.runId, r.phase) },
            )
        }
    }
    val idle = runId == null && today.upcoming.isEmpty()
    // Nothing after this: where they work, and whom to call.
    val quiet = stops.isEmpty() && later.isEmpty() && (runId != null || state.doneToday?.runs.isNullOrEmpty())
    if (runId == null) {
        state.doneToday?.runs?.sortedBy { it.completedAt ?: "" }?.forEach { r ->
            val collection = r.type == "collection"
            DriverStopRow(
                null, if (collection) "Collection run" else "Delivery run",
                listOfNotNull(
                    if (collection) (if (r.stopCount == 1) "1 shop" else "${r.stopCount} shops") else (if (r.stopCount == 1) "1 drop" else "${r.stopCount} drops"),
                    r.packageCount.takeIf { it > 0 }?.let { if (it == 1) "1 package" else "$it packages" }, r.completedAt?.let { "done ${timeText(it)}" },
                ).joinToString(" · "),
                last = true, done = true,
            )
        }
    }
    if (quiet) whereYouWork()
    if (idle) NotificationsOff()
}

@Composable
private fun TextLink(label: String, onClick: () -> Unit) {
    Text(
        label, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold), color = EffyRoles.link,
        modifier = Modifier.clickable(role = Role.Button, onClick = onClick).padding(vertical = 10.dp),
    )
}

/** The duty pill, tapped: what a driver may stop doing. */
@Composable
private fun DutySheet(driver: Driver, phone: PhoneActions?, onGoOff: () -> Unit, onEndShift: () -> Unit, onDismiss: () -> Unit) {
    DriverSheet(
        title = "You're on duty", icon = Res.drawable.lucide_power,
        description = listOfNotNull(
            driver.hub?.takeIf { it.isNotBlank() }, listOfNotNull(driver.vehicle.type, driver.vehicle.plate).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null },
        ).joinToString(" · ").ifEmpty { null },
        onDismiss = onDismiss,
    ) {
        DriverButton("Go off duty", onClick = onGoOff, icon = Res.drawable.lucide_power, style = DriverButtonStyle.Secondary, modifier = Modifier.fillMaxWidth())
        if (phone != null) {
            DriverButton(
                SharedPhoneWords.of("account.lock"), onClick = { onDismiss(); phone.lock() }, icon = Res.drawable.lucide_lock,
                style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth(),
            )
            DriverButton(SharedPhoneWords.of("endShift.button"), onClick = onEndShift, icon = Res.drawable.lucide_log_out, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
        }
    }
}

/** "High St, Northcote · 3 packages" (shop) or "Carlton · 4 pm – 6 pm · 2 packages" (drop). */
private fun upNextMeta(item: TodayItem, collection: Boolean): String? = listOfNotNull(
    if (collection) item.place else item.title.takeIf { item.street != null },
    if (collection) null else item.window?.label,
    item.packageCount.takeIf { it > 0 }?.let { if (it == 1) "1 package" else "$it packages" },
).joinToString(" · ").ifBlank { item.subtitle }

internal fun reasonWords(r: com.effyshopping.driver.mobile.features.delivery.domain.FailureReason): String = when (r) {
    com.effyshopping.driver.mobile.features.delivery.domain.FailureReason.NOBODY_HOME -> "nobody home"
    com.effyshopping.driver.mobile.features.delivery.domain.FailureReason.WRONG_ADDRESS -> "wrong address"
    com.effyshopping.driver.mobile.features.delivery.domain.FailureReason.CUSTOMER_REFUSED -> "customer refused it"
    com.effyshopping.driver.mobile.features.delivery.domain.FailureReason.ACCESS_BLOCKED -> "couldn't get in"
    com.effyshopping.driver.mobile.features.delivery.domain.FailureReason.OTHER -> "something else"
}

@Composable
private fun NotificationsOff() {
    val turnOn = rememberTurnOnNotifications() ?: return
    DriverListRow(
        "Notifications are off", Res.drawable.lucide_bell_off, meta = "You won't hear about new work while the app is closed.", tint = EffyRoles.problem, onClick = turnOn,
    )
}

/** "Go off duty?" - names the work still held, so nobody walks away from a van of parcels unaware. */
@Composable
private fun GoOffDutySheet(today: Today?, hub: String?, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    val held = today?.remainingCount ?: 0
    val inVan = today?.progress?.packagesInVan ?: 0
    val toReturn = today?.toReturn?.count ?: 0
    val run = when (today?.phase) {
        Phase.COLLECTION -> "this collection run"
        Phase.DELIVERY -> "this delivery run"
        else -> "your run"
    }
    DriverSheet(
        title = "Go off duty?",
        description = when {
            held > 0 -> "You still have $held ${if (held == 1) "stop" else "stops"} on $run" +
                (if (inVan > 0) " and $inVan ${if (inVan == 1) "package" else "packages"} in the van" else "") +
                ". Dispatch will be told, and may give the run to someone else."
            else -> "You won't be given new work until you go back on duty."
        },
        icon = Res.drawable.lucide_power,
        onDismiss = onDismiss,
    ) {
        if (held > 0 || toReturn > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_package,
                title = "Packages in the van stay with you",
                description = "Take them to ${hub?.takeIf { it.isNotBlank() } ?: "the hub"} and check them in before you finish.",
            )
        }
        DriverButton("Go off duty", onClick = onConfirm, modifier = Modifier.fillMaxWidth())
        DriverButton("Stay on duty", onClick = onDismiss, style = DriverButtonStyle.Ghost, tall = false, modifier = Modifier.fillMaxWidth())
    }
}
