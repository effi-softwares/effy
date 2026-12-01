package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.app.ScopedTo
import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.PhoneManager
import com.effyshopping.driver.mobile.core.phones.PinSignIn
import com.effyshopping.driver.mobile.core.phones.Roster
import com.effyshopping.driver.mobile.core.phones.RosterPerson
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverCountdownRing
import com.effyshopping.driver.mobile.core.presentation.DriverHero
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverPortrait
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.core.presentation.DriverSteps
import com.effyshopping.driver.mobile.core.presentation.DriverStop
import com.effyshopping.driver.mobile.core.presentation.DriverWordmark
import com.effyshopping.driver.mobile.core.presentation.driverEnter
import com.effyshopping.driver.mobile.core.presentation.isoToMillis
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.features.auth.presentation.SignInFlow
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_mail
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_smartphone
import com.effyshopping.driver.mobile.resources.lucide_wifi_off
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The app with nobody signed in (124). A personal phone: today's email code, with the way to set it up as an Effy phone.
 * An Effy phone: who's driving. A phone just removed says so.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun SharedPhoneEntry(container: AppContainer, reducedMotion: Boolean) {
    val phone by container.phones.phone.collectAsState()
    val removed by container.phones.removed.collectAsState()
    var settingUp by remember { mutableStateOf(false) }
    var byEmail by remember { mutableStateOf(false) }

    // Each visit is its own: the next person never meets the last one's typed email, or an old set-up's end.
    var visit by rememberSaveable { mutableIntStateOf(0) }
    val now = phone
    DriverSteps(
        when {
            removed -> Entry.Removed
            settingUp -> Entry.SetUp(visit)
            now == null -> Entry.SignIn
            byEmail -> Entry.Email(visit)
            else -> Entry.Drivers(now.name)
        },
        depth = { if (it is Entry.SetUp || it is Entry.Email) 1 else 0 }, key = { it::class },
    ) { at ->
        when (at) {
            Entry.Removed -> PhoneRemovedScreen(onContinue = container.phones::dismissRemoved)
            is Entry.SetUp -> ScopedTo("set-up-${at.visit}") { PhoneSetupFlow(container, onDone = { settingUp = false }) }
            Entry.SignIn -> SignInFlow(container, reducedMotion, onSetUp = { visit++; settingUp = true })
            is Entry.Email -> {
                BackHandler { byEmail = false }
                ScopedTo("email-${at.visit}") { SignInFlow(container, reducedMotion, onBackToRoster = { byEmail = false }) }
            }
            is Entry.Drivers -> RosterFlow(container, at.phoneName, onEmail = { visit++; byEmail = true })
        }
    }
}

private sealed interface Entry {
    data object Removed : Entry
    data object SignIn : Entry
    data class SetUp(val visit: Int) : Entry
    data class Email(val visit: Int) : Entry
    data class Drivers(val phoneName: String) : Entry
}

data class RosterUiState(
    val roster: Roster? = null,
    val loading: Boolean = true,
    /** The roster could not be read: why, in words. */
    val failed: String? = null,
    val person: RosterPerson? = null,
    val pin: String = "",
    val busy: Boolean = false,
    /** The PIN was right and Cognito agreed: their record is being read. */
    val signedIn: Boolean = false,
    val problem: String? = null,
    val wrongTimes: Int = 0,
    val locked: Boolean = false,
    val pausedUntilMillis: Long? = null,
)

/** Who's driving, and their PIN. Holds a typed PIN only until it is answered. */
class RosterViewModel(
    private val phones: PhoneManager,
    private val onSignedIn: suspend () -> Unit,
    private val capture: (AnalyticsEvent) -> Unit,
) : ViewModel() {
    private val _state = MutableStateFlow(RosterUiState())
    val state = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = _state.value.roster == null, failed = null)
            _state.value = when (val a = phones.roster()) {
                is PhoneAnswer.Ok -> _state.value.copy(
                    roster = a.value, loading = false, pausedUntilMillis = a.value.pausedUntil?.let(::isoToMillis),
                )
                PhoneAnswer.Offline -> _state.value.copy(loading = false, failed = SharedPhoneWords.of("error.offline"))
                PhoneAnswer.Unrecognised -> _state.value.copy(loading = false, failed = SharedPhoneWords.of("error.unrecognised"))
                // Removed: the phone is no longer an Effy phone, and the entry shows that instead.
                else -> _state.value.copy(loading = false, failed = SharedPhoneWords.of("error.failed"))
            }
        }
    }

    fun choose(p: RosterPerson) {
        _state.value = _state.value.copy(person = p, pin = "", problem = null, locked = p.pinLocked)
    }

    fun back() {
        if (_state.value.busy) return
        _state.value = _state.value.copy(person = null, pin = "", problem = null, locked = false)
        load()
    }

    fun onPin(pin: String) {
        _state.value = _state.value.copy(pin = pin, problem = null)
    }

    fun submit(pin: String) {
        val person = _state.value.person ?: return
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, problem = null)
        viewModelScope.launch {
            when (val r = phones.signIn(person.driverId, pin)) {
                PinSignIn.SignedIn -> {
                    capture(AnalyticsEvent.PhoneSignedIn("pin"))
                    _state.value = _state.value.copy(signedIn = true)
                    onSignedIn()
                    // Nothing typed stays behind the shell. Their record could not be read: the list again.
                    _state.value = RosterUiState()
                    load()
                }
                PinSignIn.NotFinished -> again(SharedPhoneWords.of("signIn.failed"))
                is PinSignIn.Refused -> refused(r.answer)
            }
        }
    }

    private fun refused(a: PhoneAnswer<Nothing>) {
        when (a) {
            is PhoneAnswer.PinWrong -> again(SharedPhoneWords.triesLeft(a.triesLeft), wrong = true)
            PhoneAnswer.PinLocked -> _state.value = _state.value.copy(busy = false, pin = "", locked = true)
            is PhoneAnswer.Paused -> _state.value = _state.value.copy(busy = false, pin = "", pausedUntilMillis = a.until?.let(::isoToMillis))
            PhoneAnswer.PinNotSet -> again(SharedPhoneWords.of("roster.noPin"))
            PhoneAnswer.Offline -> again(SharedPhoneWords.of("error.offline"))
            PhoneAnswer.Unrecognised -> again(SharedPhoneWords.of("error.unrecognised"))
            else -> again(SharedPhoneWords.of("signIn.failed"))
        }
    }

    private fun again(problem: String, wrong: Boolean = false) {
        val s = _state.value
        _state.value = s.copy(busy = false, pin = "", problem = problem, wrongTimes = if (wrong) s.wrongTimes + 1 else s.wrongTimes)
    }

    fun pauseOver() {
        _state.value = _state.value.copy(pausedUntilMillis = null)
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun RosterFlow(container: AppContainer, phoneName: String, onEmail: () -> Unit) {
    val vm = viewModel { RosterViewModel(container.phones, { container.session.onSignedIn() }, container.analyticsDriver::capture) }
    val s by vm.state.collectAsState()
    // Read when it is shown and whenever the app comes back, never on a timer.
    LifecycleEventEffect(Lifecycle.Event.ON_START) { vm.load() }

    val paused = rememberPause(s.pausedUntilMillis, vm::pauseOver)
    // The list arrives once a visit, not every time a driver comes back to it.
    var seen by remember { mutableStateOf(false) }
    val person = s.person
    if (person != null) BackHandler { vm.back() }
    DriverSteps(
        when {
            person == null -> Shown.Roster
            s.locked -> Shown.Locked(person)
            paused != null -> Shown.Paused(person)
            else -> Shown.Pin(person)
        },
        depth = { if (it == Shown.Roster) 0 else 1 },
    ) { now ->
        when (now) {
            Shown.Roster -> {
                RosterScreen(s, phoneName, onChoose = vm::choose, onRetry = vm::load, onEmail = onEmail, arriving = !seen)
                if (s.roster != null) DisposableEffect(Unit) { onDispose { seen = true } }
            }
            is Shown.Locked -> PinLockedScreen(now.person, phoneName, onEmail = onEmail, onBack = vm::back)
            is Shown.Paused -> PinPausedScreen(paused ?: Pause("0:00", 0f), phoneName, onEmail = onEmail, onBack = vm::back)
            is Shown.Pin -> PinScreen(
                pin = s.pin, onPinChange = vm::onPin, onComplete = vm::submit,
                title = now.person.shortName, portrait = Portrait(now.person.avatar), phoneName = phoneName,
                prompt = null, spoken = SharedPhoneWords.of(if (s.busy) "pin.signingIn" else "pin.enter"),
                backLabel = SharedPhoneWords.of("pin.back"), onBack = vm::back,
                said = s.problem?.let { DriverSaid(it) }, wrongTimes = s.wrongTimes, busy = s.busy, good = s.signedIn,
                footer = { PinLink(SharedPhoneWords.of("pin.forgot"), onClick = onEmail, enabled = !s.busy) },
            )
        }
    }
}

private sealed interface Shown {
    data object Roster : Shown
    data class Pin(val person: RosterPerson) : Shown
    data class Locked(val person: RosterPerson) : Shown
    data class Paused(val person: RosterPerson) : Shown
}

/** What is left of a pause: in words, and as a share of the longest one. */
data class Pause(val words: String, val left: Float)

private const val LONGEST_PAUSE_MILLIS = 15 * 60_000f

/** The time left while PIN sign-in is paused, then null. A clock on the screen: nothing is read by it. */
@Composable
private fun rememberPause(untilMillis: Long?, onOver: () -> Unit): Pause? {
    fun at(until: Long): Pause = nowEpochMillis().let { Pause(countdown(until, it), (until - it) / LONGEST_PAUSE_MILLIS) }
    var left by remember(untilMillis) { mutableStateOf(untilMillis?.let(::at)) }
    LaunchedEffect(untilMillis) {
        val until = untilMillis ?: return@LaunchedEffect
        while (nowEpochMillis() < until) {
            left = at(until)
            delay(1_000)
        }
        left = null
        onOver()
    }
    return left
}

@Composable
fun RosterScreen(s: RosterUiState, phoneName: String, onChoose: (RosterPerson) -> Unit, onRetry: () -> Unit, onEmail: () -> Unit, arriving: Boolean = true) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 24.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            DriverWordmark(size = 22.sp)
            PhoneName(phoneName)
        }
        val roster = s.roster
        if (s.failed != null && roster == null) {
            DriverStop(
                title = SharedPhoneWords.of("roster.failed"), text = s.failed, modifier = Modifier.weight(1f), bare = true,
                hero = { DriverHero(Res.drawable.lucide_wifi_off, waiting = true) },
            ) {
                DriverButton(SharedPhoneWords.of("handover.retry"), onClick = onRetry, icon = Res.drawable.lucide_refresh_cw, modifier = Modifier.fillMaxWidth())
                DriverButton(SharedPhoneWords.of("pin.locked.email"), onClick = onEmail, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
            }
            return@Column
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(28.dp)) {
            Column(Modifier.padding(horizontal = 24.dp).driverEnter(0, arriving), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    SharedPhoneWords.of("roster.title"), fontSize = 34.sp, lineHeight = 40.sp, letterSpacing = (-0.8).sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    SharedPhoneWords.of(if (roster?.people?.isEmpty() == true) "roster.empty" else "roster.explain"),
                    style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (roster == null) {
                RosterSkeleton()
            } else {
                val today = roster.people.filter { it.group == "today" }
                People(SharedPhoneWords.of("roster.today"), today, 1, arriving, onChoose, onEmail)
                People(SharedPhoneWords.of("roster.recent"), roster.people.filter { it.group != "today" }, 1 + today.size, arriving, onChoose, onEmail)
            }
        }
        Box(Modifier.padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp)) {
            DriverButton(SharedPhoneWords.of("roster.notListed"), onClick = onEmail, style = DriverButtonStyle.Secondary, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun People(label: String, people: List<RosterPerson>, from: Int, arriving: Boolean, onChoose: (RosterPerson) -> Unit, onEmail: () -> Unit) {
    if (people.isEmpty()) return
    Column {
        DriverSectionLabel(label, Modifier.padding(horizontal = 24.dp).driverEnter(from, arriving))
        people.forEachIndexed { i, p ->
            key(p.driverId) {
                PersonRow(
                    p, Modifier.driverEnter(from + i, arriving),
                    // With no PIN there is nothing to type: the email code is where one is chosen.
                    onClick = { if (p.hasPin) onChoose(p) else onEmail() },
                )
            }
        }
    }
}

/** A person, the width of the screen: a face-sized circle, their name, what they are here for. */
@Composable
private fun PersonRow(p: RosterPerson, modifier: Modifier, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 76.dp).padding(horizontal = 24.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        DriverPortrait(p.avatar, 56.dp, quiet = p.pinLocked || !p.hasPin, badge = if (p.pinLocked) Res.drawable.lucide_lock else null)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(p.shortName, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                when {
                    p.pinLocked -> SharedPhoneWords.of("roster.locked")
                    !p.hasPin -> SharedPhoneWords.of("roster.noPin")
                    else -> p.line
                },
                style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant,
            )
        }
        DriverIcon(Res.drawable.lucide_chevron_right, size = 18.dp, tint = scheme.onSurfaceVariant)
    }
}

@Composable
private fun RosterSkeleton() {
    DriverLoading(label = "Loading drivers") {
        Column {
            DriverSectionLabel(SharedPhoneWords.of("roster.today"), Modifier.padding(horizontal = 24.dp))
            repeat(3) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 76.dp).padding(horizontal = 24.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Box(Modifier.size(56.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        DriverSkeletonText(MaterialTheme.typography.bodyLarge, widthFraction = 0.4f)
                        DriverSkeletonText(MaterialTheme.typography.bodyMedium, widthFraction = 0.7f)
                    }
                }
            }
        }
    }
}

/** The bar of a screen that stops a driver at sign-in: back to the list, and which phone this is. */
@Composable
private fun StopBar(phoneName: String, onBack: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 4.dp, end = 20.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        BackChevron(SharedPhoneWords.of("pin.back"), onBack = onBack)
        PhoneName(phoneName)
    }
}

@Composable
fun PinLockedScreen(person: RosterPerson, phoneName: String, onEmail: () -> Unit, onBack: () -> Unit) {
    DriverStop(
        title = SharedPhoneWords.of("pin.locked.title"), text = SharedPhoneWords.of("pin.locked.text"),
        top = { StopBar(phoneName, onBack) }, hero = { DriverPortrait(person.avatar, 104.dp, quiet = true, badge = Res.drawable.lucide_lock) },
    ) {
        DriverButton(SharedPhoneWords.of("pin.locked.email"), onClick = onEmail, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("pin.back"), onClick = onBack, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

/** Too many wrong PINs on this phone: how long is left, as a ring that empties. */
@Composable
fun PinPausedScreen(pause: Pause, phoneName: String, onEmail: () -> Unit, onBack: () -> Unit) {
    DriverStop(
        title = SharedPhoneWords.of("phone.paused.title"), text = SharedPhoneWords.of("phone.paused.text", "wait" to pause.words),
        top = { StopBar(phoneName, onBack) },
        hero = { DriverCountdownRing(pause.left, size = 128.dp) { Text(pause.words, fontSize = 28.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clearAndSetSemantics {}) } },
    ) {
        DriverButton(SharedPhoneWords.of("pin.locked.email"), onClick = onEmail, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("pin.back"), onClick = onBack, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
fun PhoneRemovedScreen(onContinue: () -> Unit) {
    DriverStop(
        title = SharedPhoneWords.of("removed.title"), text = SharedPhoneWords.of("removed.text"), hero = { DriverHero(Res.drawable.lucide_smartphone) },
    ) { DriverButton(SharedPhoneWords.of("removed.button"), onClick = onContinue, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth()) }
}
