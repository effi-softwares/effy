package com.effyshopping.driver.mobile.features.auth.presentation

import com.effyshopping.driver.mobile.core.presentation.DriverGlyph
import com.effyshopping.driver.mobile.core.presentation.DriverHeroTone
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverHero
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverShape
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverStop
import com.effyshopping.driver.mobile.core.presentation.DriverTextField
import com.effyshopping.driver.mobile.core.presentation.DriverWordmark
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_left
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_scan_line
import com.effyshopping.mobile.kit.ui.OtpInput
import com.effyshopping.mobile.kit.ui.OtpVariant

/**
 * Sign in (canvas `Auth`, `Auth-Code`, `Auth-Error`): work email, then a six-digit code. No password,
 * no self sign-up - driver accounts are set up by a manager.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun SignInScreen(
    state: AuthUiState,
    onEmailChange: (String) -> Unit,
    onCodeChange: (String) -> Unit,
    onPrimaryAction: () -> Unit,
    onResend: () -> Unit,
    onDifferentEmail: () -> Unit,
    onBack: () -> Boolean,
    @Suppress("UNUSED_PARAMETER") reducedMotion: Boolean = false,
    otpInputOverride: (@Composable () -> Unit)? = null,
    /** 124: set this phone up as an Effy phone; null where it already is one. */
    onSetUp: (() -> Unit)? = null,
    /** 124: back to who's driving, on an Effy phone. */
    onBackToRoster: (() -> Unit)? = null,
    /** 128: opens a driver document (`driver-privacy`, `driver-terms`) in the app, over sign-in. */
    onOpenDocument: (String) -> Unit = {},
) {
    BackHandler(enabled = state.stage == AuthStage.Code && !state.isBusy) { onBack() }
    val code = state.stage == AuthStage.Code
    Column(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
        Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp)) {
            if (code) {
                Box(
                    Modifier.size(DriverSize.target).clip(CircleShape).clickable(enabled = !state.isBusy, role = Role.Button) { onDifferentEmail() }
                        .semantics { contentDescription = "Back to email" },
                    contentAlignment = Alignment.Center,
                ) { DriverIcon(Res.drawable.lucide_chevron_left, size = 26.dp, tint = EffyRoles.link) }
            }
            if (!code && onBackToRoster != null) {
                Box(
                    Modifier.size(DriverSize.target).clip(CircleShape).clickable(enabled = !state.isBusy, role = Role.Button, onClick = onBackToRoster)
                        .semantics { contentDescription = SharedPhoneWords.of("pin.back") },
                    contentAlignment = Alignment.Center,
                ) { DriverIcon(Res.drawable.lucide_chevron_left, size = 26.dp, tint = EffyRoles.link) }
            }
            DriverWordmark(Modifier.align(Alignment.CenterEnd).padding(end = 20.dp), size = 24.sp)
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp).widthIn(max = 480.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(Modifier.padding(top = 40.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (code) "Enter your code" else "Sign in to Effy Driver",
                    style = MaterialTheme.typography.displayLarge,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    if (code) "We sent a 6-digit code to ${state.maskedDestination ?: "your work email"}. It works for a few minutes."
                    else "Use your work email. We'll email you a 6-digit code - there's no password.",
                    style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (code) CodeStage(state, onCodeChange, onPrimaryAction, onResend, onDifferentEmail, otpInputOverride)
            else EmailStage(state, onEmailChange, onPrimaryAction)
        }
        Column(
            Modifier.fillMaxWidth().padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (!code && onSetUp != null) {
                Column(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(SharedPhoneWords.of("setup.prompt"), style = MaterialTheme.typography.titleSmall)
                    Text(SharedPhoneWords.of("setup.explain"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    DriverButton(
                        SharedPhoneWords.of("setup.button"), onClick = onSetUp, style = DriverButtonStyle.Secondary, icon = Res.drawable.lucide_scan_line,
                        enabled = !state.isBusy, modifier = Modifier.fillMaxWidth().testTag("auth_set_up_phone"),
                    )
                }
            }
            if (!code) {
                Text(
                    "No account? Driver accounts are set up by your manager.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
            // The uniform escape hatch: shown to everyone, always - never conditional on
            // whether the address exists, which would make this line an account-enumeration oracle.
            Text(
                "Code not arriving? Email hello@effyshopping.com",
                style = MaterialTheme.typography.bodySmall,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.testTag("auth_stuck_note"),
            )
            // Both stores require the privacy notice inside the app, reachable before signing in.
            if (!code) LegalLinks(onOpenDocument)
        }
    }
}

/** The driver's documents (128): opened in the app, over sign-in, offline too. */
@Composable
private fun LegalLinks(onOpenDocument: (String) -> Unit) {
    Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        LegalLink("Privacy notice") { onOpenDocument("driver-privacy") }
        Text("·", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        LegalLink("Terms of use") { onOpenDocument("driver-terms") }
    }
}

@Composable
private fun LegalLink(label: String, onClick: () -> Unit) {
    Text(
        label,
        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
        color = EffyRoles.link,
        modifier = Modifier.heightIn(min = DriverSize.target).clip(DriverShape.compact).clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 8.dp).wrapContentHeight(),
    )
}

@Composable
private fun EmailStage(state: AuthUiState, onEmailChange: (String) -> Unit, onSubmit: () -> Unit) {
    val problem = state.fieldError.takeIf { it == AuthFieldError.InvalidEmail }?.let { "Enter a valid work email." }
    DriverMessage(state.message?.takeIf { problem == null }?.let { DriverSaid(it) }, centred = false)
    DriverTextField(
        value = state.emailInput,
        onValueChange = onEmailChange,
        label = "Work email",
        placeholder = "you@effyshopping.com",
        enabled = !state.isBusy,
        problem = problem,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Go),
    )
    DriverButton(
        "Email me a code",
        onClick = onSubmit,
        enabled = state.canSubmit,
        loading = state.submission == AuthSubmission.SendingCode,
        modifier = Modifier.fillMaxWidth().testTag("auth_primary_action"),
    )
}

@Composable
private fun CodeStage(
    state: AuthUiState,
    onCodeChange: (String) -> Unit,
    onSubmit: () -> Unit,
    onResend: () -> Unit,
    onDifferentEmail: () -> Unit,
    otpInputOverride: (@Composable () -> Unit)?,
) {
    val codeError = when (state.fieldError) {
        AuthFieldError.MissingCode -> "Enter the complete 6-digit code."
        AuthFieldError.InvalidCode -> "That code isn't right. Check it and try again."
        AuthFieldError.ExpiredCode -> "That code has expired. Send another code."
        // A locked-out driver is told what can still work, not to "try again".
        AuthFieldError.LockedOut -> "Too many attempts. For your security this code is locked - send another, or call dispatch if it keeps happening."
        else -> null
    }
    // Checked as soon as the sixth digit is in. Only a changed code is sent again, so a refused one never spends a try by itself.
    var tried by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(state.codeInput) {
        if (state.canSubmit && state.codeInput != tried) {
            tried = state.codeInput
            onSubmit()
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Your code", style = MaterialTheme.typography.labelMedium)
        if (otpInputOverride != null) {
            otpInputOverride()
        } else {
            OtpInput(
                value = state.codeInput,
                onValueChange = onCodeChange,
                onSubmit = onSubmit,
                enabled = !state.isBusy,
                isError = codeError != null,
                variant = OtpVariant.Cells,
                autoFocus = true,
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            )
        }
        val shown = codeError ?: state.message
        if (shown != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                DriverIcon(Res.drawable.lucide_circle_alert, size = 14.dp, tint = EffyRoles.problem)
                Text(shown, style = MaterialTheme.typography.labelSmall, color = EffyRoles.problem)
            }
        } else {
            Text("That's ${state.codeInput.count { it.isDigit() }} of 6 digits.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (state.submission == AuthSubmission.ConfirmingCode) {
        Row(
            Modifier.fillMaxWidth().semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CircularProgressIndicator(Modifier.size(20.dp), color = MaterialTheme.colorScheme.primary, strokeWidth = 2.dp)
            Text("Checking your code…", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
        }
    }
    Text(
        if (state.resendRemainingSeconds > 0) "Didn't get it? Send another code in ${state.resendRemainingSeconds}s" else "Didn't get it? Send another code",
        style = MaterialTheme.typography.labelLarge, color = if (state.canResend) EffyRoles.link else MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        modifier = Modifier.fillMaxWidth().clip(CircleShape).clickable(enabled = state.canResend, role = Role.Button, onClick = onResend).padding(vertical = 16.dp),
    )
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
        Text("Wrong email? ", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            "Change it",
            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
            color = EffyRoles.link,
            modifier = Modifier
                .clickable(enabled = !state.isBusy, role = Role.Button, onClick = onDifferentEmail)
                .padding(vertical = 12.dp)
                .testTag("auth_different_email"),
        )
    }
}

/** A driver account that is switched off or not set up (canvas `Auth-Refused`). */
@Composable
fun RefusedScreen(onSignOut: () -> Unit) {
    DriverStop(
        title = "This account can't be used",
        text = "Your driver account is switched off or not set up yet. If you think this is a mistake, talk to your manager.",
        hero = { DriverHero(DriverGlyph.Alert, DriverHeroTone.Problem) },
    ) { DriverButton("Sign out", onClick = onSignOut, style = DriverButtonStyle.Secondary, modifier = Modifier.fillMaxWidth()) }
}
