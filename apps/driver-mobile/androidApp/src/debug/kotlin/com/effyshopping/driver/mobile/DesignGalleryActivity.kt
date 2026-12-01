package com.effyshopping.driver.mobile

import com.effyshopping.driver.mobile.features.phone.presentation.HoldingScreen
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
import com.effyshopping.driver.mobile.core.map.GeoPoint
import com.effyshopping.driver.mobile.core.map.RunMap
import com.effyshopping.driver.mobile.core.map.RunMapStop
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.core.opening.Opening
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.Roster
import com.effyshopping.driver.mobile.core.phones.RosterPerson
import com.effyshopping.driver.mobile.core.phones.RosterPhone
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverTabBar
import com.effyshopping.driver.mobile.core.scan.Bag
import com.effyshopping.driver.mobile.core.scan.BagZone
import com.effyshopping.driver.mobile.core.theme.AppearanceMode
import com.effyshopping.driver.mobile.core.theme.EffyTheme
import com.effyshopping.driver.mobile.features.account.AccountScreen
import com.effyshopping.driver.mobile.features.collection.domain.CollectionPackage
import com.effyshopping.driver.mobile.features.collection.domain.CollectionRun
import com.effyshopping.driver.mobile.features.collection.domain.CollectionStop
import com.effyshopping.driver.mobile.features.collection.domain.EffyGroup
import com.effyshopping.driver.mobile.features.collection.domain.HubSplit
import com.effyshopping.driver.mobile.features.collection.domain.ShopStop
import com.effyshopping.driver.mobile.features.collection.domain.StopStatus
import com.effyshopping.driver.mobile.features.collection.presentation.CollectionRunScreen
import com.effyshopping.driver.mobile.features.collection.presentation.CollectionUiState
import com.effyshopping.driver.mobile.features.collection.presentation.HubCheckinScreen
import com.effyshopping.driver.mobile.features.collection.presentation.PackageProblem
import com.effyshopping.driver.mobile.features.collection.presentation.ShopStopScreen
import com.effyshopping.driver.mobile.features.delivery.domain.DeliveryRun
import com.effyshopping.driver.mobile.features.delivery.domain.DeliveryWindow
import com.effyshopping.driver.mobile.features.delivery.domain.Drop
import com.effyshopping.driver.mobile.features.delivery.domain.DropPackage
import com.effyshopping.driver.mobile.features.delivery.domain.DropStatus
import com.effyshopping.driver.mobile.features.delivery.domain.DropSummary
import com.effyshopping.driver.mobile.features.delivery.domain.FailureReason
import com.effyshopping.driver.mobile.features.delivery.domain.Handover
import com.effyshopping.driver.mobile.features.delivery.domain.ParcelsToReturn
import com.effyshopping.driver.mobile.features.delivery.domain.ProofMethod
import com.effyshopping.driver.mobile.features.delivery.domain.ReturnParcel
import com.effyshopping.driver.mobile.features.delivery.presentation.DeliveryRunScreen
import com.effyshopping.driver.mobile.features.delivery.presentation.DeliveryUiState
import com.effyshopping.driver.mobile.features.delivery.presentation.DropScreen
import com.effyshopping.driver.mobile.features.delivery.presentation.ReturnHubScreen
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.driver.domain.Vehicle
import com.effyshopping.driver.mobile.features.history.domain.History
import com.effyshopping.driver.mobile.features.history.domain.HistoryDay
import com.effyshopping.driver.mobile.features.history.domain.HistoryDetail
import com.effyshopping.driver.mobile.features.history.domain.HistoryDropRow
import com.effyshopping.driver.mobile.features.history.domain.HistoryRunRow
import com.effyshopping.driver.mobile.features.history.domain.HistoryStopRow
import com.effyshopping.driver.mobile.features.history.presentation.HistoryDetailScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryScreen
import com.effyshopping.driver.mobile.features.history.presentation.HistoryUiState
import com.effyshopping.driver.mobile.features.manifest.domain.ClassSummary
import com.effyshopping.driver.mobile.features.manifest.domain.ManifestLine
import com.effyshopping.driver.mobile.features.manifest.domain.TemperatureClass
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
import com.effyshopping.driver.mobile.features.today.domain.Phase
import com.effyshopping.driver.mobile.features.today.domain.Today
import com.effyshopping.driver.mobile.features.today.domain.TodayItem
import com.effyshopping.driver.mobile.features.today.domain.TodayProgress
import com.effyshopping.driver.mobile.features.today.domain.UpcomingRound
import com.effyshopping.driver.mobile.features.today.presentation.TodayScreen
import com.effyshopping.driver.mobile.features.today.presentation.mark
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
private fun window(label: String, startOffsetMin: Int, lengthMin: Int) =
    DeliveryWindow(now + startOffsetMin * 60_000L, now + (startOffsetMin + lengthMin) * 60_000L, label)

private val driver = Driver("d1", "Sam R.", "sam@example.com", null, "Carlton hub", Vehicle("Van", "ABC-123"), DutyStatus.ON_DUTY, avatar = "m02")

private val hub = GeoPoint(-37.800, 144.967)
private val collectionMap = RunMap(
    listOf(
        RunMapStop(1, RunMapStop.Kind.SHOP, RunMapStop.Status.DONE, GeoPoint(-37.784, 144.970)),
        RunMapStop(2, RunMapStop.Kind.SHOP, RunMapStop.Status.DONE, GeoPoint(-37.799, 144.978)),
        RunMapStop(3, RunMapStop.Kind.SHOP, RunMapStop.Status.NEXT, GeoPoint(-37.767, 144.961)),
        RunMapStop(4, RunMapStop.Kind.SHOP, RunMapStop.Status.TODO, GeoPoint(-37.769, 144.999)),
        RunMapStop(5, RunMapStop.Kind.SHOP, RunMapStop.Status.TODO, GeoPoint(-37.756, 145.001)),
        RunMapStop(null, RunMapStop.Kind.HUB, RunMapStop.Status.TODO, hub),
    ),
    hub,
)
private val deliveryMap = RunMap(
    listOf(
        RunMapStop(null, RunMapStop.Kind.HUB, RunMapStop.Status.DONE, hub),
        RunMapStop(1, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.DONE, GeoPoint(-37.796, 144.966)),
        RunMapStop(2, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.DONE, GeoPoint(-37.799, 144.968)),
        RunMapStop(3, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.DONE, GeoPoint(-37.783, 144.982)),
        RunMapStop(4, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.NEXT, GeoPoint(-37.806, 144.966)),
        RunMapStop(5, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.TODO, GeoPoint(-37.803, 144.970)),
        RunMapStop(6, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.TODO, GeoPoint(-37.797, 144.976)),
        RunMapStop(7, RunMapStop.Kind.CUSTOMER, RunMapStop.Status.TODO, GeoPoint(-37.775, 144.990)),
    ),
    hub,
)

private fun today(phase: Phase): Today = if (phase == Phase.COLLECTION) {
    Today(
        Phase.COLLECTION, "run-c",
        TodayItem(TodayItem.Kind.COLLECTION_STOP, "s3", "run-c", "Brunswick store", null, "pending", place = "410 Sydney Rd, Brunswick VIC 3056", packageCount = 4, coldCount = 1),
        listOf(
            TodayItem(TodayItem.Kind.COLLECTION_STOP, "s4", "run-c", "Northcote store", null, "pending", place = "High St, Northcote", packageCount = 3),
            TodayItem(TodayItem.Kind.COLLECTION_STOP, "s5", "run-c", "Thornbury store", null, "pending", place = "Station St, Thornbury", packageCount = 5),
            TodayItem(TodayItem.Kind.HUB_CHECKIN, "h", "run-c", "Hub check-in", null, "pending"),
        ),
        4, dueLabel = "2:30 pm",
        upcoming = listOf(UpcomingRound("run-d", Phase.DELIVERY, Opening(now + 3_600_000, "3:15 pm"), "6 pm", 7, 12)),
        progress = TodayProgress(done = 2, total = 5, packagesInVan = 7, packagesToLoad = 11),
        map = collectionMap,
    )
} else {
    Today(
        Phase.DELIVERY, "run-d",
        TodayItem(
            TodayItem.Kind.DELIVERY_DROP, "d4", "run-d", "Carlton", null, "out_for_delivery",
            street = "12 Lygon St", place = "Carlton VIC 3053", packageCount = 3, coldCount = 1,
            window = window("Today, 4 pm – 6 pm", -30, 120), handover = Handover.LeaveAtDoor,
        ),
        listOf(
            TodayItem(TodayItem.Kind.DELIVERY_DROP, "d5", "run-d", "Carlton", null, "out", street = "27 Rathdowne St", packageCount = 2, window = window("4 pm – 6 pm", -30, 120)),
            TodayItem(TodayItem.Kind.DELIVERY_DROP, "d6", "run-d", "Fitzroy", null, "out", street = "3/88 Nicholson St", packageCount = 1, window = window("4 pm – 6 pm", -30, 120)),
        ),
        4, dueLabel = "6 pm",
        changedNote = "Northcote and Thornbury are now at the end.",
        progress = TodayProgress(done = 3, total = 7, delivered = 3),
        map = deliveryMap,
    )
}

private fun pkg(ref: String, suburb: String, courier: Boolean, window: String?, items: Int, cold: Boolean, code: String) = CollectionPackage(
    ref, suburb,
    items = List(items) { ManifestLine(listOf("Greek yoghurt 1kg", "Seeded rye loaf 680g", "Free range eggs 12 pack", "Oat milk 1L")[it % 4], if (it == 0) 2 else 1, if (it == 0) 2 else 1, true, if (cold && it == 0) TemperatureClass.Chilled else TemperatureClass.Normal) },
    summary = ClassSummary(0, if (cold) 1 else 0, items - if (cold) 1 else 0),
    goesToCourier = courier, packageId = ref, packageCode = code,
    bags = listOf(Bag(code, 1, 1, if (cold) BagZone.CHILLED else BagZone.AMBIENT)),
    windowLabel = window,
)

/** One ambient bag per code - enough for the gallery. */
private fun bags(vararg codes: String) = codes.mapIndexed { i, c -> Bag(c, i + 1, codes.size, BagZone.AMBIENT) }

private val stops = listOf(
    CollectionStop("s1", 1, "Carlton North store", "CN", 3, StopStatus.COLLECTED, "Rathdowne St, Carlton North VIC 3054", bags("AAAAA1")),
    CollectionStop("s2", 2, "Fitzroy store", "FZ", 4, StopStatus.SHORT, "Brunswick St, Fitzroy VIC 3065", bags("AAAAA2")),
    CollectionStop("s3", 3, "Brunswick store", "BR", 4, StopStatus.ASSIGNED, "410 Sydney Rd, Brunswick VIC 3056", bags("K7M3QX", "P2N8RT", "H4W9ZB", "T6C2VD")),
    CollectionStop("s4", 4, "Northcote store", "NC", 3, StopStatus.ASSIGNED, "High St, Northcote VIC 3070"),
    CollectionStop("s5", 5, "Thornbury store", "TB", 4, StopStatus.ASSIGNED, "Station St, Thornbury VIC 3071"),
)
private val collectionRun = CollectionRun("run-c", "active", stops, dueLabel = "2:30 pm", map = collectionMap)
private val shopStop = ShopStop(
    "s3", "Brunswick store", "BR",
    listOf(
        pkg("EF-20481-2", "Carlton", false, "Today, 4 pm – 6 pm", 4, false, "K7M3QX"),
        pkg("EF-20514-1", "Fitzroy", false, "Thu 15 Oct, 10 am – 12 pm", 3, true, "P2N8RT"),
        pkg("EF-20530-1", "Northcote", false, "Today, 6:30 pm – 8:30 pm", 2, false, "H4W9ZB"),
        pkg("EF-20410-3", "Geelong", true, null, 1, false, "T6C2VD"),
    ),
    StopStatus.ASSIGNED, address = "410 Sydney Rd, Brunswick VIC 3056",
)

private val drops = listOf(
    DropSummary("d1", 1, "EF-1", "Carlton", 1, DropStatus.DELIVERED, street = "5 Faraday St", completedAtIso = "2026-10-17T05:12:00Z", proofMethod = ProofMethod.PHOTO),
    DropSummary("d2", 2, "EF-2", "Carlton", 1, DropStatus.DELIVERED, street = "41 Drummond St", completedAtIso = "2026-10-17T05:20:00Z", proofMethod = ProofMethod.SIGNATURE),
    DropSummary("d3", 3, "EF-3", "Fitzroy North", 2, DropStatus.FAILED, street = "8 Scotchmer St", failureReason = FailureReason.NOBODY_HOME),
    DropSummary("d4", 4, "EF-4", "Carlton", 3, DropStatus.OUT_FOR_DELIVERY, ClassSummary(0, 1, 6), window("Today, 4 pm – 6 pm", -30, 120), street = "12 Lygon St"),
    DropSummary("d5", 5, "EF-5", "Carlton", 2, DropStatus.OUT_FOR_DELIVERY, window = window("4 pm – 6 pm", -30, 120), street = "27 Rathdowne St"),
    DropSummary("d6", 6, "EF-6", "Fitzroy", 1, DropStatus.OUT_FOR_DELIVERY, window = window("3 pm – 5 pm", -180, 120), street = "3/88 Nicholson St"),
    DropSummary("d7", 7, "EF-7", "Northcote", 2, DropStatus.OUT_FOR_DELIVERY, window = window("Any time · 4 pm – 9 pm", 60, 300), street = "140 Bell St"),
)
private val deliveryRun = DeliveryRun("run-d", "active", drops, dueLabel = "6 pm", map = deliveryMap)
private val drop = Drop(
    "d4", "EF-20481", "Alex Smith", "12 Lygon St, Carlton VIC 3053", "Side gate, code 2468. Leave by the blue door.",
    listOf(
        DropPackage("EF-20481", 1, List(3) { ManifestLine(listOf("Oat milk barista 1L", "Royal gala apples 1kg", "Crunchy granola 500g")[it], if (it == 0) 2 else 1, 1, true, TemperatureClass.Normal) }, ClassSummary(0, 0, 4), "K7M3QX"),
        DropPackage("EF-20481", 1, emptyList(), ClassSummary(0, 2, 0), "P2N8RT"),
        DropPackage("EF-20481", 1, emptyList(), ClassSummary(0, 0, 1), "H4W9ZB"),
    ),
    DropStatus.OUT_FOR_DELIVERY, ClassSummary(0, 1, 6), Handover.LeaveAtDoor, window("Today, 4 pm – 6 pm", -30, 120), customerPhone = "0400 000 000",
)

@Composable
private fun Gallery(screen: String) {
    val noop: () -> Unit = {}
    when (screen) {
        "today", "today-delivery", "today-late", "today-early", "today-off", "today-return", "today-opens", "today-load", "today-none", "today-done", "today-loading", "today-failed", "today-check", "today-changed" ->
            run {
                val d = today(Phase.DELIVERY)
                val idle = Today(Phase.IDLE, null, null, emptyList(), 0)
                fun on(t: Today?) = TodayUiState(dutyStatus = DutyStatus.ON_DUTY, today = t)
                val state = when (screen) {
                    "today-off" -> TodayUiState(dutyStatus = DutyStatus.OFF_DUTY)
                    "today-return" -> on(
                        Today(
                            Phase.DELIVERY, "run-d", null, emptyList(), 0, dueLabel = "6 pm",
                            toReturn = ParcelsToReturn("run-d", 2, listOf("EF-20466"), listOf(ReturnParcel("EF-20466-1", "AAAAA1", "8 Scotchmer St, Fitzroy North", FailureReason.NOBODY_HOME, bags("AAAAA1")))),
                            progress = TodayProgress(done = 7, total = 7, delivered = 6, notDelivered = 1),
                        ),
                    )
                    "today-late" -> on(d.copy(active = d.active!!.copy(street = "27 Rathdowne St", window = window("Today, 2 pm – 4 pm", -200, 120)), progress = TodayProgress(4, 7, 3, 1)))
                    "today-early" -> on(d.copy(active = d.active!!.copy(window = window("Today, 4 pm – 6 pm", 60, 120))))
                    "today-opens" -> on(d.copy(opening = Opening(now + 28 * 60_000L, "3:15 pm"), progress = TodayProgress(0, 7)))
                    "today-load" -> on(d.copy(active = null, loadStep = com.effyshopping.driver.mobile.features.today.domain.LoadStep("run-d", 12, 7), progress = TodayProgress(0, 7)))
                    "today-none" -> on(idle)
                    "today-done" -> on(idle).copy(
                        doneToday = HistoryDay(
                            "x", listOf(HistoryRunRow("r1", "collection", "2026-11-30T00:48:00Z", 5, 17), HistoryRunRow("r2", "delivery", "2026-11-30T06:52:00Z", 7, 12)),
                            (1..7).map { HistoryDropRow("d$it", "EF", "Carlton", "", true, failureReason = if (it == 3) "nobody_home" else null) },
                        ),
                    )
                    "today-loading" -> on(null)
                    "today-failed" -> on(null).copy(loadFailed = true)
                    "today-check" -> on(null).copy(vehicleCheck = com.effyshopping.driver.mobile.features.driver.domain.VehicleCheckStatus.DUE, vehicleLabel = "Van · ABC-123")
                    "today-changed" -> on(today(Phase.COLLECTION).copy(changedNote = "Northcote and Thornbury are now at the end."))
                    else -> on(today(if (screen == "today") Phase.COLLECTION else Phase.DELIVERY))
                }
                val who = driver.copy(hubAddress = "12 Example St, Carlton VIC 3053")
                val home = com.effyshopping.driver.mobile.features.today.presentation.rememberHomeNow(who, state)
                WithBar(DriverTab.TODAY, home.block.tone.mark()) {
                    TodayScreen(
                        driver = who, state = state, home = home,
                        onStartShift = noop, onEndShift = noop, onRefresh = noop, onOpenRun = { _, _ -> }, onOpenItem = { _, _ -> }, onOpenReturn = { _, _ -> }, onNavigate = {},
                        bell = { com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell(2, noop) }, phone = PhoneActions("Van 3 phone", noop, noop, {}), onCallDispatch = noop,
                    )
                }
            }
        "collection-run" -> CollectionRunScreen(CollectionUiState(run = collectionRun), "Carlton hub", noop, {}, noop, noop)
        "shop-stop" -> ShopStopScreen(
            CollectionUiState(run = collectionRun, stop = shopStop, confirmedPackageIds = setOf("EF-20481-2", "EF-20514-1"), reportedPackages = mapOf("EF-20530-1" to PackageProblem("Missing", null))),
            3, 5, noop, noop, { _, _ -> }, {}, { _, _, _ -> }, {}, noop, {}, noop,
        )
        "scan-shop" -> ShopStopScreen(CollectionUiState(run = collectionRun, stop = shopStop), 3, 5, noop, noop, { _, _ -> }, {}, { _, _, _ -> }, {}, noop, {}, noop, startScanning = true)
        "hub" -> HubCheckinScreen(CollectionUiState(run = collectionRun.copy(stops = stops.map { it.copy(status = StopStatus.COLLECTED) })), "Carlton hub", noop, { _, _ -> }, noop, {})
        "hub-early" -> HubCheckinScreen(CollectionUiState(run = collectionRun), "Carlton hub", noop, { _, _ -> }, noop, {})
        "hub-done" -> HubCheckinScreen(
            CollectionUiState(run = collectionRun, hubSplit = HubSplit(17, 4, listOf(EffyGroup("Today, 4 pm – 6 pm", 8, true), EffyGroup("Today, 6:30 pm – 8:30 pm", 2, true), EffyGroup("Thu 15 Oct, 10 am – 12 pm", 3, false)), "4:00 pm")),
            "Carlton hub", noop, { _, _ -> }, noop, {}, nextRun = "Your delivery run opens at 3:15 pm" to "Today, 4 pm – 6 pm · 7 drops · it's on Today.",
        )
        "delivery-run" -> DeliveryRunScreen(DeliveryUiState(run = deliveryRun), "Carlton hub", noop, {}, noop, { _, _ -> }, {})
        "drop" -> DropScreen(DeliveryUiState(run = deliveryRun, drop = drop), "Carlton hub", noop, {}, {}, { _, _, _, _ -> }, { _, _, _ -> }, noop, noop, noop, noop, noop)
        "door-scan" -> DropScreen(DeliveryUiState(run = deliveryRun, drop = drop), "Carlton hub", noop, {}, {}, { _, _, _, _ -> }, { _, _, _ -> }, noop, noop, noop, noop, noop, startScanning = true)
        "delivered" -> DropScreen(DeliveryUiState(run = deliveryRun, drop = drop, delivered = true, deliveredWith = ProofMethod.CONTACTLESS, deliveredAtEpochMillis = now, deliveredNote = "Left at: Front door"), "Carlton hub", noop, {}, {}, { _, _, _, _ -> }, { _, _, _ -> }, noop, noop, noop, noop, noop)
        "not-delivered" -> DropScreen(DeliveryUiState(run = deliveryRun, drop = drop, failed = true, failedReason = FailureReason.OTHER, failedNote = "Building locked, no answer on intercom.", deliveredAtEpochMillis = now), "Carlton hub", noop, {}, {}, { _, _, _, _ -> }, { _, _, _ -> }, noop, noop, noop, noop, noop)
        "return" -> ReturnHubScreen(
            DeliveryUiState(run = deliveryRun.copy(toReturn = ParcelsToReturn("run-d", 2, listOf("EF-20466"), listOf(ReturnParcel("EF-20466-1", "AAAAA1", "8 Scotchmer St, Fitzroy North", FailureReason.NOBODY_HOME, bags("AAAAA1")), ReturnParcel("EF-20466-2", "AAAAA2", "8 Scotchmer St, Fitzroy North", FailureReason.NOBODY_HOME, bags("AAAAA2")))))),
            "Carlton hub", "Today", false, noop, {}, {},
        )
        "history" -> WithBar(DriverTab.HISTORY, com.effyshopping.driver.mobile.core.presentation.DriverTabMark.Due) {
            Box {
                HistoryScreen(
                    HistoryUiState(
                        history = History(
                            listOf(
                                HistoryDay(
                                    "2026-10-17",
                                    listOf(HistoryRunRow("r1", "collection", "2026-10-17T03:18:00Z", 5, 17)),
                                    listOf(
                                        HistoryDropRow("x1", "EF-1", "Carlton", "2026-10-17T05:20:00Z", true, "41 Drummond St", "signature"),
                                        HistoryDropRow("x2", "EF-2", "Carlton", "2026-10-17T05:12:00Z", true, "5 Faraday St", "contactless"),
                                    ),
                                ),
                                HistoryDay(
                                    "2026-10-16",
                                    listOf(HistoryRunRow("r2", "same_day_delivery", "2026-10-16T06:51:00Z", 7, 12)),
                                    listOf(HistoryDropRow("x3", "EF-3", "Fitzroy North", "2026-10-16T06:02:00Z", false, "8 Scotchmer St", null, "nobody_home")),
                                ),
                            ),
                        ),
                    ),
                    {}, { _, _ -> }, noop,
                )
            }
        }
        "past-run" -> HistoryDetailScreen(
            HistoryUiState(detail = HistoryDetail(emptyList(), null, null, stops = drops.map { HistoryStopRow(it.dropId, it.sequence, "drop", "${it.street}, ${it.customerSuburb}", it.status != DropStatus.FAILED, "2026-10-16T06:09:00Z", "photo") }, map = deliveryMap.copy(stops = deliveryMap.stops.map { it.copy(status = RunMapStop.Status.DONE) }))),
            "Delivery run", "run", noop,
        )
        "account" -> WithBar(DriverTab.ACCOUNT, com.effyshopping.driver.mobile.core.presentation.DriverTabMark.Late) {
            Box {
                AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, "1.0", "0390000000", "0390000001", "https://example.com", {}, {})
            }
        }
        // 125: choosing an avatar - the first time, changing it, and when it would not save.
        "avatar" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen(null, com.effyshopping.driver.mobile.features.avatar.presentation.AvatarUiState(), {}, noop)
        "avatar-change" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen("a01", com.effyshopping.driver.mobile.features.avatar.presentation.AvatarUiState(), {}, noop, onBack = noop)
        "avatar-offline" -> com.effyshopping.driver.mobile.features.avatar.presentation.ChooseAvatarScreen(
            "m03", com.effyshopping.driver.mobile.features.avatar.presentation.AvatarUiState(problem = com.effyshopping.driver.mobile.features.avatar.presentation.AvatarProblem.OFFLINE), {}, noop, onLater = noop,
        )
        "account-none" -> WithBar(DriverTab.ACCOUNT) { Box { AccountScreen(driver.copy(avatar = null), AppearanceMode.System, {}, false, noop, noop, "1.0", "0390000000", "0390000001", "https://example.com", {}, {}) } }
        "account-shared" -> WithBar(DriverTab.ACCOUNT) {
            Box {
                AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, "1.0", "0390000000", "0390000001", "https://example.com", {}, {}, phone = PhoneActions("Van 3 phone", noop, noop, {}))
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
                com.effyshopping.driver.mobile.core.presentation.StageFrame(tab.ordinal, if (deep) 2 else 1, if (deep) "inbox" else tab.name),
                bar = { DriverTabBar(tab, { tab = it }, today = com.effyshopping.driver.mobile.core.presentation.DriverTabMark.Late) },
            ) { route ->
                if (route != DriverTab.TODAY.name) com.effyshopping.driver.mobile.core.presentation.StatusBarOn(com.effyshopping.driver.mobile.core.theme.LocalEffyDark.current)
                when (route) {
                    "inbox" -> com.effyshopping.driver.mobile.features.account.HelpScreen(driver, { deep = false }, "0390000000", "0390000001", "https://example.com", {}, {})
                    DriverTab.TODAY.name -> TodayScreen(
                        driver, TodayUiState(dutyStatus = DutyStatus.ON_DUTY, today = Today(Phase.IDLE, null, null, emptyList(), 0)), noop, noop, noop, { _, _ -> }, { _, _ -> }, { _, _ -> }, {},
                        bell = { com.effyshopping.driver.mobile.features.inbox.presentation.InboxBell(2, { deep = true }) }, onCallDispatch = noop,
                    )
                    DriverTab.ACCOUNT.name -> AccountScreen(driver, AppearanceMode.System, {}, false, noop, noop, "1.0", "0390000000", "0390000001", "https://example.com", {}, {})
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
        "holding" -> HoldingScreen(listOf("EF-20466 - Fitzroy store", "EF-20514 - Brunswick store"), noop, noop)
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
    RosterPerson("d1", "Sam R.", "SR", "Collection run, 2:00 pm", true, false, "today", avatar = "w12"),
    RosterPerson("d2", "Priya K.", "PK", "Delivery run, 4 pm – 6 pm", true, false, "today", avatar = "m05"),
    RosterPerson("d3", "Alex M.", "AM", "Delivery run, 6:30 pm", true, true, "today", avatar = "a01"),
    RosterPerson("d4", "Jo T.", "JT", "Yesterday, 5:40 pm", false, false, "recent"),
)

/** A tab's own screen as the app shows it: on the stage, under the floating bar. */
@Composable
private fun WithBar(tab: DriverTab, mark: com.effyshopping.driver.mobile.core.presentation.DriverTabMark? = null, content: @Composable () -> Unit) {
    com.effyshopping.driver.mobile.core.presentation.DriverStage(
        com.effyshopping.driver.mobile.core.presentation.StageFrame(tab.ordinal, 1, tab.name), bar = { DriverTabBar(tab, {}, today = mark) },
    ) { content() }
}
