package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverIconButton
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverTextField
import com.effyshopping.driver.mobile.core.scan.PackageScanner
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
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
    val ready = s.ready
    if (ready != null) {
        PhoneReadyScreen(ready.name, onDone)
        return
    }
    BackHandler { if (typing && !noCamera) typing = false else onDone() }
    Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
        DriverInlineBar(title = SharedPhoneWords.of("scan.heading"), backLabel = "Sign in", onBack = { if (typing && !noCamera) typing = false else onDone() })
        if (typing || noCamera) TypeCode(s, vm) else ScanCode(s, cameraReady = asked, onCode = vm::use, onType = { vm.clearProblem(); typing = true }, onNoCamera = { noCamera = true })
    }
}

@Composable
private fun ScanCode(s: PhoneSetupState, cameraReady: Boolean, onCode: (String) -> Unit, onType: () -> Unit, onNoCamera: () -> Unit) {
    var torch by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth().weight(1f).clip(EffyStorefrontShape.banner).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
            if (cameraReady) PackageScanner(Modifier.fillMaxSize(), torchOn = torch, onCode = onCode, onUnavailable = { onNoCamera() }, parse = PhoneCode::scanned)
            Box(Modifier.size(232.dp).border(3.dp, EffyRoles.brandForeground, EffyStorefrontShape.banner))
            Box(Modifier.align(Alignment.BottomEnd).padding(12.dp).clip(CircleShape).background(MaterialTheme.colorScheme.background)) {
                DriverIconButton(if (torch) Res.drawable.lucide_flashlight_off else Res.drawable.lucide_flashlight, if (torch) "Torch off" else "Torch on", { torch = !torch })
            }
        }
        Text(SharedPhoneWords.of("scan.title"), style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold), textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
        Text(SharedPhoneWords.of("scan.explain"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        s.problem?.let { DriverAlert(DriverAlertKind.Problem, Res.drawable.lucide_circle_alert, title = it) }
        DriverButton(SharedPhoneWords.of("scan.type"), onClick = onType, style = DriverButtonStyle.Outline, loading = s.busy, enabled = !s.busy, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun TypeCode(s: PhoneSetupState, vm: PhoneSetupViewModel) {
    var typed by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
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
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp)) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Box(Modifier.padding(top = 32.dp).size(64.dp).clip(CircleShape).background(EffyRoles.brandFill), contentAlignment = Alignment.Center) {
                DriverIcon(Res.drawable.lucide_check, size = 34.dp, tint = EffyRoles.brandForeground)
            }
            Text(SharedPhoneWords.of("ready.title"), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
            PhoneName(name)
            Text(SharedPhoneWords.of("ready.explain"), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            listOf(Res.drawable.lucide_user_round, Res.drawable.lucide_lock, Res.drawable.lucide_log_out).forEachIndexed { i, icon ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Box(Modifier.size(40.dp).clip(EffyStorefrontShape.card).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) { DriverIcon(icon, size = 20.dp) }
                    Column(Modifier.weight(1f)) {
                        Text(SharedPhoneWords.of("ready.point${i + 1}.title"), style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold))
                        Text(SharedPhoneWords.of("ready.point${i + 1}.text"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        DriverButton(SharedPhoneWords.of("ready.continue"), onClick = onContinue, modifier = Modifier.fillMaxWidth())
    }
}
