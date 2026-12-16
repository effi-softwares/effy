package com.effyshopping.customer.mobile.features.account.presentation

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.auth.AuthError
import com.effyshopping.customer.mobile.core.auth.AuthStep
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavigator
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.core.presentation.EffyPasswordField
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.session.SessionManager
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.account.domain.RequestPasswordChallenge
import com.effyshopping.customer.mobile.features.account.domain.SetPassword
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmPasswordReset
import com.effyshopping.customer.mobile.features.auth.domain.SignInWithPassword
import com.effyshopping.customer.mobile.features.auth.domain.StartPasswordReset
import com.effyshopping.customer.mobile.features.auth.presentation.PASSWORD_MIN_LENGTH
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.mobile.kit.ui.OTP_LENGTH
import com.effyshopping.mobile.kit.ui.OtpInput
import com.effyshopping.mobile.kit.ui.OtpVariant
import com.effyshopping.mobile.kit.ui.isCompleteOtp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Adding or changing a password, in one sheet over Security - the same three steps either way: the code emailed to the account
 * (sent as the sheet opens), the new password, done. A first password is written with the step-up code, a new one through the reset
 * code: no current password is asked for, the emailed code proves it is you, as it does at sign-in.
 *
 * The write revokes every session, and this device then signs itself back in. Do not simplify that away: Cognito's revocation is
 * all-or-nothing, and the backend's `globalSignOut` after the write is the security control ("I think someone else has access"). The
 * shopper has just proven who they are and typed the new password, so the flow signs straight back in with it. If that fails, it
 * fails closed: signs out locally and sends the shopper to sign in.
 */

private enum class PasswordStep { CODE, PASSWORD }

data class PasswordFlowUiState(
    val loading: Boolean = false,
    val error: String? = null,
    val maskedDestination: String? = null,
    val done: Boolean = false,
    /** False when the silent re-sign-in failed and the shopper must sign in by hand. */
    val staySignedIn: Boolean = false,
)

class PasswordFlowViewModel(
    private val requestChallenge: RequestPasswordChallenge,
    private val setPasswordUseCase: SetPassword,
    private val startResetUseCase: StartPasswordReset,
    private val confirmResetUseCase: ConfirmPasswordReset,
    private val signInWithPasswordUseCase: SignInWithPassword,
    private val session: SessionManager,
    private val navigator: CustomerNavigator,
) : ViewModel() {
    private val _state = MutableStateFlow(PasswordFlowUiState())
    val state = _state.asStateFlow()

    fun clearError() {
        _state.value = _state.value.copy(error = null)
    }

    /**
     * Start (or restart) the flow: a fresh state - the last run's "done" must never carry into this one - and a code emailed at once.
     * A first password is written with the step-up code; a new one with the reset code.
     */
    fun start(firstPassword: Boolean, email: String) {
        _state.value = PasswordFlowUiState()
        sendCode(firstPassword, email)
    }

    fun sendCode(firstPassword: Boolean, email: String) = if (firstPassword) sendSetCode() else sendResetCode(email)

    private fun sendSetCode() = launch {
        _state.value = _state.value.copy(maskedDestination = requestChallenge())
    }

    /** The address is the account's - never typed. */
    private fun sendResetCode(email: String) = launch {
        when (val step = startResetUseCase(email)) {
            is AuthStep.NeedsOtp -> _state.value = _state.value.copy(maskedDestination = mask(email))
            is AuthStep.Failed -> _state.value = _state.value.copy(error = authMessage(step.error))
            else -> _state.value = _state.value.copy(error = "Something went wrong. Try again.")
        }
    }

    fun setPassword(email: String, code: String, newPassword: String) = launch {
        setPasswordUseCase(code.trim(), newPassword)
        finish(email, newPassword)
    }

    fun confirmReset(email: String, code: String, newPassword: String) = launch {
        confirmResetUseCase(email, code.trim(), newPassword)
        finish(email, newPassword)
    }

    /** When the silent re-sign-in failed: to sign-in, pushed onto Home - the session is gone, so backing out must land where a guest can be. */
    fun signInAgain() {
        navigator.resetToRoot()
        navigator.selectTab(CustomerNavKey.Home)
        navigator.resetToRoot()
        navigator.push(CustomerNavKey.SignIn())
    }

    /**
     * The write succeeded, so every session - including this one - has just been revoked.
     *
     * Re-authenticate with the credential the shopper just chose, so this device continues while
     * every other one stays evicted. See the file header for why both halves matter.
     *
     * Fails closed. If the re-sign-in does not come back `Done`, we sign out locally rather than
     * leave the app rendering an account behind a revoked credential.
     */
    private suspend fun finish(email: String, newPassword: String) {
        val step = runCatching { signInWithPasswordUseCase(email, newPassword) }.getOrNull()
        if (step is AuthStep.Done) {
            session.onSignedIn()
            _state.value = _state.value.copy(done = true, staySignedIn = true)
        } else {
            session.signOutLocally()
            _state.value = _state.value.copy(done = true, staySignedIn = false)
        }
    }

    private inline fun launch(crossinline block: suspend () -> Unit) {
        _state.value = _state.value.copy(loading = true, error = null)
        viewModelScope.launch {
            try {
                block()
            } catch (e: AppException) {
                _state.value = _state.value.copy(error = message(e.error))
            } finally {
                _state.value = _state.value.copy(loading = false)
            }
        }
    }

    private fun mask(email: String): String {
        val at = email.indexOf('@')
        return if (at <= 0) email else "${email.first()}•••${email.substring(at)}"
    }

    /** The auth driver speaks its own error language; this screen shows one vocabulary either way. */
    private fun authMessage(e: AuthError): String = when (e) {
        AuthError.InvalidCredentials, AuthError.NotConfirmed -> "That email or password isn't right."
        AuthError.CodeIncorrect -> "That code isn't right."
        AuthError.CodeExpired -> "That code has expired. Send a new one."
        is AuthError.RateLimited -> "Too many attempts. Please wait a little and try again."
        AuthError.Network -> "No connection. Check your network and try again."
        AuthError.Unavailable -> "We're having trouble right now. Try again shortly."
        AuthError.AccountExists, AuthError.Unexpected, AuthError.Cancelled, AuthError.ProviderUnverified -> "Something went wrong. Try again."
    }

    private fun message(e: AppError): String = when (e) {
        is AppError.Validation -> e.message
        AppError.WrongPassword -> "That current password isn't right."
        AppError.WrongPasswordMode -> "Please reopen this screen and try again."
        is AppError.RateLimited -> "Too many attempts. Please wait a little and try again."
        AppError.Network -> "No connection. Check your network and try again."
        AppError.Forbidden -> "This account can't be used."
        AppError.Unauthenticated -> "Please sign in again."
        else -> "Something went wrong. Try again."
    }
}

/** The password sheet: [firstPassword] when the account has none yet. Opening it emails the code. */
@Composable
fun PasswordSheet(container: AppContainer, email: String, firstPassword: Boolean, onClose: () -> Unit) {
    val vm = passwordFlowViewModel(container)
    val state by vm.state.collectAsState()
    var step by rememberSaveable { mutableStateOf(PasswordStep.CODE) }
    var code by rememberSaveable { mutableStateOf("") }
    var next by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(Unit) { vm.start(firstPassword, email) }

    when {
        state.done -> EffySheet(
            title = null,
            onDismiss = { if (state.staySignedIn) onClose() else vm.signInAgain() },
            primaryLabel = if (state.staySignedIn) "Done" else "Sign in",
            onPrimary = { if (state.staySignedIn) onClose() else vm.signInAgain() },
            cancelLabel = null,
        ) {
            EffyPageHero(
                title = if (firstPassword) "Password set" else "Password changed",
                icon = Res.drawable.lucide_check,
                iconTint = EffyRoles.brand,
                body = if (state.staySignedIn) {
                    "We signed out your other devices, so anyone else who was signed in will need the new password."
                } else {
                    "For your security this signed you out everywhere - sign in with your new password."
                },
            )
        }

        step == PasswordStep.CODE -> EffySheet(
            title = "Check your email",
            onDismiss = onClose,
            // The code is not spent here - it travels with the new password in one request. Exactly six digits, so a longer paste
            // leaves the action off rather than advancing with a reshaped value.
            primaryLabel = "Continue",
            onPrimary = { step = PasswordStep.PASSWORD },
            primaryEnabled = isCompleteOtp(code),
            cancelLabel = null,
        ) {
            Text(
                state.maskedDestination?.let { "Enter the $OTP_LENGTH-digit code we sent to $it." } ?: "Sending a code to $email…",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OtpInput(
                value = code,
                onValueChange = { code = it; vm.clearError() },
                onSubmit = { if (isCompleteOtp(code)) step = PasswordStep.PASSWORD },
                enabled = !state.loading,
                variant = OtpVariant.Cells,
            )
            state.error?.let { EffyInlineError(it) }
            EffyTextLink("Send a new code", onClick = { code = ""; vm.sendCode(firstPassword, email) }, enabled = !state.loading)
        }

        else -> {
            val tooShort = next.isNotEmpty() && next.length < PASSWORD_MIN_LENGTH
            val mismatch = confirm.isNotEmpty() && confirm != next
            EffySheet(
                title = if (firstPassword) "Choose a password" else "Choose a new password",
                onDismiss = onClose,
                primaryLabel = if (firstPassword) "Set password" else "Change password",
                onPrimary = { if (firstPassword) vm.setPassword(email, code, next) else vm.confirmReset(email, code, next) },
                primaryEnabled = next.length >= PASSWORD_MIN_LENGTH && confirm == next && !state.loading,
                primaryLoading = state.loading,
                cancelLabel = null,
            ) {
                Text(
                    "At least $PASSWORD_MIN_LENGTH characters. This signs you out on your other devices.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                EffyPasswordField(
                    label = "New password", value = next, onValueChange = { next = it; vm.clearError() },
                    placeholder = "At least $PASSWORD_MIN_LENGTH characters",
                    error = if (tooShort) "Use at least $PASSWORD_MIN_LENGTH characters." else null,
                )
                EffyPasswordField(
                    label = "Confirm new password", value = confirm, onValueChange = { confirm = it; vm.clearError() },
                    error = if (mismatch) "These passwords don't match." else null,
                )
                state.error?.let { EffyInlineError(it) }
                // A wrong or expired code is only found here, when it is sent with the password.
                EffyTextLink("Use a different code", onClick = { code = ""; vm.clearError(); step = PasswordStep.CODE })
            }
        }
    }
}

@Composable
private fun passwordFlowViewModel(container: AppContainer) = viewModel {
    PasswordFlowViewModel(
        container.requestPasswordChallenge,
        container.setPassword,
        container.startPasswordReset,
        container.confirmPasswordReset,
        container.signInWithPassword,
        container.session,
        container.navigator,
    )
}
