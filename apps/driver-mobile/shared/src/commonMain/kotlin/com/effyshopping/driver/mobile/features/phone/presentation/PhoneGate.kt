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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.core.offline.PendingAction
import com.effyshopping.driver.mobile.core.phones.Gate
import com.effyshopping.driver.mobile.core.phones.HandOverReason
import com.effyshopping.driver.mobile.core.phones.HandOverResult
import com.effyshopping.driver.mobile.core.phones.NeedsPin
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.PinProblem
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.phones.Unlock
import com.effyshopping.driver.mobile.core.phones.initialsOf
import com.effyshopping.driver.mobile.core.phones.pinProblem
import com.effyshopping.driver.mobile.core.phones.shortName
import com.effyshopping.driver.mobile.core.observability.AnalyticsEvent
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverGroup
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverRow
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.core.presentation.DriverWordmark
import com.effyshopping.driver.mobile.core.session.SessionState
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_clock
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_refresh_ccw
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_wifi_off
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What the shell may ask of an Effy phone; null on a personal one, where nothing changes. */
class PhoneActions(
    val phoneName: String,
    val lock: () -> Unit,
    val changePin: () -> Unit,
    val endShift: (offDuty: Boolean) -> Unit,
)

private sealed interface Leaving {
    data object No : Leaving
    data class Busy(val reason: HandOverReason) : Leaving
    data class Waiting(val reason: HandOverReason, val offDuty: Boolean, val count: Int, val labels: List<String>) : Leaving
    data class Refused(val reason: HandOverReason, val offDuty: Boolean, val actions: List<PendingAction>) : Leaving
}

/**
 * Stands between a signed-in driver and their work on an Effy phone (124). [content] keeps its place underneath the lock -
 * the driver comes back to the screen they left - and is never drawn before the platform knows who is on the phone.
 */
@Composable
fun PhoneGate(container: AppContainer, session: SessionState.SignedIn, content: @Composable (PhoneActions?) -> Unit) {
    val phones = container.phones
    val phone by phones.phone.collectAsState()
    val name = phone?.name
    if (name == null) {
        content(null)
        return
    }
    val gate by phones.gate.collectAsState()
    val scope = rememberCoroutineScope()
    var leaving by remember { mutableStateOf<Leaving>(Leaving.No) }
    var changingPin by remember { mutableStateOf(false) }

    fun leave(reason: HandOverReason, offDuty: Boolean = false, seenRefused: Boolean = false) {
        if (leaving is Leaving.Busy) return
        leaving = Leaving.Busy(reason)
        scope.launch {
            // On the app's own scope: signing out ends this screen, and must not end the hand-over half way.
            leaving = when (val r = container.handOver(reason, offDuty, seenRefused)) {
                HandOverResult.Done -> Leaving.No
                is HandOverResult.Waiting -> Leaving.Waiting(reason, offDuty, r.count, r.labels)
                is HandOverResult.Refused -> Leaving.Refused(reason, offDuty, r.actions)
            }
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { phones.onAway() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) {
        phones.onBack()
        if (phones.isOver() && leaving == Leaving.No) leave(HandOverReason.OVERNIGHT)
    }
    // Everyone is signed out overnight, also from an app left open on the screen.
    LaunchedEffect(gate) {
        val left = phones.millisLeft() ?: return@LaunchedEffect
        delay(left)
        if (leaving == Leaving.No) leave(HandOverReason.OVERNIGHT)
    }

    val driver = session.driver
    val who = shortName(driver.name.ifBlank { driver.workEmail })
    when (val g = gate) {
        Gate.Starting -> Surface(Modifier.fillMaxSize()) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { DriverWordmark() } }
        is Gate.StartFailed -> StartFailedScreen(
            g.offline,
            onRetry = { scope.launch { phones.onSignedIn(driver.id) } },
            onSignOut = { scope.launch { container.session.signOutLocally() } },
        )
        is Gate.Pin -> OwedPin(container, g.needs, who, initialsOf(driver.name), name, onSwitch = { leave(HandOverReason.SWITCH_DRIVER) })
        Gate.Open, Gate.Locked, Gate.Covered -> Box(Modifier.fillMaxSize()) {
            content(PhoneActions(name, lock = phones::lock, changePin = { changingPin = true }, endShift = { offDuty -> leave(HandOverReason.END_SHIFT, offDuty) }))
            // Under the full-screen window, so no strip of work shows behind the system bars.
            if (gate != Gate.Open) Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {}
        }
    }

    // Full-screen windows, so they are above any sheet that was open when the phone was put down.
    if (changingPin && gate == Gate.Open) {
        Over(onBack = { changingPin = false }) { ChangePin(container, name, onDone = { changingPin = false }) }
    }
    if (gate == Gate.Covered) Over { }
    if (gate == Gate.Locked) {
        Over { LockedScreen(container, who, initialsOf(driver.name), name, onSwitch = { leave(HandOverReason.SWITCH_DRIVER) }, onEnded = { leave(HandOverReason.PIN_TRIES) }) }
    }
    when (val l = leaving) {
        Leaving.No -> Unit
        is Leaving.Busy -> Over { LeavingScreen(null, emptyList(), busy = true, onRetry = {}, onBack = null) }
        is Leaving.Waiting -> Over {
            LeavingScreen(l.count, l.labels, busy = false, onRetry = { leave(l.reason, l.offDuty) }, onBack = if (l.reason.canWait) ({ leaving = Leaving.No }) else null)
        }
        is Leaving.Refused -> Over { RefusedScreen(l.actions, onContinue = { leave(l.reason, l.offDuty, seenRefused = true) }) }
    }
}

/** A full-screen window over everything. Not a dialog to choose in: the app itself, until it is answered. */
@Composable
private fun Over(onBack: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Dialog(
        onDismissRequest = { onBack?.invoke() },
        properties = DialogProperties(dismissOnBackPress = onBack != null, dismissOnClickOutside = false, usePlatformDefaultWidth = false),
    ) { Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { content() } }
}

@Composable
private fun StartFailedScreen(offline: Boolean, onRetry: () -> Unit, onSignOut: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp)) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            DriverState(
                if (offline) Res.drawable.lucide_wifi_off else Res.drawable.lucide_circle_alert,
                SharedPhoneWords.of("signIn.failed"), SharedPhoneWords.of(if (offline) "error.offline" else "error.failed"),
            )
        }
        DriverButton(SharedPhoneWords.of("handover.retry"), onClick = onRetry, icon = Res.drawable.lucide_refresh_cw, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("pin.back"), onClick = onSignOut, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

private fun pinAnswerProblem(a: PhoneAnswer<*>): String = when (a) {
    is PhoneAnswer.PinWrong -> SharedPhoneWords.triesLeft(a.triesLeft)
    PhoneAnswer.PinLocked -> SharedPhoneWords.of("pin.locked.title")
    is PhoneAnswer.TooEasy -> SharedPhoneWords.of("tooEasy.title")
    PhoneAnswer.Offline -> SharedPhoneWords.of("error.offline")
    PhoneAnswer.Unrecognised -> SharedPhoneWords.of("error.unrecognised")
    PhoneAnswer.CurrentPinRequired -> SharedPhoneWords.of("change.current")
    else -> SharedPhoneWords.of("error.failed")
}

/** After an email code: a first PIN, or the one they have - with the way to replace one they have forgotten. */
@Composable
private fun OwedPin(container: AppContainer, needs: NeedsPin, who: String, initials: String, phoneName: String, onSwitch: () -> Unit) {
    var choosing by remember(needs) { mutableStateOf(needs == NeedsPin.CHOOSE) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { container.analyticsDriver.capture(AnalyticsEvent.PhoneSignedIn("email_code")) }
    if (choosing) {
        ChoosePin(phoneName, onBack = if (needs == NeedsPin.ENTER) ({ choosing = false }) else null, onChosen = { container.phones.choosePin(it, null) }, onDone = {}, onSwitch = onSwitch)
        return
    }
    var pin by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var wrong by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    PinScreen(
        pin = pin, onPinChange = { pin = it; problem = null },
        onComplete = { typed ->
            busy = true
            scope.launch {
                val a = container.phones.enterOwedPin(typed)
                busy = false
                pin = ""
                if (a !is PhoneAnswer.Ok) {
                    problem = pinAnswerProblem(a)
                    if (a is PhoneAnswer.PinWrong) wrong++
                }
            }
        },
        title = who, initials = initials, prompt = SharedPhoneWords.of("afterEmail.text"), phoneName = phoneName, problem = problem, wrongTimes = wrong, busy = busy,
        footer = {
            PinLink(SharedPhoneWords.of("afterEmail.forgot"), onClick = { choosing = true }, enabled = !busy)
            PinLink(SharedPhoneWords.of("locked.switch"), onClick = onSwitch, enabled = !busy)
        },
    )
}

/** Choose a PIN, then enter it again. [onDone] runs once the platform has it. */
@Composable
internal fun ChoosePin(
    phoneName: String, onBack: (() -> Unit)?, onChosen: suspend (String) -> PhoneAnswer<Unit>, onDone: () -> Unit, onSwitch: (() -> Unit)? = null,
) {
    var first by remember { mutableStateOf<String?>(null) }
    var pin by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var tooEasy by remember { mutableStateOf(false) }
    var wrong by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun startAgain(why: String?, easy: Boolean) { first = null; pin = ""; problem = why; tooEasy = easy; wrong++ }
    val confirming = first != null
    PinScreen(
        pin = pin, onPinChange = { pin = it; problem = null; tooEasy = false },
        onComplete = { typed ->
            val chosen = first
            when {
                // Its own phone number is the server's to know; everything else is said at once.
                chosen == null && pinProblem(typed) != null -> startAgain(null, easy = true)
                chosen == null -> { first = typed; pin = "" }
                chosen != typed -> startAgain(SharedPhoneWords.of("confirm.mismatch"), easy = false)
                else -> {
                    busy = true
                    scope.launch {
                        val a = onChosen(typed)
                        busy = false
                        when (a) {
                            is PhoneAnswer.Ok -> onDone()
                            is PhoneAnswer.TooEasy -> startAgain(null, easy = a.problem != PinProblem.LENGTH)
                            else -> { pin = ""; problem = pinAnswerProblem(a) }
                        }
                    }
                }
            }
        },
        title = SharedPhoneWords.of(if (confirming) "confirm.title" else "choose.title"),
        prompt = SharedPhoneWords.of(if (confirming) "confirm.text" else "choose.text"),
        phoneName = phoneName, backLabel = "Back", onBack = if (confirming) ({ first = null; pin = "" }) else onBack,
        problem = problem, wrongTimes = wrong, busy = busy,
        topStart = { Text(SharedPhoneWords.of("choose.step", "n" to if (confirming) 2 else 1), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) },
        notice = if (tooEasy) ({ DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = SharedPhoneWords.of("tooEasy.title"), description = SharedPhoneWords.of("tooEasy.text")) }) else null,
        footer = { onSwitch?.let { PinLink(SharedPhoneWords.of("locked.switch"), onClick = it, enabled = !busy) } },
    )
}

/** Account → Change your PIN: the one they have, then the new one twice. */
@Composable
private fun ChangePin(container: AppContainer, phoneName: String, onDone: () -> Unit) {
    var current by remember { mutableStateOf<String?>(null) }
    var pin by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var wrong by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val known = current
    if (known != null) {
        ChoosePin(phoneName, onBack = { current = null; pin = "" }, onChosen = { container.phones.choosePin(it, known) }, onDone = onDone)
        return
    }
    PinScreen(
        pin = pin, onPinChange = { pin = it; problem = null },
        onComplete = { typed ->
            busy = true
            scope.launch {
                val a = container.phones.checkCurrentPin(typed)
                busy = false
                pin = ""
                if (a is PhoneAnswer.Ok) current = typed else {
                    problem = pinAnswerProblem(a)
                    if (a is PhoneAnswer.PinWrong) wrong++
                }
            }
        },
        title = SharedPhoneWords.of("change.title"), prompt = SharedPhoneWords.of("change.current"), phoneName = phoneName, backLabel = "Back", onBack = onDone,
        problem = problem, wrongTimes = wrong, busy = busy,
    )
}

/** Locked: who, and their PIN. No work, no inbox, nothing of theirs. */
@Composable
private fun LockedScreen(container: AppContainer, who: String, initials: String, phoneName: String, onSwitch: () -> Unit, onEnded: () -> Unit) {
    var pin by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var wrong by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val online by container.connectivity.online.collectAsState(initial = true)
    val scope = rememberCoroutineScope()
    PinScreen(
        pin = pin, onPinChange = { pin = it; problem = null },
        onComplete = { typed ->
            busy = true
            scope.launch {
                val r = container.phones.unlock(typed)
                busy = false
                pin = ""
                when (r) {
                    Unlock.Opened -> Unit
                    is Unlock.Wrong -> { problem = SharedPhoneWords.triesLeft(r.triesLeft); wrong++ }
                    Unlock.NeedsSignal -> { problem = SharedPhoneWords.of("locked.needsSignal"); wrong++ }
                    Unlock.Ended -> onEnded()
                    Unlock.Failed -> problem = SharedPhoneWords.of("error.failed")
                }
            }
        },
        title = who, initials = initials, prompt = SharedPhoneWords.of("locked.prompt"), phoneName = phoneName, problem = problem, wrongTimes = wrong, busy = busy,
        topStart = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                DriverIcon(Res.drawable.lucide_lock, size = 18.dp)
                Text(SharedPhoneWords.of("locked.label"), style = MaterialTheme.typography.titleMedium)
            }
        },
        notice = if (!online && problem == null) ({ DriverAlert(DriverAlertKind.Muted, Res.drawable.lucide_wifi_off, title = SharedPhoneWords.of("locked.offline")) }) else null,
        footer = { PinLink(SharedPhoneWords.of("locked.switch"), onClick = onSwitch, enabled = !busy) },
    )
}

/** Work still to be sent: nobody else signs in until it is. */
@Composable
private fun LeavingScreen(count: Int?, labels: List<String>, busy: Boolean, onRetry: () -> Unit, onBack: (() -> Unit)?) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (count == null) {
                Box(Modifier.fillMaxWidth().padding(top = 120.dp), contentAlignment = Alignment.Center) { DriverWordmark() }
            } else {
                DriverIcon(Res.drawable.lucide_wifi_off, size = 28.dp, modifier = Modifier.padding(top = 24.dp))
                Text(
                    if (count == 0) SharedPhoneWords.of("error.offline") else SharedPhoneWords.waiting(count),
                    fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() },
                )
                if (count > 0) {
                    Text(SharedPhoneWords.of("handover.text"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    DriverGroup {
                        labels.forEachIndexed { i, l ->
                            DriverRow(title = l, last = i == labels.lastIndex, leading = { DriverIcon(Res.drawable.lucide_clock, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                        }
                    }
                }
            }
        }
        if (count != null) {
            DriverButton(SharedPhoneWords.of("handover.retry"), onClick = onRetry, loading = busy, icon = Res.drawable.lucide_refresh_cw, modifier = Modifier.fillMaxWidth())
            onBack?.let { DriverButton(SharedPhoneWords.of("handover.back"), onClick = it, style = DriverButtonStyle.Outline, modifier = Modifier.fillMaxWidth()) }
        }
    }
}

/** What the platform would not take, said before the phone goes to someone else. */
@Composable
private fun RefusedScreen(actions: List<PendingAction>, onContinue: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DriverIcon(Res.drawable.lucide_refresh_ccw, size = 28.dp, modifier = Modifier.padding(top = 24.dp))
            Text(SharedPhoneWords.of("refused.title"), fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
            Text(SharedPhoneWords.of("refused.text"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            DriverGroup { actions.forEachIndexed { i, a -> DriverRow(title = a.label, last = i == actions.lastIndex, leading = { DriverIcon(Res.drawable.lucide_circle_alert) }) } }
        }
        DriverButton(SharedPhoneWords.of("refused.continue"), onClick = onContinue, modifier = Modifier.fillMaxWidth())
    }
}
