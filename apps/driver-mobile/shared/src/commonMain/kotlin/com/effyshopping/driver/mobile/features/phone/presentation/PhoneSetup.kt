package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.core.phones.PhoneAnswer
import com.effyshopping.driver.mobile.core.phones.PhoneCode
import com.effyshopping.driver.mobile.core.phones.PhoneManager
import com.effyshopping.driver.mobile.core.phones.RegisteredPhone
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.platform.rememberCameraPermissionRequester
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverDoneHero
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverIconButton
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverSteps
import com.effyshopping.driver.mobile.core.presentation.DriverTextField
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.presentation.driverEnter
import com.effyshopping.driver.mobile.core.scan.PackageScanner
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_flashlight
import com.effyshopping.driver.mobile.resources.lucide_flashlight_off
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_user_round
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class PhoneSetupState(val busy: Boolean = false, val problem: String? = null, val ready: RegisteredPhone? = null)

/** Sets this phone up with back-office's code. */
class PhoneSetupViewModel(private val phones: PhoneManager) : ViewModel() {
    private val _state = MutableStateFlow(PhoneSetupState())
    val state = _state.asStateFlow()

    fun use(read: String) {
        if (_state.value.busy || _state.value.ready != null) return
        val code = PhoneCode.parse(read) ?: run {
            _state.value = PhoneSetupState(problem = SharedPhoneWords.of("scan.invalid"))
            return
        }
        _state.value = PhoneSetupState(busy = true)
        viewModelScope.launch {
            _state.value = when (val a = phones.register(code)) {
                is PhoneAnswer.Ok -> PhoneSetupState(ready = a.value)
                PhoneAnswer.NameTaken -> PhoneSetupState(problem = SharedPhoneWords.of("scan.nameTaken"))
                PhoneAnswer.Offline -> PhoneSetupState(problem = SharedPhoneWords.of("error.offline"))
                PhoneAnswer.Unrecognised -> PhoneSetupState(problem = SharedPhoneWords.of("error.unrecognised"))
                PhoneAnswer.CodeInvalid -> PhoneSetupState(problem = SharedPhoneWords.of("scan.invalid"))
                else -> PhoneSetupState(problem = SharedPhoneWords.of("error.failed"))
            }
        }
    }

    fun clearProblem() {
        _state.value = _state.value.copy(problem = null)
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun PhoneSetupFlow(container: AppContainer, onDone: () -> Unit) {
    val vm = viewModel { PhoneSetupViewModel(container.phones) }
    val s by vm.state.collectAsState()
    var typing by remember { mutableStateOf(false) }
    // The camera is gone or refused: the code is typed.
    var noCamera by remember { mutableStateOf(false) }
    // A phone nobody has signed in on has not been asked for its camera yet.
    var asked by remember { mutableStateOf(false) }
    val askForCamera = rememberCameraPermissionRequester { asked = true }
    LaunchedEffect(Unit) { askForCamera() }
    val back = { if (typing && !noCamera) typing = false else onDone() }
    if (s.ready == null) BackHandler { back() }
    DriverSteps(
        s.ready?.let { SetupStep.Ready(it.name) } ?: if (typing || noCamera) SetupStep.Type else SetupStep.Scan,
        depth = { if (it == SetupStep.Scan) 0 else if (it == SetupStep.Type) 1 else 2 },
    ) { step ->
        if (step is SetupStep.Ready) {
            PhoneReadyScreen(step.phoneName, onDone)
            return@DriverSteps
        }
        Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
            DriverInlineBar(title = SharedPhoneWords.of("scan.heading"), backLabel = "Sign in", onBack = { back() })
            if (step == SetupStep.Type) TypeCode(s, vm)
            else ScanCode(s, cameraReady = asked, onCode = vm::use, onType = { vm.clearProblem(); typing = true }, onNoCamera = { noCamera = true })
        }
    }
}

private sealed interface SetupStep {
    data object Scan : SetupStep
    data object Type : SetupStep
    data class Ready(val phoneName: String) : SetupStep
}

@Composable
private fun ScanCode(s: PhoneSetupState, cameraReady: Boolean, onCode: (String) -> Unit, onType: () -> Unit, onNoCamera: () -> Unit) {
    var torch by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth().weight(1f).clip(EffyStorefrontShape.banner).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
            if (cameraReady) PackageScanner(Modifier.fillMaxSize(), torchOn = torch, onCode = onCode, onUnavailable = { onNoCamera() }, parse = PhoneCode::scanned)
            ScanFrame(busy = s.busy)
            Box(Modifier.align(Alignment.BottomEnd).padding(12.dp).clip(CircleShape).background(MaterialTheme.colorScheme.background)) {
                DriverIconButton(if (torch) Res.drawable.lucide_flashlight_off else Res.drawable.lucide_flashlight, if (torch) "Torch off" else "Torch on", { torch = !torch })
            }
        }
        Text(
            SharedPhoneWords.of("scan.title"), fontSize = 22.sp, lineHeight = 28.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp).semantics { heading() },
        )
        Text(SharedPhoneWords.of("scan.explain"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        DriverMessage(s.problem?.let { DriverSaid(it) })
        DriverButton(SharedPhoneWords.of("scan.type"), onClick = onType, style = DriverButtonStyle.Secondary, loading = s.busy, enabled = !s.busy, modifier = Modifier.fillMaxWidth())
    }
}

/** Four corners to hold the code in, and a line that looks for it. Found: the corners draw in and turn blue. */
@Composable
private fun ScanFrame(busy: Boolean) {
    val still = LocalReducedMotion.current
    val ink by animateColorAsState(if (busy) EffyRoles.link else EffyRoles.brandForeground, tween(160), label = "ink")
    val side by animateDpAsState(if (busy) 200.dp else 236.dp, if (still) snap() else spring(dampingRatio = 0.6f, stiffness = 400f), label = "side")
    val sweep = if (busy || still) null else rememberInfiniteTransition(label = "look").animateFloat(0.06f, 0.94f, infiniteRepeatable(tween(1700, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "sweep")
    Canvas(Modifier.size(side)) {
        val w = 4.dp.toPx()
        val arm = 34.dp.toPx()
        val r = 18.dp.toPx()
        val e = size.width
        val corner = Path().apply {
            moveTo(w / 2, arm)
            lineTo(w / 2, r)
            quadraticTo(w / 2, w / 2, r, w / 2)
            lineTo(arm, w / 2)
        }
        repeat(4) { i -> rotate(90f * i) { drawPath(corner, ink, style = Stroke(w, cap = StrokeCap.Round)) } }
        sweep?.let { drawLine(ink, Offset(e * 0.1f, e * it.value), Offset(e * 0.9f, e * it.value), 2.dp.toPx(), StrokeCap.Round, alpha = 0.85f) }
    }
}

@Composable
private fun TypeCode(s: PhoneSetupState, vm: PhoneSetupViewModel) {
    var typed by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Text(SharedPhoneWords.of("scan.explain"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        DriverTextField(
            value = typed, onValueChange = { typed = it.take(16); vm.clearProblem() }, label = SharedPhoneWords.of("scan.typeLabel"), placeholder = "K7P 4QX 2MN",
            problem = s.problem, enabled = !s.busy, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
        )
        DriverButton(SharedPhoneWords.of("setup.button"), onClick = { vm.use(typed) }, enabled = typed.isNotBlank() && !s.busy, loading = s.busy, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
fun PhoneReadyScreen(name: String, onContinue: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 28.dp).padding(top = 56.dp, bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            DriverDoneHero()
            Text(
                SharedPhoneWords.of("ready.title"), fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.4).sp, fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center, modifier = Modifier.padding(top = 18.dp).driverEnter(3).semantics { heading() },
            )
            PhoneName(name, Modifier.driverEnter(4))
            Text(
                SharedPhoneWords.of("ready.explain"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center, modifier = Modifier.driverEnter(5),
            )
            Column(Modifier.fillMaxWidth().padding(top = 28.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
                listOf(Res.drawable.lucide_user_round, Res.drawable.lucide_lock, Res.drawable.lucide_log_out).forEachIndexed { i, icon ->
                    Row(Modifier.fillMaxWidth().driverEnter(6 + i), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                        DriverIcon(icon, size = 24.dp, tint = EffyRoles.link, modifier = Modifier.padding(top = 2.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(SharedPhoneWords.of("ready.point${i + 1}.title"), style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold))
                            Text(SharedPhoneWords.of("ready.point${i + 1}.text"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
        Box(Modifier.padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp)) {
            DriverButton(SharedPhoneWords.of("ready.continue"), onClick = onContinue, modifier = Modifier.fillMaxWidth())
        }
    }
}
