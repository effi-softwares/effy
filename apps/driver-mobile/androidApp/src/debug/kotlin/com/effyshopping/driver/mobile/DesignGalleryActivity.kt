package com.effyshopping.driver.mobile

import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import com.effyshopping.driver.mobile.core.presentation.LocalStatusBarGround
import com.effyshopping.driver.mobile.core.presentation.StatusBarGround
import com.effyshopping.driver.mobile.core.platform.AndroidPlatformUiController
import androidx.compose.runtime.remember
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.foundation.background
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.Roster
import com.effyshopping.driver.mobile.core.phones.RosterPerson
import com.effyshopping.driver.mobile.core.phones.RosterPhone
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverTabBar
import com.effyshopping.driver.mobile.core.theme.AppearanceMode
import com.effyshopping.driver.mobile.core.theme.EffyTheme
import com.effyshopping.driver.mobile.features.account.AccountScreen
import com.effyshopping.driver.mobile.features.phone.presentation.RouteUnfinishedScreen
import com.effyshopping.driver.mobile.features.route.domain.BagState
import com.effyshopping.driver.mobile.features.route.domain.DropAddress
import com.effyshopping.driver.mobile.features.route.domain.DropBag
import com.effyshopping.driver.mobile.features.route.domain.DropOutcome
import com.effyshopping.driver.mobile.features.route.domain.FailureReason
import com.effyshopping.driver.mobile.features.route.domain.Handover
import com.effyshopping.driver.mobile.features.route.domain.HistoryDay
import com.effyshopping.driver.mobile.features.route.domain.HistoryStop
import com.effyshopping.driver.mobile.features.route.domain.PickupBag
import com.effyshopping.driver.mobile.features.route.domain.ProofMethod
import com.effyshopping.driver.mobile.features.route.domain.Route
import com.effyshopping.driver.mobile.features.route.domain.RouteHistory
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.RouteSummary
import com.effyshopping.driver.mobile.features.route.domain.RouteToday
import com.effyshopping.driver.mobile.features.route.domain.Stop
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.domain.StopState
import com.effyshopping.driver.mobile.features.route.domain.Storage
import com.effyshopping.driver.mobile.features.route.presentation.DropScreen
import com.effyshopping.driver.mobile.features.route.presentation.PickupScreen
import com.effyshopping.driver.mobile.features.route.presentation.ReturnStopScreen
import com.effyshopping.driver.mobile.features.route.presentation.RouteScreen
import com.effyshopping.driver.mobile.features.route.presentation.RouteUiState
import com.effyshopping.driver.mobile.features.route.presentation.StepDone
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import com.effyshopping.driver.mobile.features.history.presentation.HistoryDetailScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryUiState
import com.effyshopping.driver.mobile.features.phone.presentation.ChoosePin
import com.effyshopping.driver.mobile.features.phone.presentation.LeavingScreen
import com.effyshopping.driver.mobile.features.phone.presentation.Pause
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneReadyScreen
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneRemovedScreen
import com.effyshopping.driver.mobile.features.phone.presentation.PinLink
import com.effyshopping.driver.mobile.features.phone.presentation.PinLockedScreen
import com.effyshopping.driver.mobile.features.phone.presentation.PinPausedScreen
import com.effyshopping.driver.mobile.features.phone.presentation.PinScreen
import com.effyshopping.driver.mobile.features.phone.presentation.RefusedWorkScreen
import com.effyshopping.driver.mobile.features.phone.presentation.RosterScreen
import com.effyshopping.driver.mobile.features.phone.presentation.RosterUiState
import com.effyshopping.driver.mobile.features.phone.presentation.StartFailedScreen
import com.effyshopping.driver.mobile.features.today.presentation.TodayScreen
import com.effyshopping.driver.mobile.features.today.presentation.TodayUiState

/**
 * Debug only - the design gallery (092 rev 2). Renders one screen with sample data, chosen by the
 * `screen` extra, so it can be screenshotted and compared with `docs/reference-screens/Effy Driver
 * redesigns/`. `dark=true` for the dark appearance. Sample data lives here and nowhere in the app.
 */
class DesignGalleryActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        val screen = intent.getStringExtra("screen") ?: "today"
        val dark = intent.getStringExtra("dark") == "true"
        setContent {
            EffyTheme(mode = if (dark) AppearanceMode.Dark else AppearanceMode.Light) {
                val bar = remember { StatusBarGround() }
                val ui = remember { AndroidPlatformUiController(this, window) }
                val onDark = bar.dark ?: dark
                LaunchedEffect(onDark) { ui.applyAppearance(dark, false); ui.statusBarOn(onDark) }
                CompositionLocalProvider(LocalStatusBarGround provides bar) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { Gallery(screen) }
                }
            }
        }
    }
}

private val now = System.currentTimeMillis()

private val driver = Driver("d1", "Sam R.", "sam@example.com", Vehicle("Van", "ABC-123"), DutyStatus.ON_DUTY, avatar = "m02")

private fun pickupBag(code: String, order: String, storage: Storage = Storage.AMBIENT, state: BagState = BagState.TO_PICK_UP) = PickupBag("p-$code", code, order, storage, state)
private fun dropBag(code: String, storage: Storage = Storage.AMBIENT) = DropBag("p-$code", code, storage)
private fun address(street: String, suburb: String, postcode: String) = DropAddress("Alex Smith", "$street, $suburb VIC $postcode", suburb, postcode, "0400 000 000")

private val north = Stop(
    "s1", 1, StopKind.PICKUP, StopState.DONE, warehouseName = "Effy Warehouse North", warehouseAddress = "410 Sydney Rd, Brunswick VIC 3056",
    pickupBags = listOf(pickupBag("K7M3QX", "EF-20481", state = BagState.WITH_DRIVER), pickupBag("P2N8RT", "EF-20514", Storage.CHILLED, BagState.WITH_DRIVER)),
)
private val south = Stop(
    "s2", 2, StopKind.PICKUP, StopState.PENDING, warehouseName = "Effy Warehouse South", warehouseAddress = "88 Chapel St, Windsor VIC 3181",
    pickupBags = listOf(pickupBag("H4W9ZB", "EF-20530"), pickupBag("T6C2VD", "EF-20530", Storage.FROZEN), pickupBag("AAAAA2", "EF-20531")),
)
private val drop1 = Stop(
    "s3", 3, StopKind.DROP, StopState.PENDING, orderNumber = "EF-20481", address = address("12 Lygon St", "Carlton", "3053"),
    handover = Handover.LeaveAtDoor, instructionNote = "Side gate, code 2468. Leave by the blue door.", dropBags = listOf(dropBag("K7M3QX"), dropBag("P2N8RT", Storage.CHILLED)),
)
private val drop2 = Stop("s4", 4, StopKind.DROP, StopState.PENDING, orderNumber = "EF-20514", address = address("27 Rathdowne St", "Carlton", "3053"), dropBags = listOf(dropBag("H4W9ZB")))
private val drop3 = Stop(
    "s5", 5, StopKind.DROP, StopState.FAILED, orderNumber = "EF-20530", address = address("8 Scotchmer St", "Fitzroy North", "3068"),
    dropBags = listOf(dropBag("T6C2VD", Storage.FROZEN)), outcome = DropOutcome.Failed(FailureReason.NOBODY_HOME, "2026-12-19T05:10:00Z"),
)
private val back = Stop("s6", 6, StopKind.RETURN, StopState.PENDING, warehouseName = "Effy Warehouse South", warehouseAddress = "88 Chapel St, Windsor VIC 3181", bagsExpected = 1)
private val route = Route("r1", 2, "13:00", RouteStatus.STARTED, "ABC-123", true, true, 23.4, 95, 3, listOf(north, south, drop1, drop2, drop3, back))
private val finished = RouteSummary("r0", "2026-12-19", "11:30", "finished", 8, 1, 0, 31.2, 140)
private fun day(current: Route? = route, next: String? = "15:00", done: List<RouteSummary> = listOf(finished)) = RouteToday("2026-12-19", true, next, current, done, true)

@Composable
private fun Gallery(screen: String) {
    val noop: () -> Unit = {}
    val st = RouteUiState(today = day())
    when (screen) {
        "today", "today-drop", "today-return", "today-off", "today-next", "today-none", "today-done", "today-loading", "today-failed", "today-check" ->
            run {
                fun on(t: RouteToday?) = TodayUiState(dutyStatus = DutyStatus.ON_DUTY, today = t)
                val state = when (screen) {
                    "today-off" -> TodayUiState(dutyStatus = DutyStatus.OFF_DUTY)
                    "today-drop" -> on(day(route.copy(stops = route.stops.map { if (it.stopId == "s2") it.copy(state = StopState.DONE) else it })))
                    "today-return" -> on(day(route.copy(stops = route.stops.map { if (it.kind != StopKind.RETURN) it.copy(state = if (it.state == StopState.FAILED) it.state else StopState.DONE) else it })))
                    "today-next" -> on(day(current = null))
                    "today-none" -> on(day(current = null, next = null, done = emptyList()))
                    "today-done" -> on(day(current = null, next = null))
                    "today-loading" -> on(null)
                    "today-failed" -> on(null).copy(loadFailed = true)
                    "today-check" -> on(null).copy(vehicleCheck = com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus.DUE, vehicleLabel = "Van · ABC-123")
                    else -> on(day())
                }
                val home = com.effyshopping.driver.mobile.features.today.presentation.rememberHomeNow(state)
                WithBar(DriverTab.TODAY) {
                    TodayScreen(
                        driver = driver, state = state, home = home,
                        onStartShift = noop, onEndShift = noop, onRefresh = noop, onPull = {}, onOpenRoute = noop, onOpenStop = { _, _ -> }, onNavigate = {},
                        bell = { com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell(2, noop) }, phone = PhoneActions("Van 3 phone", noop, noop, {}), onCallDispatch = noop,
                    )
                }
            }
        "route" -> RouteScreen(st, noop, noop) { _, _ -> }
        "pickup" -> PickupScreen(route, south, st, false, noop, noop, {}, {})
        "scan-pickup" -> PickupScreen(route, south, st, true, noop, noop, {}, {})
        "drop" -> DropScreen(route, drop1, st, false, noop, noop, { _, _, _, _ -> }, { _, _, _ -> }, {}, {}, {}, noop, noop)
        "door-scan" -> DropScreen(route.copy(stops = route.stops.map { if (it.kind == StopKind.PICKUP) it.copy(state = StopState.DONE) else it }), drop1, st, true, noop, noop, { _, _, _, _ -> }, { _, _, _ -> }, {}, {}, {}, noop, noop)
        "delivered" -> DropScreen(route, drop1, st.copy(done = StepDone("s3", StopKind.DROP, false, method = ProofMethod.CONTACTLESS, note = "Left at: Front door", atEpochMillis = now)), false, noop, noop, { _, _, _, _ -> }, { _, _, _ -> }, {}, {}, {}, noop, noop)
        "not-delivered" -> DropScreen(route, drop1, st.copy(done = StepDone("s3", StopKind.DROP, true, reason = FailureReason.OTHER, note = "Building locked, no answer on intercom.", atEpochMillis = now)), false, noop, noop, { _, _, _, _ -> }, { _, _, _ -> }, {}, {}, {}, noop, noop)
        "return" -> ReturnStopScreen(route, back, st, noop, {})
        "history" -> WithBar(DriverTab.HISTORY) {
            Box {
                HistoryScreen(
                    HistoryUiState(days = listOf(HistoryDay("2026-12-19", listOf(finished)), HistoryDay("2026-12-18", listOf(finished.copy(routeId = "r-1", runTime = "13:00", failed = 0))))),
                    { _, _ -> }, noop, {}, noop,
                )
            }
        }
        "past-route" -> HistoryDetailScreen(
            HistoryUiState(
                detail = RouteHistory(
                    finished,
                    listOf(
                        HistoryStop("h1", 1, StopKind.PICKUP, StopState.DONE, "Effy Warehouse North", null, null, null, "2026-12-19T01:00:00Z"),
                        HistoryStop("h2", 2, StopKind.DROP, StopState.DONE, "Carlton", "EF-20481", DropOutcome.Delivered(ProofMethod.PHOTO, "2026-12-19T01:40:00Z"), null, null),
                        HistoryStop("h3", 3, StopKind.DROP, StopState.FAILED, "Fitzroy North", "EF-20530", DropOutcome.Failed(FailureReason.NOBODY_HOME, "2026-12-19T02:05:00Z"), null, null),
                        HistoryStop("h4", 4, StopKind.RETURN, StopState.DONE, "Effy Warehouse South", null, null, null, "2026-12-19T02:40:00Z"),
                    ),
                ),
            ),
            "Route · run 11:30", noop, noop,
        )
        "account" -> WithBar(DriverTab.ACCOUNT) {
            Box {
                AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, noop, "1.0", "0390000000", {}, {})
            }
        }
        // 125: choosing an avatar - the first time, changing it, and when it would not save.
        "avatar" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen(null, com.effyshopping.mobile.kit.avatar.AvatarChoiceState(), {}, noop)
        "avatar-change" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen("a01", com.effyshopping.mobile.kit.avatar.AvatarChoiceState(), {}, noop, onBack = noop)
        "avatar-offline" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen(
            "m03", com.effyshopping.mobile.kit.avatar.AvatarChoiceState(problem = com.effyshopping.mobile.kit.avatar.AvatarProblem.OFFLINE), {}, noop, onLater = noop,
        )
        "account-none" -> WithBar(DriverTab.ACCOUNT) { Box { AccountScreen(driver.copy(avatar = null), AppearanceMode.System, {}, false, noop, noop, noop, "1.0", "0390000000", {}, {}) } }
        "account-shared" -> WithBar(DriverTab.ACCOUNT) {
            Box {
                AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, noop, "1.0", "0390000000", {}, {}, phone = PhoneActions("Van 3 phone", noop, noop, {}))
            }
        }
        // 124: Effy phones
        "roster" -> RosterScreen(RosterUiState(Roster(RosterPhone("p", "Van 3 phone"), null, people), loading = false), "Van 3 phone", {}, noop, noop)
        "roster-loading" -> RosterScreen(RosterUiState(), "Van 3 phone", {}, noop, noop)
        "roster-offline" -> RosterScreen(RosterUiState(loading = false, failed = SharedPhoneWords.of("error.offline")), "Van 3 phone", {}, noop, noop)
        "pin" -> PinScreen(
            "482", {}, {}, null, title = "Sam R.", portrait = com.effyshopping.driver.mobile.features.phone.presentation.Portrait("w12"), phoneName = "Van 3 phone", onBack = noop,
            said = DriverSaid(SharedPhoneWords.triesLeft(3)), footer = { PinLink(SharedPhoneWords.of("pin.forgot"), noop) },
        )
        "pin-checking" -> PinScreen("482913", {}, {}, null, title = "Sam R.", portrait = com.effyshopping.driver.mobile.features.phone.presentation.Portrait("w12"), phoneName = "Van 3 phone", onBack = noop, busy = true, footer = { PinLink(SharedPhoneWords.of("pin.forgot"), noop) })
        "working" -> com.effyshopping.driver.mobile.core.presentation.DriverWorking()
        "pin-none" -> PinScreen("48", {}, {}, null, title = "T Van Driver", portrait = com.effyshopping.driver.mobile.features.phone.presentation.Portrait(null), phoneName = "Van 3 phone", onBack = noop, footer = { PinLink(SharedPhoneWords.of("pin.forgot"), noop) })
        "pin-good" -> PinScreen("482913", {}, {}, null, title = "Sam R.", portrait = com.effyshopping.driver.mobile.features.phone.presentation.Portrait("w12"), phoneName = "Van 3 phone", onBack = noop, busy = true, good = true)
        "pin-locked" -> PinLockedScreen(people[2], "Van 3 phone", noop, noop)
        "pin-paused" -> PinPausedScreen(Pause("11:24", 0.76f), "Van 3 phone", noop, noop)
        "choose" -> ChoosePin("Van 3 phone", onBack = null, onChosen = { kotlinx.coroutines.delay(2_500); PhoneAnswer.Ok(Unit) }, onDone = noop, onSwitch = noop)
        // In the window the lock and Change your PIN use: the inverse ground behind must not show at any edge.
        "sign-in-code" -> com.effyshopping.driver.mobile.features.auth.presentation.SignInScreen(
            com.effyshopping.driver.mobile.features.auth.presentation.AuthUiState(
                stage = com.effyshopping.driver.mobile.features.auth.presentation.AuthStage.Code, codeInput = "482", maskedDestination = "s•••@example.com", resendRemainingSeconds = 26,
            ),
            {}, {}, noop, noop, noop, { false }, onBackToRoster = noop,
        )
        // The real stage, with Today and the inbox: the bell pushes, Back goes back, the bar changes tab.
        "stage" -> {
            var tab by remember { mutableStateOf(DriverTab.TODAY) }
            var deep by remember { mutableStateOf(false) }
            com.effyshopping.driver.mobile.core.presentation.DriverStage(
                tab = tab.ordinal,
                stack = if (deep) listOf(tab.name, "inbox") else listOf(tab.name),
                onBack = { deep = false },
                bar = { DriverTabBar(tab, { tab = it }) },
            ) { route ->
                if (route != DriverTab.TODAY.name) com.effyshopping.driver.mobile.core.presentation.StatusBarOn(com.effyshopping.driver.mobile.core.theme.LocalEffyDark.current)
                when (route) {
                    "inbox" -> com.effyshopping.driver.mobile.features.account.HelpScreen(driver, { deep = false }, "0390000000", {}, {}, com.effyshopping.mobile.kit.legal.LegalDocsState.Loading, "")
                    DriverTab.TODAY.name -> TodayScreen(
                        driver, TodayUiState(dutyStatus = DutyStatus.ON_DUTY, today = day(current = null, next = null, done = emptyList())), noop, noop, noop, {}, noop, { _, _ -> }, {},
                        bell = { com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell(2, { deep = true }) }, onCallDispatch = noop,
                    )
                    DriverTab.ACCOUNT.name -> AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, noop, "1.0", "0390000000", {}, {})
                    else -> Box(Modifier.fillMaxSize())
                }
            }
        }
        // Before sign-in: the list, a PIN, and back.
        "steps" -> {
            var who by remember { mutableStateOf<RosterPerson?>(null) }
            com.effyshopping.driver.mobile.core.presentation.DriverSteps(who ?: "list", depth = { if (it == "list") 0 else 1 }) { at ->
                if (at is RosterPerson) {
                    PinScreen("", {}, {}, null, title = at.shortName, portrait = com.effyshopping.driver.mobile.features.phone.presentation.Portrait(at.avatar), phoneName = "Van 3 phone", onBack = { who = null })
                } else {
                    RosterScreen(RosterUiState(Roster(RosterPhone("p", "Van 3 phone"), null, people), loading = false), "Van 3 phone", { who = it }, noop, noop, arriving = false)
                }
            }
        }
        "over" -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.inverseSurface)) {
            com.effyshopping.driver.mobile.core.platform.FullScreenWindow { ChoosePin("Van 3 phone", onBack = noop, onChosen = { PhoneAnswer.Ok(Unit) }, onDone = noop) }
        }
        // Every moving glyph, ten moments of each.
        "glyphs" -> Column(Modifier.fillMaxSize().padding(top = 60.dp)) {
            com.effyshopping.driver.mobile.core.presentation.DriverGlyph.entries.forEach { g ->
                Row {
                    (0..10).forEach { i ->
                        Box(Modifier.padding(1.dp).size(34.dp).clip(androidx.compose.foundation.shape.CircleShape).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = androidx.compose.ui.Alignment.Center) {
                            com.effyshopping.driver.mobile.core.presentation.DriverGlyphAt(g, { i / 10f }, size = 18.dp)
                        }
                    }
                }
            }
        }
        "leaving" -> LeavingScreen(2, listOf("Delivered 14 Smith Street", "Vehicle check"), noop, noop)
        "route-unfinished" -> RouteUnfinishedScreen(noop)
        "not-ended" -> com.effyshopping.driver.mobile.features.phone.presentation.NotEndedScreen(noop, noop)
        "refused-work" -> RefusedWorkScreen(listOf("Delivered 14 Smith Street"), noop)
        "start-failed" -> StartFailedScreen(true, noop, noop)
        "account-refused" -> com.effyshopping.driver.mobile.features.auth.presentation.RefusedScreen(noop)
        "ready" -> PhoneReadyScreen("Van 3 phone", noop)
        "removed" -> PhoneRemovedScreen(noop)
        else -> Box(Modifier.fillMaxWidth())
    }
}

private val people = listOf(
    RosterPerson("d1", "Sam R.", "SR", "Route · 1:00 pm", true, false, "today", avatar = "w12"),
    RosterPerson("d2", "Priya K.", "PK", "Route · 3:00 pm", true, false, "today", avatar = "m05"),
    RosterPerson("d3", "Alex M.", "AM", "Route · 3:00 pm", true, true, "today", avatar = "a01"),
    RosterPerson("d4", "Jo T.", "JT", "Yesterday, 5:40 pm", false, false, "recent"),
)

/** A tab's own screen as the app shows it: on the stage, under the floating bar. */
@Composable
private fun WithBar(tab: DriverTab, content: @Composable () -> Unit) {
    com.effyshopping.driver.mobile.core.presentation.DriverStage(
        tab = tab.ordinal, stack = listOf(tab.name), onBack = {}, bar = { DriverTabBar(tab, {}) },
    ) { content() }
}
