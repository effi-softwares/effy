package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverGroup
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverRow
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.core.presentation.DriverWordmark
import com.effyshopping.driver.mobile.core.presentation.isoToMillis
import com.effyshopping.driver.mobile.core.presentation.nowEpochMillis
import com.effyshopping.driver.mobile.features.auth.presentation.SignInFlow
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_clock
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
    when {
        removed -> PhoneRemovedScreen(onContinue = container.phones::dismissRemoved)
        settingUp -> ScopedTo("set-up-$visit") { PhoneSetupFlow(container, onDone = { settingUp = false }) }
        now == null -> SignInFlow(container, reducedMotion, onSetUp = { visit++; settingUp = true })
        byEmail -> {
            BackHandler { byEmail = false }
            ScopedTo("email-$visit") { SignInFlow(container, reducedMotion, onBackToRoster = { byEmail = false }) }
        }
        else -> RosterFlow(container, now.name, onEmail = { visit++; byEmail = true })
    }
}

data class RosterUiState(
    val roster: Roster? = null,
    val loading: Boolean = true,
    /** The roster could not be read: why, in words. */
    val failed: String? = null,
    val person: RosterPerson? = null,
    val pin: String = "",
    val busy: Boolean = false,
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

    val person = s.person
    if (person == null) {
        RosterScreen(s, phoneName, onChoose = vm::choose, onRetry = vm::load, onEmail = onEmail)
        return
    }
    BackHandler { vm.back() }
    val paused = rememberPause(s.pausedUntilMillis, vm::pauseOver)
    when {
        s.locked -> PinLockedScreen(person, phoneName, onEmail = onEmail, onBack = vm::back)
        else -> PinScreen(
            pin = s.pin, onPinChange = vm::onPin, onComplete = vm::submit,
            title = person.shortName, initials = person.initials, prompt = SharedPhoneWords.of("pin.enter"), phoneName = phoneName,
            backLabel = SharedPhoneWords.of("pin.back"), onBack = vm::back,
            problem = s.problem, wrongTimes = s.wrongTimes, busy = s.busy, enabled = paused == null,
            notice = paused?.let { left ->
                {
                    DriverAlert(
                        DriverAlertKind.Muted, Res.drawable.lucide_clock,
                        title = SharedPhoneWords.of("phone.paused.title"), description = SharedPhoneWords.of("phone.paused.text", "wait" to left),
                    )
                }
            },
            footer = {
                PinLink(
                    if (paused != null) SharedPhoneWords.of("pin.locked.email") else SharedPhoneWords.of("pin.forgot"),
                    onClick = onEmail, enabled = !s.busy,
                )
            },
        )
    }
}

/** "14:32" while PIN sign-in is paused, then null. A clock on the screen: nothing is read by it. */
@Composable
private fun rememberPause(untilMillis: Long?, onOver: () -> Unit): String? {
    var left by remember(untilMillis) { mutableStateOf(untilMillis?.let { countdown(it, nowEpochMillis()) }) }
    LaunchedEffect(untilMillis) {
        val until = untilMillis ?: return@LaunchedEffect
        while (nowEpochMillis() < until) {
            left = countdown(until, nowEpochMillis())
            delay(1_000)
        }
        left = null
        onOver()
    }
    return left
}

@Composable
fun RosterScreen(s: RosterUiState, phoneName: String, onChoose: (RosterPerson) -> Unit, onRetry: () -> Unit, onEmail: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            DriverWordmark(size = 24.sp)
            PhoneName(phoneName)
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(SharedPhoneWords.of("roster.title"), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
                Text(SharedPhoneWords.of("roster.explain"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            val roster = s.roster
            when {
                s.failed != null && roster == null -> DriverState(
                    icon = Res.drawable.lucide_wifi_off, title = SharedPhoneWords.of("roster.failed"), body = s.failed,
                    actionLabel = SharedPhoneWords.of("handover.retry"), onAction = onRetry, actionIcon = Res.drawable.lucide_refresh_cw,
                )
                roster == null -> RosterSkeleton()
                roster.people.isEmpty() -> Text(SharedPhoneWords.of("roster.empty"), style = MaterialTheme.typography.bodyLarge)
                else -> {
                    People(SharedPhoneWords.of("roster.today"), roster.people.filter { it.group == "today" }, onChoose, onEmail)
                    People(SharedPhoneWords.of("roster.recent"), roster.people.filter { it.group != "today" }, onChoose, onEmail)
                }
            }
        }
        Box(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
            DriverButton(
                SharedPhoneWords.of("roster.notListed"), onClick = onEmail, style = DriverButtonStyle.Outline, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun People(label: String, people: List<RosterPerson>, onChoose: (RosterPerson) -> Unit, onEmail: () -> Unit) {
    if (people.isEmpty()) return
    Column {
        DriverSectionLabel(label)
        DriverGroup {
            people.forEachIndexed { i, p ->
                DriverRow(
                    title = p.shortName,
                    meta = when {
                        p.pinLocked -> SharedPhoneWords.of("roster.locked")
                        !p.hasPin -> SharedPhoneWords.of("roster.noPin")
                        else -> p.line
                    },
                    last = i == people.lastIndex,
                    // With no PIN there is nothing to type: the email code is where one is chosen.
                    onClick = { if (p.hasPin) onChoose(p) else onEmail() },
                    leading = { Initials(p.initials, 48.dp, quiet = p.pinLocked) },
                    trailing = {
                        DriverIcon(
                            if (p.pinLocked) Res.drawable.lucide_lock else Res.drawable.lucide_chevron_right,
                            size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                )
            }
        }
    }
}

@Composable
private fun RosterSkeleton() {
    DriverLoading(label = "Loading drivers") {
        Column {
            DriverSectionLabel(SharedPhoneWords.of("roster.today"))
            DriverGroup {
                repeat(3) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Initials("", 48.dp, quiet = true)
                        Column(Modifier.weight(1f)) {
                            DriverSkeletonText(MaterialTheme.typography.bodyLarge, widthFraction = 0.4f)
                            DriverSkeletonText(MaterialTheme.typography.bodyMedium, widthFraction = 0.7f)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PinLockedScreen(person: RosterPerson, phoneName: String, onEmail: () -> Unit, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        PhoneName(phoneName, Modifier.align(Alignment.End))
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Initials(person.initials, 72.dp)
            Text(person.shortName, fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
            DriverAlert(
                DriverAlertKind.Problem, Res.drawable.lucide_lock,
                title = SharedPhoneWords.of("pin.locked.title"), description = SharedPhoneWords.of("pin.locked.text"), modifier = Modifier.padding(top = 12.dp),
            )
        }
        DriverButton(SharedPhoneWords.of("pin.locked.email"), onClick = onEmail, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("pin.back"), onClick = onBack, style = DriverButtonStyle.Outline, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
fun PhoneRemovedScreen(onContinue: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        DriverWordmark(Modifier.padding(top = 8.dp))
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            DriverState(Res.drawable.lucide_smartphone, SharedPhoneWords.of("removed.title"), SharedPhoneWords.of("removed.text"))
        }
        DriverButton(SharedPhoneWords.of("removed.button"), onClick = onContinue, icon = Res.drawable.lucide_mail, modifier = Modifier.fillMaxWidth())
    }
}
