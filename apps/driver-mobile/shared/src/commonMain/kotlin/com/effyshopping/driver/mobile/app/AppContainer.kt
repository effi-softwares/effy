package com.effyshopping.driver.mobile.app

import com.effyshopping.driver.mobile.core.auth.AuthDriver
import com.effyshopping.driver.mobile.core.config.AppConfig
import com.effyshopping.driver.mobile.core.http.createHttpClient
import com.effyshopping.driver.mobile.core.http.httpEngine
import com.effyshopping.driver.mobile.core.http.liveEngine
import com.effyshopping.driver.mobile.core.live.SignallingCollectionRepository
import com.effyshopping.driver.mobile.core.live.SignallingDeliveryRepository
import com.effyshopping.driver.mobile.core.live.SignallingDriverRepository
import com.effyshopping.driver.mobile.core.live.WorkChanges
import com.effyshopping.driver.mobile.core.observability.AnalyticsDriver
import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.observability.CrashReporter
import com.effyshopping.driver.mobile.core.observability.NoOpAnalyticsDriver
import com.effyshopping.driver.mobile.core.observability.NoOpCrashReporter
import com.effyshopping.driver.mobile.core.offline.LastCopies
import com.effyshopping.driver.mobile.core.offline.OfflineQueue
import com.effyshopping.driver.mobile.core.offline.ProofFiles
import com.effyshopping.driver.mobile.core.offline.ProofOutbox
import com.effyshopping.driver.mobile.core.offline.SettingsAppUpdateStore
import com.effyshopping.driver.mobile.core.offline.SyncCoordinator
import com.effyshopping.driver.mobile.core.offline.epochMillisNow
import com.effyshopping.driver.mobile.core.phones.HandOverResult
import com.effyshopping.driver.mobile.core.platform.Connectivity
import com.effyshopping.driver.mobile.core.platform.NoConnectivity
import com.effyshopping.driver.mobile.core.platform.platformTag
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.core.push.DeviceRepository
import com.effyshopping.driver.mobile.core.push.HttpDeviceRepository
import com.effyshopping.driver.mobile.core.push.NoOpPushTokenProvider
import com.effyshopping.driver.mobile.core.push.OpenedNotification
import com.effyshopping.driver.mobile.core.push.PushTokenProvider
import com.effyshopping.driver.mobile.core.session.SessionManager
import com.effyshopping.driver.mobile.core.session.SessionState
import com.effyshopping.driver.mobile.core.theme.AppearancePreferenceStore
import com.effyshopping.driver.mobile.features.auth.domain.ConfirmSignIn
import com.effyshopping.driver.mobile.features.auth.domain.RequestSignInCode
import com.effyshopping.driver.mobile.features.collection.data.HttpCollectionRepository
import com.effyshopping.driver.mobile.features.collection.data.SettingsStopDrafts
import com.effyshopping.driver.mobile.features.collection.domain.CheckInHub
import com.effyshopping.driver.mobile.features.collection.domain.CollectStop
import com.effyshopping.driver.mobile.features.collection.domain.CollectionRepository
import com.effyshopping.driver.mobile.features.collection.domain.GetCollectionRun
import com.effyshopping.driver.mobile.features.collection.domain.GetShopStop
import com.effyshopping.driver.mobile.features.collection.domain.StopDrafts
import com.effyshopping.driver.mobile.features.delivery.data.HttpDeliveryRepository
import com.effyshopping.driver.mobile.features.delivery.domain.AdvanceDrop
import com.effyshopping.driver.mobile.features.delivery.domain.CompleteWithMedia
import com.effyshopping.driver.mobile.features.delivery.domain.DeliveryRepository
import com.effyshopping.driver.mobile.features.delivery.domain.FailDrop
import com.effyshopping.driver.mobile.features.delivery.domain.GetDeliveryRun
import com.effyshopping.driver.mobile.features.delivery.domain.GetDrop
import com.effyshopping.driver.mobile.features.delivery.domain.LoadVan
import com.effyshopping.driver.mobile.features.delivery.domain.ReturnToHub
import com.effyshopping.driver.mobile.features.driver.data.HttpDriverRepository
import com.effyshopping.driver.mobile.features.driver.domain.DriverRepository
import com.effyshopping.driver.mobile.features.driver.domain.EndShift
import com.effyshopping.driver.mobile.features.driver.domain.GetDriverIdentity
import com.effyshopping.driver.mobile.features.driver.domain.StartShift
import com.effyshopping.driver.mobile.features.history.data.HttpHistoryRepository
import com.effyshopping.driver.mobile.features.history.domain.GetHistory
import com.effyshopping.driver.mobile.features.history.domain.GetHistoryDetail
import com.effyshopping.driver.mobile.features.history.domain.HistoryRepository
import com.effyshopping.driver.mobile.features.phone.presentation.LeaveAsk
import com.effyshopping.driver.mobile.features.today.data.HttpTodayRepository
import com.effyshopping.driver.mobile.features.today.domain.GetToday
import com.effyshopping.driver.mobile.features.today.domain.TodayRepository
import com.effyshopping.mobile.kit.live.KtorLiveTransport
import com.effyshopping.mobile.kit.live.LiveClient
import com.effyshopping.mobile.kit.live.LiveKind
import com.effyshopping.mobile.kit.live.fetchLiveDescriptor
import com.effyshopping.mobile.kit.update.AppUpdateGate
import com.effyshopping.mobile.kit.update.AppUpdateRepository
import com.effyshopping.mobile.kit.legal.LegalDocumentsRepository
import com.effyshopping.driver.mobile.core.offline.SettingsLegalDocumentsStore
import com.effyshopping.driver.mobile.core.observability.LegalDocumentsRejectedException
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.mobile.kit.update.StoreUpdater
import com.russhwolf.settings.Settings
import io.ktor.client.HttpClient
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch

/**
 * The one hand-wired dependency container (Principle VI - no DI framework); the whole graph is greppable
 * here, read top to bottom. The platform's [AuthDriver] is injected in (Amplify Android on Android, a
 * Swift driver on iOS). One client, for the driver API only (cross-pool isolation, Principle IV).
 *
 * Layered: data (repository, private) → domain (use cases) → presentation (ViewModels wire to use cases).
 */
class AppContainer(
    val authDriver: AuthDriver,
    // Observability + push, injected per platform (Android real, iOS NoOp until Swift bridges).
    val crashReporter: CrashReporter = NoOpCrashReporter,
    val analyticsDriver: AnalyticsDriver = NoOpAnalyticsDriver,
    val pushTokenProvider: PushTokenProvider = NoOpPushTokenProvider,
    // 121: the platform's way to update - Play In-App Updates on Android (AndroidStoreUpdater, attached by
    // MainActivity), the App Store app on iPhone (IosStoreUpdater).
    val storeUpdater: StoreUpdater,
    private val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
    debugLogging: Boolean = false,
    /**
     * The version the installed app reports about itself, read by each platform's entry point. Help
     * showed a version typed into the source ("0.1.0 (dev)") that no build had ever carried.
     */
    val appVersion: String? = null,
    /**
     * Where proof photos taken with no signal wait to be sent (backlog B3) - a directory the app owns,
     * per platform, so they survive the app being killed.
     */
    private val proofFiles: ProofFiles,
    /** Backlog C6 - the connection coming back sends what is waiting, without the driver doing anything. */
    val connectivity: Connectivity = NoConnectivity,
    // 124: what makes this phone an Effy phone - its key (Android Keystore, iOS Secure Enclave) - and what lets a locked
    // app check its driver's PIN with no signal. Neither does anything until back-office sets the phone up.
    private val phoneKey: com.effyshopping.driver.mobile.core.phones.PhoneKey = com.effyshopping.driver.mobile.core.phones.NoPhoneKey,
    private val pinVerifier: com.effyshopping.driver.mobile.core.phones.PinVerifier = com.effyshopping.driver.mobile.core.phones.NoPinVerifier,
    /** The phone's model and system, for back-office's list. */
    private val phoneModel: String? = null,
    private val phoneOs: String? = null,
) {
    // data
    private val driverClient by lazy {
        createHttpClient(
            AppConfig.driverApiBaseUrl,
            sessionProvider = { authDriver.currentSession() },
            debug = debugLogging,
            // A 401 or 403 mid-shift re-checks the session, so a driver disabled during a shift is
            // taken to the refusal screen on their next request (backlog C4).
            onRejected = { session.onRequestRejected() },
        )
    }

    /**
     * The live-update channel: tells the app when this driver's work is assigned, reassigned, withdrawn or
     * re-ordered, so Today and an open round re-read. Independent of push. Held only while foregrounded
     * and signed in (`LiveLifecycle` in [App]).
     */
    val live: LiveClient by lazy {
        LiveClient(
            scope = appScope,
            loadDescriptor = { fetchLiveDescriptor(driverClient, "driver/v1/live") },
            token = { authDriver.currentSession()?.accessToken },
            transport = KtorLiveTransport(liveEngine()),
        )
    }
    /**
     * Rev 2 - the one "work changed, read now" stream: the live channel's word, plus each write of
     * the driver's once the platform has it (the `Signalling…Repository` wrappers below and the sync
     * coordinator). Every ViewModel that shows work collects [WorkChanges.changes].
     */
    val work: WorkChanges by lazy { WorkChanges(live.changes(LiveKind.WORK)) }

    // Offline write queue + drain coordinator. Persisted; survives process death.
    val offlineQueue: OfflineQueue by lazy { OfflineQueue(Settings(), owner = ::signedInDriverId) }

    /** Whose work is being done and sent (124). */
    private fun signedInDriverId(): String? = (session.state.value as? SessionState.SignedIn)?.driver?.id

    /**
     * 121: the launch gate - is this build still allowed, and is there a newer one? One per process. It reads a public
     * file on the media CDN with its own plain client (no session): the check never needs sign-in. ⚠ The offline
     * queue's flush stays above the gate in App.kt, so work recorded without signal is still sent under the mandatory
     * screen.
     */
    val appUpdateGate: AppUpdateGate by lazy {
        AppUpdateGate(
            source = AppUpdateRepository(
                client = HttpClient(httpEngine()) { expectSuccess = false },
                url = AppConfig.appUpdatesUrl,
                store = SettingsAppUpdateStore(Settings()),
                now = ::epochMillisNow,
            ),
            updater = storeUpdater,
            build = AppConfig.appBuild,
            now = ::epochMillisNow,
            scope = appScope,
        )
    }
    /**
     * 128: the driver's documents (privacy notice, terms, handbook) - drawn in the app, readable offline, in the newest
     * published wording. Read from a public file on the media CDN with its own plain client (no session, nothing about
     * the driver), so it works on the sign-in screen. The phone's, not a driver's: it is not in [clearDriver]. Its copies
     * are read as soon as the app starts, then a newer set is asked for; App.kt asks again when the app comes back.
     */
    val legalDocuments: LegalDocumentsRepository = LegalDocumentsRepository(
        client = HttpClient(httpEngine()) { expectSuccess = false },
        url = AppConfig.legalDocumentsUrl,
        audience = "driver",
        builtIn = { Res.readBytes("files/legal-documents.json").decodeToString() },
        store = SettingsLegalDocumentsStore(Settings()),
        now = ::epochMillisNow,
        onRejected = { reason ->
            runCatching { analyticsDriver.capture(AnalyticsEvent.LegalDocumentsRejected(reason)) }
            runCatching { crashReporter.logNonFatal(LegalDocumentsRejectedException(reason), mapOf("reason" to reason)) }
        },
    ).also { repo -> appScope.launch { repo.load(); repo.refresh() } }

    /** Proof captured with no signal (backlog B3): the images live in [proofFiles], the list in settings. */
    val proofOutbox: ProofOutbox by lazy { ProofOutbox(Settings(), proofFiles, owner = ::signedInDriverId) }
    val syncCoordinator: SyncCoordinator by lazy {
        SyncCoordinator(
            driverClient, offlineQueue, proofOutbox,
            sendProofs = { httpDelivery.flushProofs() },
            onDelivered = { work.changed() },
        )
    }

    /** The driver record and Today, kept so the app opens with no signal (backlog C3). */
    private val lastCopies by lazy { LastCopies(Settings()) }
    // The three repositories that write are wrapped so each write that lands says so (092 rev 2).
    private val driver: DriverRepository by lazy { SignallingDriverRepository(HttpDriverRepository(driverClient, lastCopies), work) }
    private val today: TodayRepository by lazy { HttpTodayRepository(driverClient, lastCopies) }
    private val collection: CollectionRepository by lazy { SignallingCollectionRepository(HttpCollectionRepository(driverClient, offlineQueue), work) }
    private val delivery: DeliveryRepository by lazy { SignallingDeliveryRepository(httpDelivery, work) }
    private val httpDelivery: HttpDeliveryRepository by lazy {
        HttpDeliveryRepository(
            driverClient,
            offlineQueue,
            proofOutbox,
            // Only the phone can see this: the image goes straight to storage, so when the upload
            // fails the platform receives nothing at all.
            onProofUploadFailed = { reason -> analyticsDriver.capture(AnalyticsEvent.ProofUploadFailed(reason)) },
        )
    }
    private val historyRepo: HistoryRepository by lazy { HttpHistoryRepository(driverClient) }

    val appearance: AppearancePreferenceStore by lazy { AppearancePreferenceStore(Settings()) }

    // Kept on the phone: the stop in progress.
    val stopDrafts: StopDrafts by lazy { SettingsStopDrafts(Settings()) }

    // domain (use cases) - the layer ViewModels + SessionManager depend on
    val requestSignInCode by lazy { RequestSignInCode(authDriver) }
    val confirmSignIn by lazy { ConfirmSignIn(authDriver) }
    val getDriverIdentity by lazy { GetDriverIdentity(driver) }
    val startShift by lazy { StartShift(driver) }
    private val endShift by lazy { EndShift(driver) }
    val chooseAvatar by lazy { com.effyshopping.driver.mobile.features.driver.domain.ChooseAvatar(driver) }
    // The daily vehicle check, and the record read that tells when a dispatcher has cleared it.
    val submitVehicleCheck by lazy { com.effyshopping.driver.mobile.features.driver.domain.SubmitVehicleCheck(driver) }
    suspend fun readMe() = driver.me()
    val getToday by lazy { GetToday(today) }

    // collection
    val getCollectionRun by lazy { GetCollectionRun(collection) }
    val getShopStop by lazy { GetShopStop(collection) }
    val collectStop by lazy { CollectStop(collection) }
    val checkInHub by lazy { CheckInHub(collection) }

    // same-day delivery
    val getDeliveryRun by lazy { GetDeliveryRun(delivery) }
    val getDrop by lazy { GetDrop(delivery) }
    val advanceDrop by lazy { AdvanceDrop(delivery) }
    val completeWithMedia by lazy { CompleteWithMedia(delivery) }
    val failDrop by lazy { FailDrop(delivery) }
    val returnToHub by lazy { ReturnToHub(delivery) }
    val loadVan by lazy { LoadVan(delivery) }

    // history
    val getHistory by lazy { GetHistory(historyRepo) }
    val getHistoryDetail by lazy { GetHistoryDetail(historyRepo) }

    /**
     * A notification the driver tapped, waiting for the shell to act on it; null when there is none.
     * Set by the platform's entry point, cleared by the shell once it has gone where the tap leads.
     */
    val openedNotification = MutableStateFlow<OpenedNotification?>(null)

    /**
     * A notification tapped while signed out (109 FR-014), held IN MEMORY ONLY until someone signs in. The shell then
     * asks the server whether it is theirs before opening anything, and drops it otherwise. A closed app forgets it.
     */
    val pendingOpen = MutableStateFlow<OpenedNotification?>(null)

    /** A tapped notification with nowhere else to go: Notifications opens it once its list has it. */
    val inboxOpen = MutableStateFlow<String?>(null)

    /** Records a tapped notification as read, and answers whether it belongs to the signed-in driver. */
    val notifications: com.effyshopping.driver.mobile.core.push.NotificationRepository by lazy {
        com.effyshopping.driver.mobile.core.push.HttpNotificationRepository(driverClient)
    }

    /** The driver's notification inbox (110). */
    val inbox: com.effyshopping.driver.mobile.features.inbox.domain.InboxActions by lazy {
        com.effyshopping.driver.mobile.features.inbox.domain.InboxActions(
            com.effyshopping.driver.mobile.features.inbox.data.HttpInboxRepository(driverClient),
        )
    }

    /** The bell's number on Today: re-read on sign-in, on the live kind `inbox` and after any inbox action - never on a timer. */
    val inboxBadge: com.effyshopping.driver.mobile.core.push.InboxBadge by lazy {
        com.effyshopping.driver.mobile.core.push.InboxBadge(
            read = { inbox.unseenCount() },
            changes = live.changes(com.effyshopping.mobile.kit.live.LiveKind.INBOX),
            signedIn = session.state.map { it is com.effyshopping.driver.mobile.core.session.SessionState.SignedIn },
            scope = appScope,
        )
    }

    // app services / presentation wiring
    val session: SessionManager by lazy {
        SessionManager(authDriver, getDriverIdentity, appScope, onSignedOut = ::clearDriver, workChanges = merge(live.changes(LiveKind.WORK, LiveKind.PHONE), work.own))
    }

    /**
     * Everything the phone keeps FOR a driver, cleared on every way out (124): the next driver sees nothing of theirs.
     * Their unsent work stays, marked as theirs, until they sign in here again. ⚠ A new per-driver store belongs here.
     * What is left is the phone's own: its appearance, its analytics choice, and being an Effy phone.
     */
    private fun clearDriver() {
        lastCopies.clear()
        stopDrafts.clear()
        offlineQueue.clearRefused()
        openedNotification.value = null
        pendingOpen.value = null
        inboxOpen.value = null
        phones.forgetSignIn()
    }

    // ---- Effy phones (124) ----------------------------------------------------------------------------------

    /** Its own plain client: nobody is signed in when a roster or a PIN is asked for, and no answer ends a sign-in. */
    private val phoneClient by lazy { createHttpClient(AppConfig.driverApiBaseUrl, sessionProvider = { null }, debug = debugLogging) }

    @OptIn(ExperimentalUuidApi::class)
    val phones: com.effyshopping.driver.mobile.core.phones.PhoneManager by lazy {
        com.effyshopping.driver.mobile.core.phones.PhoneManager(
            store = com.effyshopping.driver.mobile.core.phones.PhoneStore(Settings()),
            key = phoneKey,
            verifier = pinVerifier,
            api = com.effyshopping.driver.mobile.core.phones.HttpPhoneApi(
                plain = phoneClient,
                signedIn = driverClient,
                signer = com.effyshopping.driver.mobile.core.phones.PhoneSigner(
                    phoneKey, nowSeconds = { nowEpochMillis() / 1000 }, nonce = { Uuid.random().toHexString() },
                ),
            ),
            auth = authDriver,
            facts = { com.effyshopping.driver.mobile.core.phones.PhoneFacts(platformTag(), phoneModel, phoneOs, appVersion) },
            now = ::nowEpochMillis,
        )
    }

    private val handOverSteps: com.effyshopping.driver.mobile.core.phones.HandOver by lazy {
        com.effyshopping.driver.mobile.core.phones.HandOver(
            flush = { syncCoordinator.flush() },
            waiting = { offlineQueue.mine().map { it.label } + proofOutbox.mine().map { "Proof of delivery" } },
            refused = { offlineQueue.refused.value },
            clearRefused = offlineQueue::clearRefused,
            endShift = { despite -> endShift(newChangeId(), despite) },
            pushToken = { pushTokenProvider.currentToken() },
            unregisterPush = { devices.unregister(it) },
            endSession = phones::endSession,
            signOut = { session.signOutLocally() },
            dropWork = { offlineQueue.dropAll() + proofOutbox.dropAll() },
            isRemoved = { phones.removed.value },
            capture = analyticsDriver::capture,
        )
    }

    /** The way off an Effy phone, run on the app's own scope so it always finishes. */
    suspend fun handOver(ask: LeaveAsk): HandOverResult =
        appScope.async { handOverSteps.run(ask.reason, ask.endsShift, ask.seenRefused, ask.despiteHolding) }.await()

    /** A personal phone's end of shift, likewise. */
    suspend fun endShiftHere(ask: LeaveAsk): HandOverResult = appScope.async { handOverSteps.endShiftHere(ask.seenRefused, ask.despiteHolding) }.await()

    /** Who is signed in decides the gate. (A remote ending, the live kind `phone`, is found out by [session]'s quiet re-read.) */
    fun startPhones() {
        appScope.launch {
            session.state.map { (it as? SessionState.SignedIn)?.driver?.id }.distinctUntilChanged().collect { id ->
                if (id != null) phones.onSignedIn(id)
            }
        }
        // Removed while someone is signed in on it: they are signed out here and now, and what cannot be sent is not kept.
        appScope.launch {
            phones.removed.collect { removed ->
                if (removed && session.state.value is SessionState.SignedIn) {
                    val dropped = offlineQueue.dropAll() + proofOutbox.dropAll()
                    runCatching { analyticsDriver.capture(AnalyticsEvent.PhoneHandedOver("phone_removed", dropped)) }
                    session.signOutLocally()
                }
            }
        }
    }

    /** A per-action idempotency id for driver writes (offline queue + retries, research R10). */
    @OptIn(ExperimentalUuidApi::class)
    fun newChangeId(): String = Uuid.random().toString()

    // Permission priming shown once. Persisted so it does not re-appear every launch.
    private val prefs by lazy { Settings() }
    fun hasPrimedPermissions(): Boolean = prefs.getBoolean("driver.permissions.primed", false)
    fun markPermissionsPrimed() = prefs.putBoolean("driver.permissions.primed", true)

    /**
     * Every label read names the install it was made on: an id made once and kept on the phone
     * (never a hardware id), and the app's version. Set as soon as the container exists.
     */
    @OptIn(ExperimentalUuidApi::class)
    private val readLogReady = run {
        val key = "driver.scan.device_id"
        val id = prefs.getStringOrNull(key) ?: Uuid.random().toString().also { prefs.putString(key, it) }
        com.effyshopping.driver.mobile.core.scan.ReadLog.deviceId = id
        com.effyshopping.driver.mobile.core.scan.ReadLog.appVersion = appVersion
    }

    // observability & push
    private val devices: DeviceRepository by lazy { HttpDeviceRepository(driverClient) }

    /**
     * Start crash reporting (always on) and, when [analyticsConsented], product analytics. On sign-in it
     * identifies the driver by record id and registers this device; on sign-out it resets and unregisters
     * (shared devices). Off the main thread; best-effort.
     */
    fun startObservability(analyticsConsented: Boolean) {
        startPhones()
        appScope.launch { runCatching { crashReporter.init() } }
        if (analyticsConsented && AppConfig.telemetryEnabled) appScope.launch { runCatching { analyticsDriver.init() } }
        pushTokenProvider.onTokenRefresh { token ->
            if (session.state.value is SessionState.SignedIn) {
                appScope.launch { runCatching { devices.register(token, platformTag()) } }
            }
        }
        appScope.launch {
            var lastSubject: String? = null
            session.state.collectLatest { state ->
                when (state) {
                    is SessionState.SignedIn -> {
                        val sub = state.driver.id
                        if (sub != lastSubject) {
                            lastSubject = sub
                            runCatching { analyticsDriver.identify(sub) }
                            runCatching { crashReporter.setSubject(sub) }
                            pushTokenProvider.currentToken()?.let { token ->
                                runCatching { devices.register(token, platformTag()) }
                            }
                        }
                    }
                    SessionState.SignedOut, SessionState.Refused -> {
                        if (lastSubject != null) {
                            lastSubject = null
                            runCatching { analyticsDriver.reset() }
                            runCatching { crashReporter.setSubject(null) }
                            pushTokenProvider.currentToken()?.let { token ->
                                runCatching { devices.unregister(token) }
                            }
                            runCatching { pushTokenProvider.deleteToken() }
                        }
                    }
                    SessionState.Restoring -> Unit
                }
            }
        }
    }

    /**
     * The driver's analytics choice, kept on the phone (backlog F3 - it was hard-coded `true` at both
     * entry points). On until they turn it off in Account, which is what every build did before.
     */
    val analyticsConsent = MutableStateFlow(prefs.getBoolean(ANALYTICS_CONSENT_KEY, true))

    /** Grant/withdraw analytics consent at runtime; crash reporting is unaffected. */
    fun setAnalyticsConsent(granted: Boolean) {
        prefs.putBoolean(ANALYTICS_CONSENT_KEY, granted)
        analyticsConsent.value = granted
        if (granted && AppConfig.telemetryEnabled) appScope.launch { runCatching { analyticsDriver.init() } }
        else runCatching { analyticsDriver.optOut() }
    }

    private companion object {
        const val ANALYTICS_CONSENT_KEY = "driver.analytics.consent"
    }
}
