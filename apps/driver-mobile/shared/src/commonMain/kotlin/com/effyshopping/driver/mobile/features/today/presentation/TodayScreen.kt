package com.effyshopping.driver.mobile.features.today.presentation

import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.driver.mobile.core.presentation.DriverShape
import com.effyshopping.driver.mobile.core.presentation.ShiftDot
import com.effyshopping.driver.mobile.core.presentation.DriverGlyph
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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import com.effyshopping.driver.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverEdge
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverRows
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverSkeleton
import com.effyshopping.driver.mobile.core.presentation.DriverStopRow
import com.effyshopping.driver.mobile.core.presentation.LocalBarRoom
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.presentation.StatusBarOn
import com.effyshopping.driver.mobile.core.presentation.driverStep
import com.effyshopping.driver.mobile.core.presentation.timeText
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.features.account.EndShiftSheet
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckAnswer
import com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions
import com.effyshopping.driver.mobile.features.account.RouteLeft
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.presentation.routeLine
import com.effyshopping.driver.mobile.features.route.presentation.stopName
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_bell_off
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_info
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import com.effyshopping.driver.mobile.resources.lucide_navigation
import com.effyshopping.driver.mobile.resources.lucide_phone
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
 * waiting or done, blue on a route - with the one thing to do now; under it, the rest of the route and what was done.
 * Duty, the phone's lock and notifications are small, in the same place on every one.
 *
 * No currency, ever. Every number here is a count.
 */
@Composable
fun TodayScreen(
    driver: Driver,
    state: TodayUiState,
    onStartShift: () -> Unit,
    /** Asked for and confirmed here; carried out, and stopped when it must be, by whoever owns leaving. */
    onEndShift: () -> Unit,
    onRefresh: () -> Unit,
    onPull: suspend () -> Unit,
    /** The whole route. */
    onOpenRoute: () -> Unit,
    /** One stop; [scan] opens its scanner at once. */
    onOpenStop: (stopId: String, scan: Boolean) -> Unit,
    onNavigate: (String) -> Unit,
    banners: @Composable () -> Unit = {},
    /** Answer today's vehicle check. */
    onSubmitVehicleCheck: (List<VehicleCheckAnswer>) -> Unit = {},
    /** The notifications bell (110), with its unseen count. */
    bell: @Composable () -> Unit = {},
    /** 124: this is an Effy phone: its lock, and its name. */
    phone: PhoneActions? = null,
    onCallDispatch: (() -> Unit)? = null,
    /** Steps saved on this phone and not sent yet. */
    pendingUpdates: Int = 0,
    /** Handed down by the shell, which marks the tab bar with it. */
    home: HomeNow = rememberHomeNow(state),
) {
    var sheet by remember { mutableStateOf<TodaySheet?>(null) }
    val today = state.today
    val onDuty = state.dutyStatus == DutyStatus.ON_DUTY
    val block = home.block
    val working = state.isStartingShift
    val act: (HomeAction) -> Unit = { a ->
        when (a) {
            HomeAction.StartShift -> onStartShift()
            HomeAction.EndShift -> sheet = TodaySheet.EndShift
            HomeAction.Retry -> onRefresh()
            is HomeAction.OpenStop -> onOpenStop(a.stopId, a.kind != StopKind.RETURN)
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
        // Home is not a list: a scroll exactly its height lets a pull anywhere reach the refresh. The block's colour
        // behind it fills the gap a pull opens.
        Box(Modifier.fillMaxWidth().height(maxHeight / 2).background(block.tone.ground()))
        EffyPullToRefresh(onRefresh = onPull, modifier = Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                Column(Modifier.fillMaxWidth().height(this@BoxWithConstraints.maxHeight)) {
                    HomeBlockView(
                        block, onDuty, Modifier.weight(1f), busy = working,
                        onDutyPill = { sheet = TodaySheet.Shift }, onLock = phone?.lock, bell = bell, onAct = act, onNavigate = onNavigate,
                        onOpenRoute = onOpenRoute, onOpenStop = onOpenStop,
                    )
                    Column(Modifier.fillMaxWidth().heightIn(max = under).verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 4.dp + bar)) {
                        Column(Modifier.padding(horizontal = DriverEdge)) {
                            banners()
                            DriverMessage(state.message?.let { DriverSaid(it) }, Modifier.padding(vertical = 4.dp), centred = false)
                        }
                        when {
                            !onDuty -> WhereYouWork(driver, onCallDispatch)
                            state.vehicleCheck == VehicleCheckStatus.DUE -> Column(Modifier.padding(horizontal = DriverEdge)) {
                                VehicleCheckForm(state.isSubmittingCheck, onSubmitVehicleCheck)
                            }
                            today == null && state.loadFailed -> WhereYouWork(driver, onCallDispatch)
                            today == null -> TodaySkeleton()
                            else -> UnderTheBlock(state, today, onOpenRoute, onOpenStop) { WhereYouWork(driver, onCallDispatch) }
                        }
                    }
                }
            }
        }
    }
    when (sheet) {
        TodaySheet.Shift -> ShiftSheet(driver, phone, onEndShift = { sheet = TodaySheet.EndShift }, onDismiss = { sheet = null })
        TodaySheet.EndShift -> EndShiftSheet(
            phone?.phoneName, today?.current?.let { RouteLeft(it.status == RouteStatus.STARTED, it.toDo.size) }, pendingUpdates,
            onConfirm = { sheet = null; onEndShift() }, onDismiss = { sheet = null },
        )
        null -> Unit
    }
}

private enum class TodaySheet { Shift, EndShift }

/** The Home block's keys (72dp): a continuous corner a step rounder than a control. */
private val KeyShape = com.effyshopping.mobile.kit.ui.EffySquircleShape(20.dp)
private val Veil: Color get() = EffyRoles.blockInk.copy(alpha = 0.18f)

@Composable
private fun HomeBlockView(
    block: HomeBlock, onDuty: Boolean, modifier: Modifier, busy: Boolean,
    onDutyPill: () -> Unit, onLock: (() -> Unit)?, bell: @Composable () -> Unit, onAct: (HomeAction) -> Unit, onNavigate: (String) -> Unit,
    onOpenRoute: () -> Unit, onOpenStop: (stopId: String, scan: Boolean) -> Unit,
) {
    val still = LocalReducedMotion.current
    val ground by animateColorAsState(block.tone.ground(), if (still) snap() else tween(420), label = "ground")
    Box(modifier.fillMaxWidth().background(ground).statusBarsPadding()) {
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
                        .then((b.action as? HomeAction.OpenStop)?.let { a -> Modifier.clickable(role = Role.Button, onClickLabel = "Open it") { onOpenStop(a.stopId, false) } } ?: Modifier)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    b.kicker?.let { Kicker(it, if (b.opensRoute) onOpenRoute else null) }
                    BigWords(b.big)
                    if (b.lines.isNotEmpty()) {
                        Text(b.lines.joinToString("\n"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium, color = EffyRoles.blockInk)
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
    HomeAction.StartShift -> "Start shift" to Res.drawable.lucide_power
    HomeAction.EndShift -> SharedPhoneWords.of("endShift.button") to Res.drawable.lucide_log_out
    HomeAction.Retry -> "Try again" to Res.drawable.lucide_refresh_cw
    is HomeAction.OpenStop -> when (kind) {
        StopKind.PICKUP -> "Scan bags"
        StopKind.DROP -> "I'm here - scan"
        StopKind.RETURN -> "Hand the bags back"
    } to if (kind == StopKind.RETURN) Res.drawable.lucide_warehouse else Res.drawable.lucide_scan_line
}

/** Where in the route this is - and the way to the whole of it, with every stop. */
@Composable
private fun Kicker(words: String, onOpenRun: (() -> Unit)?) {
    // A full touch target, its spare room above: the words stay close to what they introduce.
    Box(
        onOpenRun?.let { Modifier.clip(DriverShape.compact).clickable(role = Role.Button, onClickLabel = "Open the route", onClick = it).heightIn(min = DriverSize.target) } ?: Modifier,
        contentAlignment = Alignment.BottomStart,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(words, style = MaterialTheme.typography.titleMedium, color = EffyRoles.blockInk)
            if (onOpenRun != null) DriverIcon(Res.drawable.lucide_chevron_right, size = 20.dp, tint = EffyRoles.blockInk)
        }
    }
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
            .semantics(mergeDescendants = true) { if (onDuty) contentDescription = "On shift. Tap to end it." }.padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ShiftDot(onDuty, if (onDuty) EffyRoles.blockOn else EffyRoles.blockInk.copy(alpha = 0.8f))
        Text(if (onDuty) "On shift" else "Off shift", style = MaterialTheme.typography.titleSmall, color = EffyRoles.blockInk)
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
        Text(label, style = MaterialTheme.typography.headlineSmall, color = ink, textAlign = TextAlign.Center)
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
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    DriverSkeleton(Modifier.fillMaxWidth(0.6f))
                    DriverSkeleton(Modifier.fillMaxWidth(0.4f), height = 12.dp)
                }
            }
        }
    }
}

@Composable
private fun WhereYouWork(driver: Driver, onCallDispatch: (() -> Unit)?) {
    DriverRows(inset = DriverEdge) {
        listOfNotNull(driver.vehicle.type, driver.vehicle.plate).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null }
            ?.let { DriverListRow(it, Res.drawable.lucide_truck) }
        onCallDispatch?.let { DriverListRow("Call dispatch", Res.drawable.lucide_phone, onClick = it) }
    }
}

/** What comes after the one thing to do now: the rest of the route, and the routes finished today. */
@Composable
private fun UnderTheBlock(
    state: TodayUiState, today: RouteToday,
    onOpenRoute: () -> Unit, onOpenStop: (String, Boolean) -> Unit,
    whereYouWork: @Composable () -> Unit,
) {
    Column(Modifier.padding(horizontal = DriverEdge)) {
        if (state.vehicleCheck == VehicleCheckStatus.UNSAFE) {
            DriverAlert(
                DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = "Your vehicle check found something unsafe",
                description = "Dispatch has been told. You'll get a route once it's fixed and cleared.",
            )
        }
        if (today.stale) {
            Text("Last loaded copy - changes since then won't show.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    val route = today.current
    // The first stop is the block's; the rest of the route heads the list.
    val after = route?.toDo?.drop(1).orEmpty()
    if (route != null) {
        DriverListLabel("Route ${route.number} · ${routeLine(route)}", Modifier.padding(top = 8.dp))
        after.take(4).forEachIndexed { i, s ->
            DriverStopRow(
                number = if (s.kind == StopKind.RETURN) null else route.positionOf(s).first,
                title = stopName(s),
                meta = s.address?.let { "${it.suburb} ${it.postcode}" } ?: s.warehouseAddress,
                last = i == after.take(4).lastIndex,
                icon = if (s.kind == StopKind.RETURN) Res.drawable.lucide_warehouse else null,
                onClick = { onOpenStop(s.stopId, false) },
            )
        }
        DriverRows(inset = DriverEdge) {
            DriverListRow("See the whole route", Res.drawable.lucide_map_pin, meta = "${route.toDo.size} to go · ${route.dropsDone} delivered", onClick = onOpenRoute)
        }
    }
    if (today.finished.isNotEmpty()) {
        DriverListLabel("Done today", Modifier.padding(top = 16.dp))
        today.finished.forEach { r ->
            DriverStopRow(
                null, "Route" + (r.runTime?.let { " · run $it" } ?: ""),
                listOfNotNull("${r.delivered} delivered", "${r.failed} not delivered".takeIf { r.failed > 0 }, "${(r.lengthKm * 10).toLong() / 10.0} km").joinToString(" · "),
                last = true, done = true,
            )
        }
    }
    if (route == null) whereYouWork()
    if (route == null && today.nextRunTime == null) NotificationsOff()
}

@Composable
private fun TextLink(label: String, onClick: () -> Unit) {
    Text(
        label, style = MaterialTheme.typography.titleSmall, color = EffyRoles.link,
        modifier = Modifier.clickable(role = Role.Button, onClick = onClick).padding(vertical = 12.dp),
    )
}

/** The shift pill, tapped. A shift has one way on from here: it is ended. */
@Composable
private fun ShiftSheet(driver: Driver, phone: PhoneActions?, onEndShift: () -> Unit, onDismiss: () -> Unit) {
    DriverSheet(
        title = "You're on shift", glyph = DriverGlyph.Truck,
        description = listOfNotNull(driver.vehicle.type, driver.vehicle.plate).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null },
        onDismiss = onDismiss,
    ) {
        DriverButton(SharedPhoneWords.of("endShift.button"), onClick = onEndShift, icon = Res.drawable.lucide_log_out, modifier = Modifier.fillMaxWidth())
        if (phone != null) {
            DriverButton(
                SharedPhoneWords.of("account.lock"), onClick = { onDismiss(); phone.lock() }, icon = Res.drawable.lucide_lock,
                style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun NotificationsOff() {
    val turnOn = rememberTurnOnNotifications() ?: return
    DriverListRow(
        "Notifications are off", Res.drawable.lucide_bell_off, meta = "You won't hear about new work while the app is closed.", tint = EffyRoles.problem, onClick = turnOn,
    )
}
