package com.effyshopping.driver.mobile.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.driver.mobile.core.config.AppConfig
import com.effyshopping.driver.mobile.core.nav.AccountRoot
import com.effyshopping.driver.mobile.core.nav.AvatarRoute
import com.effyshopping.driver.mobile.core.nav.DriverDocumentRoute
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.nav.HelpRoute
import com.effyshopping.driver.mobile.core.nav.YourDataRoute
import com.effyshopping.driver.mobile.features.account.YourDataScreen
import com.effyshopping.driver.mobile.core.nav.HistoryDetailRoute
import com.effyshopping.driver.mobile.core.nav.HistoryRoot
import com.effyshopping.driver.mobile.core.nav.InboxRoute
import com.effyshopping.driver.mobile.features.inbox.domain.leadsSomewhere
import com.effyshopping.driver.mobile.core.nav.NotificationSettingsRoute
import com.effyshopping.driver.mobile.core.nav.PermissionDeniedRoute
import com.effyshopping.driver.mobile.core.nav.TodayRoot
import com.effyshopping.driver.mobile.core.nav.RouteRoute
import com.effyshopping.driver.mobile.core.nav.StopRoute
import com.effyshopping.driver.mobile.features.account.RouteLeft
import com.effyshopping.driver.mobile.features.route.domain.RouteStatus
import com.effyshopping.driver.mobile.features.route.domain.StopKind
import com.effyshopping.driver.mobile.features.route.presentation.DropScreen
import com.effyshopping.driver.mobile.features.route.presentation.PickupScreen
import com.effyshopping.driver.mobile.features.route.presentation.ReturnStopScreen
import com.effyshopping.driver.mobile.features.route.presentation.RouteScreen
import com.effyshopping.driver.mobile.features.route.presentation.RouteViewModel
import com.effyshopping.driver.mobile.core.nav.driverNavJson
import com.effyshopping.driver.mobile.core.nav.driverStartRoute
import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.phones.HandOverReason
import com.effyshopping.driver.mobile.core.platform.rememberSetAppBadge
import com.effyshopping.driver.mobile.core.presentation.DriverBannerState
import com.effyshopping.driver.mobile.core.presentation.DriverBanners
import com.effyshopping.driver.mobile.core.presentation.DriverSnack
import com.effyshopping.driver.mobile.core.presentation.DriverSnackbar
import com.effyshopping.driver.mobile.core.presentation.DriverStage
import com.effyshopping.driver.mobile.core.presentation.DriverTabBar
import com.effyshopping.driver.mobile.core.presentation.StatusBarOn
import com.effyshopping.driver.mobile.core.presentation.driverTabBarHeight
import com.effyshopping.driver.mobile.core.presentation.rememberLivePaused
import com.effyshopping.driver.mobile.core.push.DriverDestination
import com.effyshopping.driver.mobile.core.push.HeldOutcome
import com.effyshopping.driver.mobile.core.push.parseDriverDestination
import com.effyshopping.driver.mobile.core.push.verifiedDestinationOf
import com.effyshopping.driver.mobile.core.session.SessionState
import com.effyshopping.driver.mobile.core.theme.LocalEffyDark
import com.effyshopping.driver.mobile.features.account.AccountScreen
import com.effyshopping.driver.mobile.features.account.HelpScreen
import com.effyshopping.driver.mobile.features.documents.DriverDocumentScreen
import com.effyshopping.driver.mobile.features.avatar.presentation.avatarProblemOf
import com.effyshopping.mobile.kit.avatar.rememberAvatarChoice
import com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryDetailScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryViewModel
import com.effyshopping.driver.mobile.features.inbox.domain.TestResult
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxScreen
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxViewModel
import com.effyshopping.driver.mobile.features.inbox.presentation.NotificationSettingsScreen
import com.effyshopping.driver.mobile.features.onboarding.PermissionDeniedScreen
import com.effyshopping.driver.mobile.features.phone.presentation.LeaveAsk
import com.effyshopping.driver.mobile.features.phone.presentation.LeavingWindows
import com.effyshopping.driver.mobile.features.phone.presentation.rememberLeaving
import com.effyshopping.driver.mobile.features.today.presentation.rememberHomeNow
import com.effyshopping.driver.mobile.features.today.presentation.TodayScreen
import com.effyshopping.driver.mobile.features.today.presentation.TodayViewModel
import com.effyshopping.mobile.kit.live.LiveKind
import com.effyshopping.mobile.kit.live.LiveState
import com.effyshopping.mobile.kit.nav.rememberTabBackStacks
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * The signed-in driver shell: an adaptive bottom bar / navigation rail (mobile-kit) with three tabs
 * today, History, Account. Login-first: the whole shell is gated, so every tab is authenticated.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun DriverShell(
    container: AppContainer,
    session: SessionState.SignedIn,
    mapLauncher: com.effyshopping.driver.mobile.core.platform.MapLauncher =
        com.effyshopping.driver.mobile.core.platform.NoOpMapLauncher(),
    /** 124: what may be asked of an Effy phone; null on a personal one. */
    phone: com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions? = null,
) {
    val tabs = rememberTabBackStacks(
        tabs = DriverTab.entries.toList(),
        initialTab = DriverTab.TODAY,
        tabId = { it.name },
        tabById = DriverTab::valueOf,
        startRoute = ::driverStartRoute,
        json = driverNavJson,
    )
    val scope = rememberCoroutineScope()
    val appearanceMode by container.appearance.mode.collectAsState()
    var signingOut by remember { mutableStateOf(false) }
    // One snackbar for the whole shell, over the content and above the tab bar.
    var snack by remember { mutableStateOf<DriverSnack?>(null) }

    // A pushed screen goes back through the stage; this is Back from another tab's own screen.
    BackHandler(enabled = !tabs.canGoBack && tabs.currentTab != DriverTab.TODAY) {
        tabs.selectTab(DriverTab.TODAY)
    }

    // Which screen is up - its kind only, never the run or drop it is showing.
    val screenName = tabs.currentRoute::class.simpleName.orEmpty().removeSuffix("Route").removeSuffix("Root")
    LaunchedEffect(screenName) {
        if (screenName.isNotEmpty()) container.analyticsDriver.screen(screenName.lowercase())
    }

    // A tapped notification opens what it is about (109): Today, the account, or the route when it is still the driver's
    // current one; otherwise Today, which says what is theirs now (the fallback). Signed in,
    // it opens at once and the read is recorded in the background (it must work on a weak signal). A tap made while
    // signed out was held by App and is checked with the server first: only the recipient sees anything of it.
    // The work runs in `scope`, not the effects, because each effect restarts the moment it clears its value.
    val analyticsOn by container.analyticsConsent.collectAsState()
    /** Opens a destination from Today's root; `true` when it fell back to Today (the run is no longer theirs). */
    suspend fun navigateTo(destination: DriverDestination?): Boolean {
        tabs.selectTab(if (destination == DriverDestination.Account) DriverTab.ACCOUNT else DriverTab.TODAY)
        while (tabs.canGoBack) tabs.pop()
        var fellBack = false
        if (destination is DriverDestination.Route) {
            val today = runCatching { container.getRouteToday() }.getOrNull()
            // No longer theirs, or finished: Today says what is.
            if (today?.current?.routeId == destination.routeId) tabs.push(RouteRoute) else fellBack = true
        }
        return fellBack
    }
    suspend fun openFromPush(type: String, destination: DriverDestination?, notificationId: String?) {
        // Nowhere to go: it opens on its own in Notifications - the words are the point.
        if (notificationId != null && !leadsSomewhere(type, destination)) {
            navigateTo(DriverDestination.Today)
            tabs.push(InboxRoute)
            container.inboxOpen.value = notificationId
            container.analyticsDriver.capture(AnalyticsEvent.NotificationOpened(type, fallback = false))
            return
        }
        val fellBack = navigateTo(destination)
        container.analyticsDriver.capture(AnalyticsEvent.NotificationOpened(type, fallback = fellBack))
    }
    val inboxCount by container.inboxBadge.count.collectAsState()
    // 116 FR-015: while the app is open the icon follows the bell (only from a count actually read).
    val setAppBadge = rememberSetAppBadge()
    val clearAppBadge = { setAppBadge(0) }
    val badgeKnown by container.inboxBadge.known.collectAsState()
    LaunchedEffect(inboxCount, badgeKnown) { if (badgeKnown) setAppBadge(inboxCount) }
    val openedNotification by container.openedNotification.collectAsState()
    LaunchedEffect(openedNotification) {
        val opened = openedNotification ?: return@LaunchedEffect
        container.openedNotification.value = null
        scope.launch {
            openFromPush(opened.type, parseDriverDestination(opened.destination), opened.notificationId)
            opened.notificationId?.let { container.notifications.markRead(it) }
        }
    }
    val pendingOpen by container.pendingOpen.collectAsState()
    LaunchedEffect(pendingOpen) {
        val held = pendingOpen ?: return@LaunchedEffect
        container.pendingOpen.value = null
        scope.launch {
            when (val outcome = verifiedDestinationOf(held, container.notifications)) {
                is HeldOutcome.Open -> openFromPush(held.type, outcome.destination, held.notificationId)
                HeldOutcome.Drop -> Unit
            }
        }
    }

    // A shift is started, and ended: there is nothing between. On an Effy phone ending it also hands the phone over.
    val shiftVm = viewModel(key = "today") { newTodayVm(container, session) }
    val shift by shiftVm.state.collectAsState()
    val home = rememberHomeNow(shift)
    val personal = rememberLeaving(container::endShiftHere, onDone = shiftVm::shiftEnded)
    val endShift: () -> Unit = {
        container.analyticsDriver.capture(AnalyticsEvent.DutyToggled(on = false))
        if (phone != null) phone.leave(true) else personal.start(LeaveAsk(HandOverReason.END_SHIFT, endsShift = true))
    }

    val screen: @Composable (com.effyshopping.mobile.kit.nav.AppNavKey) -> Unit = { route ->
        // Today's block has its own ground under the clock; every other screen is the page's. Said by the screen that is
        // arriving, at once, not by the one that is leaving when it has gone.
        if (route != TodayRoot) StatusBarOn(LocalEffyDark.current)
        when (route) {
            TodayRoot -> {
                val vm = shiftVm
                // Fallback only - the driver's own writes already re-read Today (`WorkChanges`); this
                // catches anything that slipped past it (a write made before the app last closed, say).
                LaunchedEffect(Unit) { vm.shown() }
                val pendingSteps by container.offlineQueue.pending.collectAsState()
                val pendingProofs by container.proofOutbox.pending.collectAsState()
                TodayScreen(
                    driver = session.driver,
                    state = shift,
                    home = home,
                    onStartShift = {
                        container.analyticsDriver.capture(AnalyticsEvent.DutyToggled(on = true))
                        vm.startShift()
                    },
                    onEndShift = endShift,
                    onRefresh = vm::refresh,
                    onPull = vm::refreshQuietly,
                    onSubmitVehicleCheck = vm::submitVehicleCheck,
                    onNavigate = { address -> mapLauncher.navigateTo(address) },
                    onOpenRoute = {
                        shift.today?.current?.let { container.analyticsDriver.capture(AnalyticsEvent.RouteOpened(it.routeId)) }
                        tabs.push(RouteRoute)
                    },
                    onOpenStop = { stopId, scan -> tabs.push(StopRoute(stopId, scan)) },
                    banners = {
                        ConnectionBanners(container, offline = shift.offline, syncedAt = shift.syncedAtEpochMillis, onRefresh = vm::refresh, onDial = mapLauncher::dial)
                    },
                    bell = {
                        InboxBell(inboxCount, onClick = { tabs.push(InboxRoute) })
                    },
                    phone = phone,
                    pendingUpdates = pendingSteps.size + pendingProofs.size,
                    onCallDispatch = AppConfig.dispatchPhone?.let { number -> { mapLauncher.dial(number) } },
                )
            }

            InboxRoute -> {
                val vm = viewModel(key = "inbox") {
                    InboxViewModel(
                        inbox = container.inbox,
                        liveChanges = container.live.changes(LiveKind.INBOX),
                        onCount = container.inboxBadge::set,
                        track = container.analyticsDriver::capture,
                        clearAppBadge = clearAppBadge,
                    )
                }
                val st by vm.state.collectAsState()
                val openId by container.inboxOpen.collectAsState()
                InboxScreen(
                    state = st,
                    onBack = { tabs.pop() },
                    onRetry = vm::load,
                    onTab = vm::selectTab,
                    onLoadMore = vm::loadMore,
                    onTap = { item ->
                        vm.opened(item)
                        item.destination?.let { d -> scope.launch { navigateTo(d) } }
                    },
                    onRead = vm::opened,
                    onSwiped = { row ->
                        (if (st.archivedView) vm.restore(row) else vm.archive(row))?.let { moved ->
                            val words = if (moved.archived) "Notification archived" else "Moved back to Notifications"
                            snack = DriverSnack(words, actionLabel = "Undo", onAction = { vm.undo(moved) })
                        }
                    },
                    onMarkAllRead = vm::markAllRead,
                    onRefresh = vm::refresh,
                    onSettings = { tabs.push(NotificationSettingsRoute) },
                    openId = openId,
                    onOpenShown = { container.inboxOpen.value = null },
                )
            }

            NotificationSettingsRoute -> {
                var sending by remember { mutableStateOf(false) }
                var result by remember { mutableStateOf<TestResult?>(null) }
                NotificationSettingsScreen(
                    onBack = { tabs.pop() },
                    backLabel = if (tabs.currentTab == DriverTab.ACCOUNT) "Account" else "Back",
                    sending = sending,
                    result = result,
                    onSendTest = {
                        sending = true
                        scope.launch {
                            result = container.inbox.sendTest()
                            sending = false
                            container.analyticsDriver.capture(
                                com.effyshopping.driver.mobile.core.observability.AnalyticsEvent.TestNotificationSent(result!!.name.lowercase()),
                            )
                        }
                    },
                )
            }

            AvatarRoute -> {
                val vm = rememberAvatarChoice("avatar", save = { container.session.onRecord(container.chooseAvatar(it)) }, problemOf = ::avatarProblemOf)
                val st by vm.state.collectAsState()
                // Saved: back to Account, which already shows it. Leaving resets the choice (rememberAvatarChoice).
                LaunchedEffect(st.saved) { if (st.saved) tabs.pop() }
                ChooseAvatarScreen(session.driver.avatar, st, onChoose = vm::choose, onMoved = vm::clearProblem, onBack = { tabs.pop() })
            }

            RouteRoute -> {
                val vm = viewModel(key = "route") { newRouteVm(container) }
                val st by vm.state.collectAsState()
                LaunchedEffect(Unit) { vm.shown() }
                RouteScreen(st, onBack = { tabs.pop() }, onRetry = vm::load, onOpenStop = { stopId, scan -> tabs.push(StopRoute(stopId, scan)) })
            }
            is StopRoute -> {
                val vm = viewModel(key = "route") { newRouteVm(container) }
                val st by vm.state.collectAsState()
                LaunchedEffect(route.stopId) { vm.shown() }
                val current = st.route
                val stop = current?.stop(route.stopId)
                val back: () -> Unit = { vm.clearMessage(); tabs.pop() }
                when {
                    current == null || stop == null -> RouteScreen(st, onBack = back, onRetry = vm::load, onOpenStop = { id, scan -> tabs.pop(); tabs.push(StopRoute(id, scan)) })
                    stop.kind == StopKind.PICKUP -> {
                        // Picked up: back to where they came from, which shows the next stop.
                        val done = st.done?.takeIf { it.stopId == stop.stopId }
                        LaunchedEffect(done) {
                            if (done != null) {
                                container.analyticsDriver.capture(AnalyticsEvent.PickupCompleted(stop.pickupBags.size - stop.bagCount))
                                vm.doneShown()
                                tabs.pop()
                            }
                        }
                        PickupScreen(
                            current, stop, st, startScanning = route.scan, onBack = back,
                            onArrive = { vm.arrive(stop.stopId) },
                            onPickup = { missing -> vm.pickup(stop.stopId, missing) },
                            onNavigate = mapLauncher::navigateTo,
                        )
                    }
                    stop.kind == StopKind.DROP -> DropScreen(
                        current, stop, st, startScanning = route.scan, onBack = back,
                        onArrive = { vm.arrive(stop.stopId) },
                        onDeliver = { method, bytes, note, handed ->
                            container.analyticsDriver.capture(AnalyticsEvent.DropDelivered(method.name.lowercase()))
                            vm.deliver(stop.stopId, method, bytes, note, handed)
                        },
                        onFail = { reason, note, photo ->
                            container.analyticsDriver.capture(AnalyticsEvent.DropFailed(reason.name.lowercase()))
                            vm.fail(stop.stopId, reason, note, photo)
                        },
                        onNavigate = mapLauncher::navigateTo,
                        onDial = mapLauncher::dial,
                        onNext = { id -> tabs.pop(); tabs.push(StopRoute(id)) },
                        onDoneShown = vm::doneShown,
                        onCallDispatch = AppConfig.dispatchPhone?.let { number -> { mapLauncher.dial(number) } },
                    )
                    else -> ReturnStopScreen(current, stop, st, onBack = back, onNavigate = mapLauncher::navigateTo)
                }
            }

            HistoryRoot -> {
                val vm = viewModel(key = "history") { newHistoryVm(container) }
                val st by vm.state.collectAsState()
                androidx.compose.runtime.LaunchedEffect(Unit) { vm.load() }
                HistoryScreen(
                    state = st,
                    onOpenRoute = { routeId, title -> tabs.push(HistoryDetailRoute(routeId, title)) },
                    onRefresh = vm::load,
                    onPull = vm::reloadQuietly,
                    onLoadMore = vm::loadMore,
                )
            }
            is HistoryDetailRoute -> {
                val vm = viewModel(key = "history") { newHistoryVm(container) }
                val st by vm.state.collectAsState()
                androidx.compose.runtime.LaunchedEffect(route.routeId) { vm.loadRoute(route.routeId) }
                HistoryDetailScreen(state = st, title = route.title, onBack = { tabs.pop() }, onRetry = { vm.loadRoute(route.routeId) })
            }
            AccountRoot -> {
                val todayVm = viewModel(key = "today") { newTodayVm(container, session) }
                val todaySt by todayVm.state.collectAsState()
                val pending by container.offlineQueue.pending.collectAsState()
                val proofs by container.proofOutbox.pending.collectAsState()
                val updateAvailable by container.appUpdateGate.available.collectAsState()
                val updateOffered by container.appUpdateGate.updateOffered.collectAsState()
                AccountScreen(
                    // The duty row follows the toggle, not the value the session started with.
                    driver = session.driver.copy(dutyStatus = todaySt.dutyStatus),
                    appearanceMode = appearanceMode,
                    onAppearanceChange = container.appearance::setMode,
                    signingOut = signingOut,
                    onOpenHelp = { tabs.push(HelpRoute) },
                    onOpenYourData = { tabs.push(YourDataRoute) },
                    // 121: the version and the build number the update check compares, from version.properties.
                    appVersion = "${AppConfig.appVersion} (${AppConfig.appBuild})",
                    dispatchPhone = AppConfig.dispatchPhone,
                    onDial = mapLauncher::dial,
                    onOpenDocument = { tabs.push(DriverDocumentRoute(it)) },
                    updateAvailable = updateAvailable && updateOffered,
                    onUpdate = {
                        container.analyticsDriver.capture(
                            com.effyshopping.driver.mobile.core.observability.AnalyticsEvent.AppUpdateAction("available", "update"),
                        )
                        container.appUpdateGate.updateNow()
                    },
                    route = todaySt.today?.current?.let { RouteLeft(it.status == RouteStatus.STARTED, it.toDo.size) },
                    pendingUpdates = pending.size + proofs.size,
                    analyticsOn = analyticsOn,
                    onToggleAnalytics = { container.setAnalyticsConsent(!analyticsOn) },
                    onOpenDuty = { tabs.selectTab(DriverTab.TODAY) },
                    onStartShift = {
                        container.analyticsDriver.capture(AnalyticsEvent.DutyToggled(on = true))
                        todayVm.startShift()
                    },
                    onEndShift = endShift,
                    onOpenNotifications = { tabs.push(NotificationSettingsRoute) },
                    onChangeAvatar = { tabs.push(AvatarRoute) },
                    phone = phone,
                    onSignOut = {
                        if (!signingOut) {
                            signingOut = true
                            tabs.resetForSignOut(DriverTab.TODAY)
                            scope.launch {
                                container.session.signOutLocally()
                            }
                        }
                    },
                )
            }
            HelpRoute -> HelpScreen(
                driver = session.driver,
                onBack = { tabs.pop() },
                dispatchPhone = AppConfig.dispatchPhone,
                onDial = mapLauncher::dial,
                onOpenDocument = { tabs.push(DriverDocumentRoute(it)) },
                documents = container.legalDocuments.documents.collectAsState().value,
                webSiteHost = AppConfig.webSiteHost,
            )
            YourDataRoute -> YourDataScreen(
                onBack = { tabs.pop() },
                onOpenDocument = { tabs.push(DriverDocumentRoute(it)) },
                documents = container.legalDocuments.documents.collectAsState().value,
                webSiteHost = AppConfig.webSiteHost,
            )
            is DriverDocumentRoute -> DriverDocumentScreen(
                slug = route.slug,
                documents = container.legalDocuments,
                webSiteHost = AppConfig.webSiteHost,
                backLabel = "Back",
                onBack = { tabs.pop() },
                onOpenDocument = { tabs.push(DriverDocumentRoute(it)) },
            )
            PermissionDeniedRoute -> PermissionDeniedScreen(onBack = { tabs.pop() })

            // `ComingSoonScreen` is deleted: no destination in this app may
            // show a placeholder. This branch is unreachable - every AppNavKey above is
            // handled and RouteSerializerGuardTest enumerates them - so it renders nothing
            // rather than inventing a screen for a route that cannot occur.
            else -> Unit
        }
    }

    // The tab bar shows only on the three tab roots; every screen pushed from a tab is a full-screen inner view with its own
    // back bar (the redesign's navigation rule). How they change is the stage's.
    Box(Modifier.fillMaxSize()) {
        DriverStage(
            tab = tabs.currentTab.ordinal,
            stack = tabs.currentStack,
            onBack = { tabs.pop() },
            bar = { DriverTabBar(selected = tabs.currentTab, onSelect = tabs::selectTab) },
            screen = screen,
        )
        LeavingWindows(personal)
        DriverSnackbar(
            snack, onDismiss = { snack = null },
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = if (tabs.canGoBack) 0.dp else driverTabBarHeight()),
        )
    }
}

private fun newTodayVm(container: AppContainer, session: SessionState.SignedIn) = TodayViewModel(
    initialDuty = session.driver.dutyStatus,
    getToday = container.getRouteToday,
    startShift = container.startShift,
    newChangeId = container::newChangeId,
    syncFlush = { container.syncCoordinator.flush() },
    liveChanges = container.work.changes,
    initialVehicleCheck = session.driver.vehicleCheck,
    initialVehicleLabel = session.driver.vehicleLabel,
    submitCheck = { changeId, answers -> container.submitVehicleCheck(changeId, answers) },
    readMe = { container.readMe() },
    reportLocation = { wanted -> container.locationReporter.report(wanted) },
)

private fun newRouteVm(container: AppContainer) = RouteViewModel(
    getToday = container.getRouteToday,
    arriveAt = container.arriveAtStop,
    pickUp = container.pickUpAtStop,
    deliverDrop = container.deliverDrop,
    failDrop = container.failDrop,
    newChangeId = container::newChangeId,
    liveChanges = container.work.changes,
)

private fun newHistoryVm(container: AppContainer) = HistoryViewModel(
    container.getHistory, container.getHistoryRoute, container.work.changes,
)

/** The connection banners over Today: offline, waiting to send, refused, live updates paused. */
@Composable
private fun ConnectionBanners(container: AppContainer, offline: Boolean, syncedAt: Long?, onRefresh: () -> Unit, onDial: (String) -> Unit) {
    val pending by container.offlineQueue.pending.collectAsState()
    val proofs by container.proofOutbox.pending.collectAsState()
    val refused by container.offlineQueue.refused.collectAsState()
    val live by container.live.state.collectAsState()
    val paused = rememberLivePaused(live == LiveState.LIVE)
    DriverBanners(
        state = DriverBannerState(
            offline = offline,
            syncedAtEpochMillis = syncedAt,
            waitingLabels = pending.map { it.label },
            waitingProofs = proofs.size,
            refusedLabels = refused.map { it.label },
            livePaused = paused,
        ),
        onRefresh = onRefresh,
        onClearRefused = container.offlineQueue::clearRefused,
        onCallDispatch = AppConfig.dispatchPhone?.let { number -> { onDial(number) } },
    )
}
