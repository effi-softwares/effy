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
import com.effyshopping.driver.mobile.core.nav.CollectionRunRoute
import com.effyshopping.driver.mobile.core.nav.DeliveryRunRoute
import com.effyshopping.driver.mobile.core.nav.DriverDocumentRoute
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.nav.DropRoute
import com.effyshopping.driver.mobile.core.nav.HelpRoute
import com.effyshopping.driver.mobile.core.nav.YourDataRoute
import com.effyshopping.driver.mobile.features.account.YourDataScreen
import com.effyshopping.driver.mobile.core.nav.HistoryDetailRoute
import com.effyshopping.driver.mobile.core.nav.HistoryRoot
import com.effyshopping.driver.mobile.core.nav.HubCheckinRoute
import com.effyshopping.driver.mobile.core.nav.InboxRoute
import com.effyshopping.driver.mobile.features.inbox.domain.leadsSomewhere
import com.effyshopping.driver.mobile.core.nav.NotificationSettingsRoute
import com.effyshopping.driver.mobile.core.nav.PermissionDeniedRoute
import com.effyshopping.driver.mobile.core.nav.ReturnHubRoute
import com.effyshopping.driver.mobile.core.nav.ShopStopRoute
import com.effyshopping.driver.mobile.core.nav.TodayRoot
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
import com.effyshopping.driver.mobile.features.collection.presentation.CollectionRunScreen
import com.effyshopping.driver.mobile.features.collection.presentation.CollectionViewModel
import com.effyshopping.driver.mobile.features.collection.presentation.HubCheckinScreen
import com.effyshopping.driver.mobile.features.collection.presentation.ShopStopScreen
import com.effyshopping.driver.mobile.features.delivery.presentation.DeliveryRunScreen
import com.effyshopping.driver.mobile.features.delivery.presentation.DeliveryViewModel
import com.effyshopping.driver.mobile.features.delivery.presentation.DropScreen
import com.effyshopping.driver.mobile.features.delivery.presentation.ReturnHubScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryDetailScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryViewModel
import com.effyshopping.driver.mobile.features.inbox.domain.TestResult
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxScreen
import com.effyshopping.driver.mobile.features.inbox.presentation.InboxViewModel
import com.effyshopping.driver.mobile.features.inbox.presentation.NotificationSettingsScreen
import com.effyshopping.driver.mobile.features.manifest.presentation.LocalManifestOpened
import com.effyshopping.driver.mobile.features.onboarding.PermissionDeniedScreen
import com.effyshopping.driver.mobile.features.phone.presentation.LeaveAsk
import com.effyshopping.driver.mobile.features.phone.presentation.LeavingWindows
import com.effyshopping.driver.mobile.features.phone.presentation.rememberLeaving
import com.effyshopping.driver.mobile.features.today.domain.Phase
import com.effyshopping.driver.mobile.features.today.domain.TodayItem
import com.effyshopping.driver.mobile.features.today.presentation.mark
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

    // A tapped notification opens what it is about (109): Today, the account, or a round (backlog D4) when Today still
    // holds it, which also says its kind; otherwise Today, which says what is theirs now (the fallback). Signed in,
    // it opens at once and the read is recorded in the background (it must work on a weak signal). A tap made while
    // signed out was held by App and is checked with the server first: only the recipient sees anything of it.
    // The work runs in `scope`, not the effects, because each effect restarts the moment it clears its value.
    val analyticsOn by container.analyticsConsent.collectAsState()
    /** Opens a destination from Today's root; `true` when it fell back to Today (the run is no longer theirs). */
    suspend fun navigateTo(destination: DriverDestination?): Boolean {
        tabs.selectTab(if (destination == DriverDestination.Account) DriverTab.ACCOUNT else DriverTab.TODAY)
        while (tabs.canGoBack) tabs.pop()
        var fellBack = false
        if (destination is DriverDestination.Run) {
            val runId = destination.runId
            val today = runCatching { container.getToday() }.getOrNull()
            val phase = today?.let { t -> if (t.activeRunId == runId) t.phase else t.upcoming.firstOrNull { it.runId == runId }?.phase }
            when (phase) {
                Phase.COLLECTION -> tabs.push(CollectionRunRoute(runId))
                Phase.DELIVERY -> tabs.push(DeliveryRunRoute(runId))
                else -> fellBack = true // no longer theirs, or finished: Today says what is
            }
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
    val home = rememberHomeNow(session.driver, shift)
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
                    onOpenReturn = { runId, scan -> tabs.push(ReturnHubRoute(runId, scan)) },
                    onNavigate = { address -> mapLauncher.navigateTo(address) },
                    onOpenRun = { runId, phase ->
                        container.analyticsDriver.capture(
                            if (phase == Phase.COLLECTION) AnalyticsEvent.CollectionRunOpened(runId)
                            else AnalyticsEvent.DeliveryRunOpened(runId),
                        )
                        tabs.push(if (phase == Phase.COLLECTION) CollectionRunRoute(runId) else DeliveryRunRoute(runId))
                    },
                    onOpenItem = { item, scan ->
                        tabs.push(
                            when (item.kind) {
                                TodayItem.Kind.COLLECTION_STOP -> ShopStopRoute(item.runId, item.id, scan)
                                TodayItem.Kind.HUB_CHECKIN -> HubCheckinRoute(item.runId)
                                TodayItem.Kind.DELIVERY_DROP -> DropRoute(item.runId, item.id, scan)
                            },
                        )
                    },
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

            is CollectionRunRoute -> {
                val vm = viewModel(key = "coll-${route.runId}") { newCollectionVm(container, route.runId) }
                val st by vm.state.collectAsState()
                LaunchedEffect(route.runId) { vm.showRun() }
                CollectionRunScreen(
                    state = st,
                    hubName = session.driver.hub,
                    onBack = { tabs.pop() },
                    onOpenStop = { stopId -> tabs.push(ShopStopRoute(route.runId, stopId)) },
                    onCheckIn = { tabs.push(HubCheckinRoute(route.runId)) },
                    onRefresh = { vm.loadRun() },
                    onPull = vm::reloadRunQuietly,
                )
            }
            is ShopStopRoute -> {
                val vm = viewModel(key = "coll-${route.runId}") { newCollectionVm(container, route.runId) }
                val st by vm.state.collectAsState()
                // The ViewModel is keyed per run, so `loadStop` is what drops one stop's ticks when
                // a different stop opens - and keeps them when this one is come back to.
                LaunchedEffect(route.stopId) {
                    vm.showRun(quiet = true)
                    vm.loadStop(route.stopId)
                }
                CompositionLocalProvider(LocalManifestOpened provides manifestOpened(container, "pickup")) {
                    ShopStopScreen(
                        state = st,
                        position = st.run?.stops?.firstOrNull { it.stopId == route.stopId }?.sequence,
                        stopCount = st.run?.stops?.size ?: 0,
                        onBack = { tabs.pop() },
                        onCollect = {
                            vm.collect(route.stopId) {
                                container.analyticsDriver.capture(AnalyticsEvent.ShopStopCollected(route.runId))
                                snack = DriverSnack("Collected · ${st.stop?.shopName ?: "shop stop"}")
                                tabs.pop()
                            }
                        },
                        onScanCollect = { methods, missing ->
                            vm.collect(route.stopId, methods, missing) {
                                container.analyticsDriver.capture(AnalyticsEvent.ShopStopCollected(route.runId))
                                snack = DriverSnack("Collected · ${st.stop?.shopName ?: "shop stop"}")
                                tabs.pop()
                            }
                        },
                        onTogglePackage = vm::togglePackage,
                        onReport = vm::reportPackage,
                        onWithdrawReport = vm::withdrawReport,
                        onRetry = { vm.loadStop(route.stopId) },
                        onNavigate = { address -> mapLauncher.navigateTo(address) },
                        onCallDispatch = AppConfig.dispatchPhone?.let { number -> { mapLauncher.dial(number) } },
                        startScanning = route.scan,
                    )
                }
            }
            is HubCheckinRoute -> {
                val vm = viewModel(key = "coll-${route.runId}") { newCollectionVm(container, route.runId) }
                val st by vm.state.collectAsState()
                // Backlog F2 - after the system reclaims the app, this screen is restored on its own,
                // with no run screen before it to have loaded the counts.
                LaunchedEffect(route.runId) { vm.showRun(quiet = true) }
                val todayVm = viewModel(key = "today") { newTodayVm(container, session) }
                val todaySt by todayVm.state.collectAsState()
                HubCheckinScreen(
                    state = st,
                    hubName = session.driver.hub,
                    nextRun = todaySt.today?.nextDeliveryRun(route.runId),
                    hubAddress = session.driver.hubAddress,
                    hubTo = session.driver.hubDestination,
                    onNavigate = { address -> mapLauncher.navigateTo(address) },
                    onBack = { tabs.pop() },
                    onCheckIn = { handed, missing ->
                        container.analyticsDriver.capture(AnalyticsEvent.HubCheckedIn(route.runId))
                        vm.checkIn(handed, missing)
                    },
                    onDone = { while (tabs.canGoBack) tabs.pop() },
                )
            }
            is DeliveryRunRoute -> {
                val vm = viewModel(key = "del-${route.runId}") { newDeliveryVm(container, route.runId) }
                val st by vm.state.collectAsState()
                LaunchedEffect(route.runId) { vm.showRun() }
                LaunchedEffect(st.notice) {
                    st.notice?.let { snack = DriverSnack(it); vm.clearNotice() }
                }
                DeliveryRunScreen(
                    state = st,
                    hubName = session.driver.hub,
                    onBack = { tabs.pop() },
                    onOpenDrop = { dropId -> tabs.push(DropRoute(route.runId, dropId)) },
                    onRefresh = { vm.loadRun() },
                    onPull = vm::reloadRunQuietly,
                    onLoadVan = { handed, notLoaded -> vm.loadVan(handed, notLoaded) },
                    onOpenReturn = { scan -> tabs.push(ReturnHubRoute(route.runId, scan)) },
                )
            }
            is ReturnHubRoute -> {
                val vm = viewModel(key = "del-${route.runId}") { newDeliveryVm(container, route.runId) }
                val st by vm.state.collectAsState()
                LaunchedEffect(route.runId) { vm.showRun() }
                LaunchedEffect(st.notice) {
                    st.notice?.let { snack = DriverSnack(it); vm.clearNotice(); tabs.pop() }
                }
                ReturnHubScreen(
                    state = st,
                    hubName = session.driver.hub,
                    backLabel = if (tabs.currentStack.size > 2) "Run" else "Today",
                    startScanning = route.scan,
                    onBack = { tabs.pop() },
                    onNavigate = { address -> mapLauncher.navigateTo(address) },
                    onReturn = { handed -> vm.returnParcels(handed) },
                    hubAddress = session.driver.hubAddress,
                    hubTo = session.driver.hubDestination,
                )
            }
            is DropRoute -> {
                val vm = viewModel(key = "del-${route.runId}") { newDeliveryVm(container, route.runId) }
                val st by vm.state.collectAsState()
                LaunchedEffect(route.dropId) {
                    vm.showRun()
                    vm.loadDrop(route.dropId)
                }
                CompositionLocalProvider(LocalManifestOpened provides manifestOpened(container, "drop")) {
                    DropScreen(
                        state = st,
                        hubName = session.driver.hub,
                        onBack = { tabs.pop() },
                        onNavigate = { address -> mapLauncher.navigateTo(address) },
                        onCall = { phone -> mapLauncher.dial(phone) },
                        onDeliver = { method, bytes, note, handed ->
                            container.analyticsDriver.capture(AnalyticsEvent.DropCompleted(method.name.lowercase()))
                            vm.deliver(route.dropId, method, bytes, note, handed)
                        },
                        onFail = { reason, note, evidence -> vm.fail(route.dropId, reason, note, evidence) },
                        onNext = {
                            val next = vm.nextOpenDrop(route.dropId)
                            tabs.pop()
                            if (next != null) tabs.push(DropRoute(route.runId, next))
                        },
                        onBackToRun = { tabs.pop() },
                        onRetry = { vm.loadDrop(route.dropId) },
                        // The camera was refused: say what is lost and how to turn it back on.
                        onCameraDenied = { tabs.push(PermissionDeniedRoute) },
                        onCallDispatch = AppConfig.dispatchPhone?.let { number -> { mapLauncher.dial(number) } },
                        startScanning = route.scan,
                    )
                }
            }

            HistoryRoot -> {
                val vm = viewModel(key = "history") { newHistoryVm(container) }
                val st by vm.state.collectAsState()
                androidx.compose.runtime.LaunchedEffect(Unit) { vm.load() }
                HistoryScreen(
                    state = st,
                    onOpenDrop = { dropId -> tabs.push(HistoryDetailRoute("drop", dropId, "Delivery")) },
                    onOpenRun = { runId, title -> tabs.push(HistoryDetailRoute("run", runId, title)) },
                    onRefresh = vm::load,
                    onPull = vm::reloadQuietly,
                )
            }
            is HistoryDetailRoute -> {
                val vm = viewModel(key = "history") { newHistoryVm(container) }
                val st by vm.state.collectAsState()
                androidx.compose.runtime.LaunchedEffect(route.id) { vm.loadDetail(route.kind, route.id) }
                HistoryDetailScreen(
                    state = st, title = route.title, kind = route.kind, onBack = { tabs.pop() }, hubName = session.driver.hub,
                    onOpenDrop = { dropId -> tabs.push(HistoryDetailRoute("drop", dropId, "Delivery")) },
                )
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
                    hubDeskPhone = AppConfig.hubDeskPhone,
                    onDial = mapLauncher::dial,
                    onOpenDocument = { tabs.push(DriverDocumentRoute(it)) },
                    updateAvailable = updateAvailable && updateOffered,
                    onUpdate = {
                        container.analyticsDriver.capture(
                            com.effyshopping.driver.mobile.core.observability.AnalyticsEvent.AppUpdateAction("available", "update"),
                        )
                        container.appUpdateGate.updateNow()
                    },
                    outstandingWork = todaySt.today?.remainingCount,
                    parcelsToReturn = todaySt.today?.toReturn?.count,
                    pendingUpdates = pending.size + proofs.size,
                    analyticsOn = analyticsOn,
                    onToggleAnalytics = { container.setAnalyticsConsent(!analyticsOn) },
                    onOpenDuty = { tabs.selectTab(DriverTab.TODAY) },
                    onStartShift = {
                        container.analyticsDriver.capture(AnalyticsEvent.DutyToggled(on = true))
                        todayVm.startShift()
                    },
                    onEndShift = endShift,
                    packagesInVan = todaySt.today?.progress?.packagesInVan ?: 0,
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
                hubDeskPhone = AppConfig.hubDeskPhone,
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
            bar = { DriverTabBar(selected = tabs.currentTab, onSelect = tabs::selectTab, today = home.block.tone.mark()) },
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
    getToday = container.getToday,
    startShift = container.startShift,
    newChangeId = container::newChangeId,
    syncFlush = { container.syncCoordinator.flush() },
    liveChanges = container.work.changes,
    returnToHub = { runId, changeId -> container.returnToHub(runId, changeId) },
    initialVehicleCheck = session.driver.vehicleCheck,
    initialVehicleLabel = session.driver.vehicleLabel,
    submitCheck = { changeId, answers -> container.submitVehicleCheck(changeId, answers) },
    readMe = { container.readMe() },
    getHistory = { container.getHistory() },
)

/**
 * The delivery run that follows a collection run, in the words the check-in screen says it:
 * "Your delivery run opens at 3:15 pm" / "finish by 6 pm · 7 drops · it's on Today".
 */
private fun com.effyshopping.driver.mobile.features.today.domain.Today.nextDeliveryRun(collectionRunId: String): Pair<String, String>? {
    val current = activeRunId?.takeIf { it != collectionRunId && phase == Phase.DELIVERY }
    if (current != null) {
        val title = opening?.let { "Your delivery run opens at ${it.label}" } ?: "Your delivery run is ready"
        return title to listOfNotNull(dueLabel?.let { "finish by $it" }, "$remainingCount ${if (remainingCount == 1) "drop" else "drops"}", "it's on Today").joinToString(" · ")
    }
    val next = upcoming.firstOrNull { it.phase == Phase.DELIVERY } ?: return null
    val title = next.opening?.let { "Your delivery run opens at ${it.label}" } ?: "Your delivery run is ready"
    return title to "finish by ${next.dueLabel} · ${next.stopCount} ${if (next.stopCount == 1) "drop" else "drops"} · it's on Today"
}

private fun newHistoryVm(container: AppContainer) = HistoryViewModel(
    container.getHistory, container.getHistoryDetail, container.work.changes,
)

/** A driver opened a package's item list on [surface] (`pickup` | `drop`). No item, no order. */
private fun manifestOpened(container: AppContainer, surface: String): (Boolean, Int) -> Unit =
    { hasCold, lineCount -> container.analyticsDriver.capture(AnalyticsEvent.ManifestOpened(surface, hasCold, lineCount)) }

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

private fun newCollectionVm(container: AppContainer, runId: String) = CollectionViewModel(
    runId = runId,
    getRun = container.getCollectionRun,
    getStop = container.getShopStop,
    collectStop = container.collectStop,
    checkInHub = container.checkInHub,
    newChangeId = container::newChangeId,
    liveChanges = container.work.changes,
    drafts = container.stopDrafts,
    pendingChangeIds = container.offlineQueue.pending.map { list -> list.mapTo(mutableSetOf()) { it.changeId } },
)

private fun newDeliveryVm(container: AppContainer, runId: String) = DeliveryViewModel(
    runId = runId,
    getRun = container.getDeliveryRun,
    getDrop = container.getDrop,
    advanceDrop = container.advanceDrop,
    completeWithMedia = container.completeWithMedia,
    failDrop = container.failDrop,
    newChangeId = container::newChangeId,
    liveChanges = container.work.changes,
    returnToHub = container.returnToHub,
    loadVan = container.loadVan,
)

