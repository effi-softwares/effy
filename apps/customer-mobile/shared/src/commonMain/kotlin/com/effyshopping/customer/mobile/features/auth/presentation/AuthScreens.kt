package com.effyshopping.customer.mobile.features.auth.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.auth.AuthError
import com.effyshopping.customer.mobile.core.auth.AuthStep
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.nav.CUSTOMER_TAB_ROOTS
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavigator
import com.effyshopping.customer.mobile.core.nav.LocalNavBack
import com.effyshopping.customer.mobile.core.nav.OtpPurpose
import com.effyshopping.customer.mobile.core.platform.rememberOpenMailApp
import com.effyshopping.customer.mobile.core.presentation.EffyBackArrow
import com.effyshopping.customer.mobile.core.presentation.EffyChip
import com.effyshopping.customer.mobile.core.presentation.EffyField
import com.effyshopping.customer.mobile.core.presentation.EffyIconButton
import com.effyshopping.customer.mobile.core.presentation.EffyIconChip
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyInlineLink
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPasswordField
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyShape
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyTargetSpacer
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffyWordmark
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.core.session.SessionManager
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmOtp
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmPasswordReset
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmSignUp
import com.effyshopping.customer.mobile.features.auth.domain.ContinueWithEmail
import com.effyshopping.customer.mobile.features.auth.domain.EMAIL_DOMAINS
import com.effyshopping.customer.mobile.features.auth.domain.MAX_OTP_ATTEMPTS
import com.effyshopping.customer.mobile.features.auth.domain.ResendSignInCode
import com.effyshopping.customer.mobile.features.auth.domain.ResendSignUpCode
import com.effyshopping.customer.mobile.features.auth.domain.ResendVerdict
import com.effyshopping.customer.mobile.features.auth.domain.SignInProvider
import com.effyshopping.customer.mobile.features.auth.domain.SignInWithPassword
import com.effyshopping.customer.mobile.features.auth.domain.SignInWithProvider
import com.effyshopping.customer.mobile.features.auth.domain.SignInWords
import com.effyshopping.customer.mobile.features.auth.domain.offeredProviders
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.customer.mobile.core.platform.platformTag
import com.effyshopping.customer.mobile.features.auth.domain.StartPasswordReset
import com.effyshopping.customer.mobile.features.auth.domain.cooldownAfterSend
import com.effyshopping.customer.mobile.features.auth.domain.emailTypoFix
import com.effyshopping.customer.mobile.features.auth.domain.looksLikeEmail
import com.effyshopping.customer.mobile.features.auth.domain.resendVerdict
import com.effyshopping.customer.mobile.features.auth.domain.tallyAfterResend
import com.effyshopping.customer.mobile.features.auth.domain.tallyAttempt
import com.effyshopping.customer.mobile.features.legal.presentation.CustomerLegalLinksText
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.ic_apple_logo
import com.effyshopping.customer.mobile.resources.ic_google_g
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.lucide_mail
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.customer.mobile.resources.lucide_x
import com.effyshopping.customer.mobile.resources.welcome_cart
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.ui.OTP_LENGTH
import com.effyshopping.mobile.kit.ui.OtpInput
import com.effyshopping.mobile.kit.ui.OtpVariant
import com.effyshopping.mobile.kit.ui.isCompleteOtp
import com.effyshopping.mobile.kit.ui.sheetBottomPadding
import kotlin.math.PI
import kotlin.math.cos
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.painterResource

const val PASSWORD_MIN_LENGTH = 12 // mirrors the platform policy (shared-types PASSWORD_MIN_LENGTH)

/**
 * Which action is in flight, not merely that one is: screens offer two ("Sign in", "Email me a code instead"), and the
 * spinner belongs in the pressed control.
 */
enum class AuthSubmission {
    Idle,
    SendingCode,
    ConfirmingCode,
    ResendingCode,
    SigningIn,
    ResettingPassword,

    /** 132: Google's or Apple's page is open in the system browser. */
    ContinuingWithGoogle,
    ContinuingWithApple,
}

/** The sign-in journey's one observable state. The address and [returnTo] are in it, so every step knows both. */
data class AuthUiState(
    val submission: AuthSubmission = AuthSubmission.Idle,
    val error: String? = null,
    val info: String? = null,
    /** The address in play, as the shopper typed it (normalised) - the code step says where to look. */
    val email: String = "",
    /** Wrong codes so far in this session. The platform's cap is 3 (`OTP_MAX_ATTEMPTS`). */
    val attemptsUsed: Int = 0,
    /**
     * Codes sent in this flow. The platform allows twenty per address per clock hour and the 21st is refused while still
     * returning a normal-looking challenge - so counting locally is the only honest defence.
     */
    val sendsThisFlow: Int = 0,
    /** Seconds until "send another code" becomes available. */
    val resendRemaining: Int = 0,
    /** True once the attempt allowance is spent - the session is over, not merely wrong. */
    val exhausted: Boolean = false,
    /** A new account's code was confirmed: whatever sign-in step follows, the journey goes on to its three steps. */
    val joining: Boolean = false,
    val returnTo: CustomerNavKey? = null,
) {
    /** Anything in flight. */
    val loading: Boolean get() = submission != AuthSubmission.Idle

    /** Is this control the one that is waiting? */
    fun busyWith(action: AuthSubmission): Boolean = submission == action
}

/**
 * The sign-in journey: one email step for everyone ([ContinueWithEmail]), the emailed code, the password route and recovery.
 * A confirmed new account goes on to its three steps (`JoinScreens.kt`); anyone else lands where they began. Errors never
 * say whether an address has an account.
 */
class AuthViewModel(
    private val continueWithEmailUseCase: ContinueWithEmail,
    private val confirmSignUpUseCase: ConfirmSignUp,
    private val signInWithPasswordUseCase: SignInWithPassword,
    private val signInWithProviderUseCase: SignInWithProvider,
    private val confirmOtpUseCase: ConfirmOtp,
    private val resendSignInCodeUseCase: ResendSignInCode,
    private val resendSignUpCodeUseCase: ResendSignUpCode,
    private val startPasswordResetUseCase: StartPasswordReset,
    private val confirmPasswordResetUseCase: ConfirmPasswordReset,
    private val session: SessionManager,
    private val navigator: CustomerNavigator,
) : ViewModel() {
    private val _state = MutableStateFlow(AuthUiState())
    val state = _state.asStateFlow()

    /** Clear what a step said on entering another; never the whole state (it holds the address the code went to). */
    fun clearTransient() { _state.value = _state.value.copy(error = null, info = null) }

    /**
     * 132: "Continue with Google" / "Continue with Apple". The provider's page opens in the system browser; the linking
     * trigger puts the identity into the one account for its verified email, so there is no join here - like the
     * website, a first Google sign-in lands where the shopper began. Closing the page says nothing.
     */
    fun continueWith(provider: SignInProvider, returnTo: CustomerNavKey?) {
        if (_state.value.loading) return
        _state.value = AuthUiState(returnTo = returnTo)
        val action = if (provider == SignInProvider.Google) AuthSubmission.ContinuingWithGoogle else AuthSubmission.ContinuingWithApple
        launch(action) {
            when (val step = signInWithProviderUseCase(provider)) {
                is AuthStep.Done -> finishJourney(_state.value)
                is AuthStep.Failed -> _state.value = _state.value.copy(error = providerMessage(provider, step.error))
                // The hosted page has no code step; anything else is the provider not finishing.
                else -> _state.value = _state.value.copy(error = SignInWords.unavailable(provider))
            }
        }
    }

    private fun providerMessage(provider: SignInProvider, e: AuthError): String? = when (e) {
        AuthError.Cancelled -> null
        AuthError.ProviderUnverified -> SignInWords.unverified(provider)
        AuthError.Network -> "No connection. Check your network and try again."
        is AuthError.RateLimited -> "Too many attempts. Please wait a little and try again."
        else -> SignInWords.unavailable(provider)
    }

    /** "Continue" on the email step, and "Email me a code instead" on the password step. */
    fun continueWithEmail(email: String, returnTo: CustomerNavKey?) {
        beginFlow(email, returnTo)
        drive(AuthSubmission.SendingCode) { continueWithEmailUseCase(normalise(email)) }
    }

    fun signInWithPassword(email: String, password: String, returnTo: CustomerNavKey?) {
        beginFlow(email, returnTo)
        drive(AuthSubmission.SigningIn, passwordRoute = true) { signInWithPasswordUseCase(normalise(email), password) }
    }

    /**
     * Send another code. The ceiling is checked before the call: past twenty sends the platform silently refuses while
     * still answering normally, so firing anyway would leave the shopper waiting for an email that does not exist.
     */
    fun resendCode(purpose: OtpPurpose) {
        if (!mayResend()) return
        val s = _state.value
        launch(AuthSubmission.ResendingCode) {
            val step = when (purpose) {
                OtpPurpose.SIGN_UP -> resendSignUpCodeUseCase(s.email)
                OtpPurpose.SIGN_IN -> resendSignInCodeUseCase(s.email)
            }
            noteResent(step)
        }
    }

    fun submitOtp(route: CustomerNavKey.VerifyOtp, code: String) {
        when (route.purpose) {
            OtpPurpose.SIGN_IN -> drive(AuthSubmission.ConfirmingCode) { confirmOtpUseCase(code) }
            OtpPurpose.SIGN_UP -> {
                _state.value = _state.value.copy(joining = true)
                drive(AuthSubmission.ConfirmingCode) { confirmSignUpUseCase(route.email, code) }
            }
        }
    }

    /** "Forgot password?" on the password step: email a reset code, then open recovery for the same address. */
    fun startRecovery(email: String, returnTo: CustomerNavKey?) {
        val address = normalise(email)
        _state.value = AuthUiState(email = address, returnTo = returnTo)
        launch(AuthSubmission.SendingCode) {
            when (val step = startPasswordResetUseCase(address)) {
                is AuthStep.Failed -> _state.value = _state.value.copy(error = message(step.error, passwordRoute = true))
                else -> {
                    noteCodeSent()
                    navigator.push(CustomerNavKey.Recovery(address, returnTo))
                }
            }
        }
    }

    fun resendRecoveryCode(email: String) {
        if (!mayResend()) return
        launch(AuthSubmission.ResendingCode) { noteResent(startPasswordResetUseCase(normalise(email))) }
    }

    /**
     * The code and the new password go in one request (a separate "verify" would create a "you may now set a password"
     * state worth stealing), finished at the backend. Then the shopper is signed in with it, there and then.
     */
    fun confirmRecovery(email: String, code: String, newPassword: String, returnTo: CustomerNavKey?) {
        if (newPassword.length < PASSWORD_MIN_LENGTH) return
        launch(AuthSubmission.ResettingPassword) {
            val saved = try {
                confirmPasswordResetUseCase(email, code, newPassword)
                true
            } catch (e: AppException) {
                _state.value = _state.value.copy(error = messageForApp(e))
                false
            }
            if (saved) {
                when (signInWithPasswordUseCase(email, newPassword)) {
                    is AuthStep.Done -> finishJourney(_state.value.copy(returnTo = returnTo))
                    // Saved, but the sign-in did not finish here: the password step says what to do.
                    else -> {
                        navigator.push(CustomerNavKey.SignInPassword(email, returnTo))
                        _state.value = _state.value.copy(info = "Password saved. Sign in with your new password.")
                    }
                }
            }
        }
    }

    // plumbing

    /** Lowercased as well as trimmed - the platform's per-address rate limit is keyed on `HMAC(email)`. */
    private fun normalise(email: String) = email.trim().lowercase()

    private fun beginFlow(email: String, returnTo: CustomerNavKey?) {
        _state.value = AuthUiState(email = normalise(email), returnTo = returnTo)
    }

    private fun mayResend(): Boolean {
        val s = _state.value
        return when (resendVerdict(s.sendsThisFlow, s.resendRemaining, s.loading)) {
            ResendVerdict.Busy, ResendVerdict.Cooldown -> false
            ResendVerdict.Ceiling -> {
                _state.value = s.copy(error = "We can't send another code to this address right now. Check your spam folder, or try again later.")
                false
            }
            ResendVerdict.Allowed -> true
        }
    }

    private fun noteResent(step: AuthStep) {
        _state.value = when (step) {
            is AuthStep.Failed -> _state.value.copy(error = message(step.error, passwordRoute = false))
            // Point at the newest email: two codes can arrive out of order and the older one no longer works.
            else -> _state.value.copy(
                error = null,
                info = "New code sent. Use the newest email, because the older code no longer works.",
                // A resend starts a new Cognito session, whose attempt list is empty.
                attemptsUsed = tallyAfterResend().used,
                exhausted = tallyAfterResend().exhausted,
            )
        }
        if (step !is AuthStep.Failed) noteCodeSent()
    }

    /** Start the cooldown and count the send. */
    private fun noteCodeSent() {
        _state.value = _state.value.copy(sendsThisFlow = _state.value.sendsThisFlow + 1, resendRemaining = cooldownAfterSend())
        viewModelScope.launch {
            while (_state.value.resendRemaining > 0) {
                delay(1_000)
                _state.value = _state.value.copy(resendRemaining = _state.value.resendRemaining - 1)
            }
        }
    }

    private fun drive(action: AuthSubmission, passwordRoute: Boolean = false, block: suspend () -> AuthStep) {
        launch(action) {
            val before = _state.value
            when (val step = block()) {
                is AuthStep.Done -> if (before.joining) startJoining(before) else finishJourney(before)
                // The same code screen whatever the address is for; only what confirming it does differs.
                is AuthStep.NeedsOtp, is AuthStep.NeedsSignUpConfirmation -> {
                    val purpose = if (step is AuthStep.NeedsOtp) OtpPurpose.SIGN_IN else OtpPurpose.SIGN_UP
                    _state.value = before.copy(error = null)
                    noteCodeSent()
                    navigator.push(CustomerNavKey.VerifyOtp(before.email, purpose, before.returnTo))
                }
                is AuthStep.Failed -> {
                    // A refused code costs one of three attempts, and the third ends the session rather than merely being wrong.
                    val codeRefused = step.error == AuthError.CodeIncorrect || step.error == AuthError.CodeExpired
                    val tally = tallyAttempt(before.attemptsUsed, codeRefused)
                    _state.value = before.copy(
                        error = message(step.error, passwordRoute),
                        attemptsUsed = tally.used,
                        exhausted = tally.exhausted,
                    )
                }
            }
        }
    }

    /** A new account: signed in, and on to step 1 from the root of the tab that asked (nothing of sign-in to go back to). */
    private suspend fun startJoining(before: AuthUiState) {
        session.onSignedIn()
        navigator.resetToRoot()
        navigator.push(CustomerNavKey.JoinName(before.returnTo))
    }

    private suspend fun finishJourney(before: AuthUiState) {
        session.onSignedIn()
        navigator.endSignIn(before.returnTo, landOnHome = false)
    }

    private inline fun launch(action: AuthSubmission, crossinline block: suspend () -> Unit) {
        _state.value = _state.value.copy(submission = action, error = null)
        viewModelScope.launch {
            try {
                block()
            } finally {
                _state.value = _state.value.copy(submission = AuthSubmission.Idle)
            }
        }
    }

    /**
     * Route-aware: `NotAuthorizedException` ([AuthError.InvalidCredentials]) is a credential mismatch on the password route
     * but spent attempts on the code route. An account never confirmed reads like a wrong password, so neither route says
     * whether an address has an account.
     */
    private fun message(e: AuthError, passwordRoute: Boolean): String = when (e) {
        AuthError.InvalidCredentials, AuthError.NotConfirmed ->
            if (passwordRoute) "That email or password isn't right." else "That didn't work. Send a new code and try again."
        // "wasn't accepted", not "is wrong": the platform cannot tell a mistyped code from a superseded one.
        AuthError.CodeIncorrect -> {
            val left = MAX_OTP_ATTEMPTS - (_state.value.attemptsUsed + 1)
            if (left > 0) "That code wasn't accepted. Check it and try again. You have $left ${if (left == 1) "try" else "tries"} left."
            else "That code wasn't accepted."
        }
        AuthError.CodeExpired -> "That code has expired. Send another one."
        is AuthError.RateLimited -> "Too many attempts. Please wait a little and try again."
        AuthError.Network -> "No connection. Check your network and try again."
        AuthError.Unavailable -> "We're having trouble right now. Try again shortly."
        // Handled by the email step before it could be shown.
        AuthError.AccountExists, AuthError.Unexpected, AuthError.Cancelled, AuthError.ProviderUnverified -> "Something went wrong. Try again."
    }

    private fun messageForApp(e: AppException): String = when (val error = e.error) {
        is AppError.Validation -> error.message
        AppError.Network -> "No connection. Check your network and try again."
        else -> "Something went wrong. Try again."
    }
}

/**
 * Where a sign-in journey ends: the screen they were interrupted on is opened again, a gated tab they tapped is selected, and
 * a new account with nowhere to go back to lands on Home. Always from the root of the tab that asked, never `resetTo(Home)`.
 */
internal fun CustomerNavigator.endSignIn(returnTo: CustomerNavKey?, landOnHome: Boolean) {
    resetToRoot()
    when {
        returnTo != null && returnTo !in CUSTOMER_TAB_ROOTS -> push(returnTo)
        returnTo != null -> selectTab(returnTo)
        landOnHome -> selectTab(CustomerNavKey.Home)
    }
}

// Screens

@Composable
fun AuthRoutes(container: AppContainer, route: CustomerNavKey, onTopIcons: (Boolean?) -> Unit = {}) {
    val vm = viewModel {
        AuthViewModel(
            container.continueWithEmail, container.confirmSignUp, container.signInWithPassword, container.signInWithProvider, container.confirmOtp,
            container.resendSignInCode, container.resendSignUpCode, container.startPasswordReset, container.confirmPasswordReset,
            container.session, container.navigator,
        )
    }
    LaunchedEffect(route) { vm.clearTransient() }
    when (route) {
        is CustomerNavKey.SignIn -> WelcomeScreen(container, vm, route.returnTo, onTopIcons)
        is CustomerNavKey.SignInEmail -> EmailScreen(container, vm, route.returnTo)
        is CustomerNavKey.SignInPassword -> PasswordScreen(vm, route)
        is CustomerNavKey.VerifyOtp -> CodeScreen(container, vm, route)
        is CustomerNavKey.Recovery -> RecoveryScreen(vm, route)
        else -> {}
    }
}

/**
 * The welcome: the blue ground under the status bar, the full cart, the headline, and the ways in on a white panel - Google
 * and Apple only where this build offers them (`offeredProviders`: on iPhone, Google only with Apple), then email.
 */
@Composable
private fun WelcomeScreen(container: AppContainer, vm: AuthViewModel, returnTo: CustomerNavKey?, onTopIcons: (Boolean?) -> Unit) {
    val state by vm.state.collectAsState()
    DisposableEffect(Unit) {
        onTopIcons(true)
        onDispose { onTopIcons(null) }
    }
    val ink = MaterialTheme.colorScheme.onPrimary
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary)) {
        Box(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).heightIn(min = 56.dp).padding(horizontal = EffySpacing.s)) {
            EffyBackArrow(tint = ink, modifier = Modifier.align(Alignment.CenterStart))
            EffyWordmark(size = 24.sp, color = ink, dotColor = EffyRoles.brandMuted, modifier = Modifier.align(Alignment.Center))
        }
        WelcomeCart(ink, Modifier.weight(1f).fillMaxWidth())
        Column(
            Modifier.fillMaxWidth().padding(horizontal = EffySpacing.xxl).padding(top = EffySpacing.s, bottom = EffySpacing.xxl),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
        ) {
            Text(
                "Your shop, one tap away.",
                style = MaterialTheme.typography.displayLarge,
                color = ink,
                modifier = Modifier.semantics { heading() },
            )
            Text("Sign in or join to check out and track your orders.", style = MaterialTheme.typography.bodyMedium, color = ink.copy(alpha = 0.86f))
        }
        Column(
            Modifier
                .fillMaxWidth()
                .background(EffySurface.page)
                .padding(horizontal = EffySpacing.xxl)
                .padding(top = EffySpacing.xxl)
                .sheetBottomPadding(),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            val providers = remember { offeredProviders(AppConfig.googleSignIn, AppConfig.appleSignIn, platformTag()) }
            if (SignInProvider.Google in providers) {
                // The mark is never recoloured (Google's guidelines): the four-colour G, untinted.
                EffySecondaryButton(
                    SignInWords.CONTINUE_WITH_GOOGLE,
                    onClick = { vm.continueWith(SignInProvider.Google, returnTo) },
                    enabled = !state.loading,
                    loading = state.busyWith(AuthSubmission.ContinuingWithGoogle),
                    leading = { Image(painterResource(Res.drawable.ic_google_g), contentDescription = null, modifier = Modifier.size(18.dp)) },
                )
            }
            if (SignInProvider.Apple in providers) {
                // The ink fill (black, white in dark) Apple's guidelines ask for, the logo in the label's colour.
                EffyPrimaryButton(
                    SignInWords.CONTINUE_WITH_APPLE,
                    onClick = { vm.continueWith(SignInProvider.Apple, returnTo) },
                    enabled = !state.loading,
                    loading = state.busyWith(AuthSubmission.ContinuingWithApple),
                    destructive = true,
                    leading = { Icon(painterResource(Res.drawable.ic_apple_logo), contentDescription = null, modifier = Modifier.size(18.dp)) },
                )
            }
            EffyPrimaryButton(
                "Continue with email",
                onClick = { container.navigator.push(CustomerNavKey.SignInEmail(returnTo)) },
                enabled = !state.loading,
                leading = { Icon(painterResource(Res.drawable.lucide_mail), contentDescription = null, modifier = Modifier.size(20.dp)) },
            )
            val error = state.error
            if (error != null) {
                EffyInlineError(error, Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite })
            }
            TermsNotice(container, centred = true)
        }
    }
}

/** The cart picture's width over its height (its soft wheel shadow included). */
private const val CART_RATIO = 0.82f

/** A twinkling dot around the cart: where (in the disc's radii from its centre), how big, how bright, when. */
private class WelcomeDot(val x: Float, val y: Float, val size: Dp, val alpha: Float, val phase: Float)

private val WELCOME_DOTS = listOf(
    WelcomeDot(-1.02f, -0.90f, 4.dp, 0.40f, 0f),
    WelcomeDot(0.98f, -0.56f, 3.dp, 0.40f, 0.4f),
    WelcomeDot(0.87f, -1.11f, 5.dp, 0.25f, 0.7f),
    WelcomeDot(-1.07f, 0.20f, 3.dp, 0.35f, 0.2f),
    WelcomeDot(1.05f, 0.45f, 4.dp, 0.30f, 0.55f),
)

/**
 * The full cart on a soft disc with a few twinkling dots. The cart rolls in from the right, settles with a small bounce and
 * then sways a little. Under reduced motion it is simply there.
 */
@Composable
private fun WelcomeCart(ink: Color, modifier: Modifier = Modifier) {
    val full = effyMotionFull()
    val enter = remember { Animatable(if (full) 0f else 1f) }
    LaunchedEffect(Unit) { if (full) enter.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = 180f)) }
    val motion = rememberInfiniteTransition(label = "welcome")
    val sway by motion.animateFloat(
        initialValue = -1.2f,
        targetValue = 1.2f,
        animationSpec = infiniteRepeatable(tween(3_000, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "cartAngle",
    )
    val twinkle by motion.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(3_000, easing = LinearEasing)),
        label = "dotsTwinkle",
    )
    BoxWithConstraints(modifier.padding(vertical = EffySpacing.s).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        // 98% of the room it has, at most 294 dp: a little air round the cart and its shadow.
        val height = (if (maxHeight < 300.dp) maxHeight else 300.dp) * 0.98f
        Canvas(Modifier.fillMaxSize()) {
            val shown = enter.value.coerceIn(0f, 1f)
            val h = height.toPx()
            val radius = h * 0.44f
            val centre = Offset(size.width / 2f, size.height / 2f + h * 0.08f)
            drawCircle(ink.copy(alpha = 0.08f * shown), radius, centre)
            WELCOME_DOTS.forEach { dot ->
                // Each dot dims and shrinks once every three seconds, out of step with the others.
                val k = if (full) 0.5f - 0.5f * cos(2f * PI.toFloat() * ((twinkle + dot.phase) % 1f)) else 0f
                drawCircle(
                    ink.copy(alpha = dot.alpha * (1f - 0.6f * k) * shown),
                    dot.size.toPx() * (1f - 0.4f * k),
                    Offset(centre.x + dot.x * radius, centre.y + dot.y * radius),
                )
            }
        }
        Image(
            painterResource(Res.drawable.welcome_cart),
            contentDescription = null,
            modifier = Modifier
                .height(height)
                .aspectRatio(CART_RATIO)
                .graphicsLayer {
                    val p = enter.value
                    alpha = p.coerceIn(0f, 1f)
                    translationX = (1f - p) * 80.dp.toPx()
                    rotationZ = (1f - p) * 6f + if (full) sway * p.coerceIn(0f, 1f) else 0f
                    transformOrigin = TransformOrigin(0.5f, 1f)
                },
        )
    }
}

/** "What's your email?" - one screen whether or not the address has an account. */
@Composable
private fun EmailScreen(container: AppContainer, vm: AuthViewModel, returnTo: CustomerNavKey?) {
    val state by vm.state.collectAsState()
    var email by rememberSaveable { mutableStateOf(state.email) }
    val address = email.trim()
    val valid = looksLikeEmail(address)
    val fix = emailTypoFix(address)
    val go = { if (valid && !state.loading) vm.continueWithEmail(address, returnTo) }

    AuthPage(
        title = "What’s your email?",
        subtitle = AnnotatedString("We’ll email you a code. New to Effy? The same code creates your account."),
        error = state.error,
        bottomBar = {
            TermsNotice(container)
            EffyPrimaryButton(
                "Continue",
                onClick = go,
                enabled = !state.loading && valid,
                loading = state.busyWith(AuthSubmission.SendingCode),
            )
            EffySecondaryButton(
                "I have a password",
                onClick = { container.navigator.push(CustomerNavKey.SignInPassword(address.lowercase(), returnTo)) },
                enabled = !state.loading && valid,
                leading = { Icon(painterResource(Res.drawable.lucide_lock), contentDescription = null, modifier = Modifier.size(18.dp)) },
            )
        },
    ) {
        // A shopper sent here by Checkout is told their cart waits: true, because sign-in returns to checkout and the
        // device's cart is merged into the account.
        if (returnTo == CustomerNavKey.Checkout) {
            EffyNote("Your cart is saved. Once you’re in, we’ll take you straight back to checkout.", icon = Res.drawable.lucide_shopping_cart)
        }
        EffyField(
            "Email",
            email,
            { email = it },
            placeholder = "you@example.com",
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { go() }),
            trailing = if (email.isEmpty()) null else {
                { EffyIconButton(icon = Res.drawable.lucide_x, contentDescription = "Clear email", onClick = { email = "" }, iconSize = 18.dp) }
            },
        )
        if (fix != null) {
            EmailSuggestion(fix, onUse = { email = fix })
        } else if (address.isNotEmpty() && '@' !in address) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                EMAIL_DOMAINS.forEach { domain -> EffyChip("@$domain", selected = false, onClick = { email = "$address@$domain" }) }
            }
        }
    }
}

/** "Did you mean …gmail.com?" under a likely typo - a tap puts it right. */
@Composable
private fun EmailSuggestion(fix: String, onUse: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(EffyShape.compact)
            .background(EffyRoles.primaryMuted)
            .clickable(onClick = onUse)
            .padding(start = EffySpacing.lg, end = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            buildAnnotatedString {
                append("Did you mean ")
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(fix) }
                append("?")
            },
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f).padding(vertical = EffySpacing.md),
        )
        EffyTextLink("Use it", onClick = onUse)
    }
}

/** A returning shopper's password. The address is shown, never asked again. */
@Composable
private fun PasswordScreen(vm: AuthViewModel, route: CustomerNavKey.SignInPassword) {
    val state by vm.state.collectAsState()
    var password by remember { mutableStateOf("") }
    AuthPage(
        title = "Enter your password",
        subtitle = withAddress("Signing in as ", route.email, "."),
        error = state.error,
        info = state.info,
        bottomBar = {
            EffyPrimaryButton(
                "Sign in",
                onClick = { vm.signInWithPassword(route.email, password, route.returnTo) },
                enabled = !state.loading && password.isNotBlank(),
                loading = state.busyWith(AuthSubmission.SigningIn),
            )
            EffySecondaryButton(
                "Email me a code instead",
                onClick = { vm.continueWithEmail(route.email, route.returnTo) },
                enabled = !state.loading,
                loading = state.busyWith(AuthSubmission.SendingCode),
            )
        },
    ) {
        EffyPasswordField("Password", password, { password = it })
        Box(Modifier.fillMaxWidth()) {
            EffyTextLink("Forgot password?", onClick = { vm.startRecovery(route.email, route.returnTo) }, enabled = !state.loading)
        }
    }
}

/** "Check your email": checked as soon as the sixth digit is in. Only a changed code is sent again. */
@Composable
private fun CodeScreen(container: AppContainer, vm: AuthViewModel, route: CustomerNavKey.VerifyOtp) {
    val state by vm.state.collectAsState()
    var code by rememberSaveable(route) { mutableStateOf("") }
    var tried by rememberSaveable(route) { mutableStateOf("") }
    val openMail = rememberOpenMailApp()

    // The attempt is over - a step, not a toast. The Cognito session really is finished.
    if (state.exhausted) {
        AuthPage(
            title = "Let’s start that again",
            subtitle = AnnotatedString("That code can’t be used any more. We’ll send you a fresh one."),
            error = state.error,
            bottomBar = {
                EffyPrimaryButton(
                    "Send a new code",
                    onClick = { code = ""; tried = ""; vm.resendCode(route.purpose) },
                    enabled = !state.loading,
                    loading = state.busyWith(AuthSubmission.ResendingCode),
                )
            },
        ) {}
        return
    }

    val submit = {
        if (isCompleteOtp(code) && code != tried && !state.loading) {
            tried = code
            vm.submitOtp(route, code)
        }
    }
    LaunchedEffect(code) { submit() }

    AuthPage(
        title = "Check your email",
        subtitle = withAddress("Enter the 6-digit code we sent to ", route.email, "."),
        hero = { EffyIconChip(Res.drawable.lucide_mail, size = 64.dp) },
        error = state.error,
        info = state.info,
        bottomBar = { CodeFooter(openMail) },
    ) {
        OtpInput(
            value = code,
            onValueChange = { code = it },
            onSubmit = submit,
            enabled = !state.loading,
            isError = state.error != null || code.length > OTP_LENGTH,
            variant = OtpVariant.Cells,
            autoFocus = true,
        )
        if (code.length > OTP_LENGTH) {
            // A longer paste is kept and shown, never reshaped into six submittable digits.
            EffyInlineError("That’s ${code.length} digits. An Effy code is always $OTP_LENGTH.")
        }
        if (state.busyWith(AuthSubmission.ConfirmingCode)) {
            CheckingCode()
        } else {
            ResendControl(state = state, onResend = { code = ""; tried = ""; vm.resendCode(route.purpose) })
        }
        EffyInlineLink("Wrong email?", "Change it", onClick = { container.navigator.pop() }, enabled = !state.loading)
    }
}

/** While a code is being checked: said in the action's blue on its tint, with a spinner, where the resend line was. */
@Composable
private fun CheckingCode() {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(EffyShape.compact)
            .background(EffyRoles.primaryMuted)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        CircularProgressIndicator(Modifier.size(20.dp), color = MaterialTheme.colorScheme.primary, strokeWidth = 2.dp)
        Text("Checking your code…", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
    }
}

/** Under every code: how long it lasts, where else to look, and - where the phone has one - the mail app. */
@Composable
private fun CodeFooter(openMail: (() -> Unit)?, primary: (@Composable () -> Unit)? = null) {
    Text(
        "The code works for 5 minutes. Not there? Check your spam folder.",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
    primary?.invoke()
    if (openMail != null) {
        EffySecondaryButton(
            "Open Mail",
            onClick = openMail,
            leading = { Icon(painterResource(Res.drawable.lucide_mail), contentDescription = null, modifier = Modifier.size(18.dp)) },
        )
    }
}

private enum class RecoveryStep { Code, Password }

/**
 * Forgot password: the emailed code, then the new password typed twice. The code is spent with the password, never verified
 * on its own, so a mistyped one is refused on saving; Back on the password step returns to the code.
 */
@Composable
private fun RecoveryScreen(vm: AuthViewModel, route: CustomerNavKey.Recovery) {
    val state by vm.state.collectAsState()
    var step by rememberSaveable { mutableStateOf(RecoveryStep.Code) }
    var code by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    val openMail = rememberOpenMailApp()

    when (step) {
        RecoveryStep.Code -> AuthPage(
            title = "Check your email",
            subtitle = withAddress("Enter the 6-digit code we sent to ", route.email, " to reset your password."),
            hero = { EffyIconChip(Res.drawable.lucide_mail, size = 64.dp) },
            error = state.error,
            info = state.info,
            bottomBar = {
                CodeFooter(openMail, primary = {
                    EffyPrimaryButton("Continue", onClick = { step = RecoveryStep.Password }, enabled = !state.loading && isCompleteOtp(code))
                })
            },
        ) {
            OtpInput(
                value = code,
                onValueChange = { code = it },
                onSubmit = { if (isCompleteOtp(code)) step = RecoveryStep.Password },
                enabled = !state.loading,
                isError = code.length > OTP_LENGTH,
                variant = OtpVariant.Cells,
                autoFocus = true,
            )
            ResendControl(state = state, onResend = { code = ""; vm.resendRecoveryCode(route.email) })
        }

        RecoveryStep.Password -> {
            val long = password.length >= PASSWORD_MIN_LENGTH
            val mismatch = confirm.isNotEmpty() && confirm.length >= password.length && confirm != password
            AuthPage(
                title = "Choose a new password",
                subtitle = withAddress("For ", route.email, ". Use any $PASSWORD_MIN_LENGTH characters. Symbols and numbers are not needed."),
                onBack = { step = RecoveryStep.Code },
                error = state.error,
                bottomBar = {
                    EffyPrimaryButton(
                        "Save password",
                        onClick = { vm.confirmRecovery(route.email, code, password, route.returnTo) },
                        enabled = !state.loading && long && confirm == password,
                        loading = state.busyWith(AuthSubmission.ResettingPassword),
                    )
                },
            ) {
                EffyPasswordField("New password", password, { password = it })
                PasswordLengthMeter(password.length)
                EffyPasswordField(
                    "Confirm password",
                    confirm,
                    { confirm = it },
                    error = if (mismatch) "The passwords don’t match." else null,
                )
            }
        }
    }
}

/** The length rule as a bar: twelve segments fill as the shopper types and turn green at twelve. */
@Composable
private fun PasswordLengthMeter(length: Int) {
    val long = length >= PASSWORD_MIN_LENGTH
    val more = PASSWORD_MIN_LENGTH - length
    Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        Row(
            Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = "${minOf(length, PASSWORD_MIN_LENGTH)} of $PASSWORD_MIN_LENGTH characters" },
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs),
        ) {
            repeat(PASSWORD_MIN_LENGTH) { i ->
                val fill = when {
                    i >= length -> MaterialTheme.colorScheme.outline
                    long -> EffyRoles.brandFill
                    else -> MaterialTheme.colorScheme.primary
                }
                Box(Modifier.weight(1f).height(6.dp).clip(CircleShape).background(fill))
            }
        }
        if (long) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                Icon(painterResource(Res.drawable.lucide_check), contentDescription = null, tint = EffyRoles.brand, modifier = Modifier.size(16.dp))
                Text("Long enough", style = MaterialTheme.typography.labelMedium, color = EffyRoles.brand)
            }
        } else {
            Text(
                if (more == 1) "1 more character" else "$more more characters",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * The page every sign-in and join step shares: Back, the step bar and Skip where they apply; a picture, the title and its line,
 * the fields and what went wrong; the actions on the pinned bar.
 */
@Composable
internal fun AuthPage(
    title: String,
    subtitle: AnnotatedString?,
    error: String? = null,
    info: String? = null,
    step: Int? = null,
    back: Boolean = true,
    onBack: (() -> Unit)? = null,
    onSkip: (() -> Unit)? = null,
    hero: (@Composable () -> Unit)? = null,
    bottomBar: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(EffySurface.page)) {
        AuthPageTop(back = back, onBack = onBack, step = step, onSkip = onSkip)
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = EffySpacing.xxl)
                .padding(top = EffySpacing.lg, bottom = EffySpacing.xxl),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.xxl),
        ) {
            hero?.invoke()
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.xs)) {
                Text(title, style = MaterialTheme.typography.headlineLarge, modifier = Modifier.semantics { heading() })
                if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.lg)) {
                content()
                // An error is black with an icon - the storefront has no red.
                if (error != null) EffyInlineError(error)
                if (info != null) Text(info, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (bottomBar != null) EffyPinnedBar(content = bottomBar)
    }
}

/** The top of an [AuthPage] (and of the join's avatar step): Back or nothing, the step bar, Skip. */
@Composable
internal fun AuthPageTop(back: Boolean = true, onBack: (() -> Unit)? = null, step: Int? = null, onSkip: (() -> Unit)? = null) {
    Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = EffySpacing.s)) {
        if (back) {
            EffyBackArrow(onBack = onBack ?: LocalNavBack.current, modifier = Modifier.align(Alignment.CenterStart))
        } else {
            EffyTargetSpacer()
        }
        if (step != null) JoinStepBar(step, Modifier.align(Alignment.Center))
        if (onSkip != null) EffyTextLink("Skip", onClick = onSkip, modifier = Modifier.align(Alignment.CenterEnd).padding(end = EffySpacing.s))
    }
}

private const val JOIN_STEPS = 3

/** A new account's progress: three short bars, then "Step n of 3". */
@Composable
private fun JoinStepBar(step: Int, modifier: Modifier = Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}, horizontalAlignment = Alignment.CenterHorizontally) {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.xs)) {
            repeat(JOIN_STEPS) { i ->
                Box(
                    Modifier.size(width = 28.dp, height = 4.dp).clip(CircleShape)
                        .background(if (i < step) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline),
                )
            }
        }
        Text(
            "Step $step of $JOIN_STEPS",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = EffySpacing.s),
        )
    }
}

/** A line with the address in it, the address in the text colour so it stands out from the grey around it. */
@Composable
private fun withAddress(before: String, email: String, after: String): AnnotatedString {
    val ink = MaterialTheme.colorScheme.onSurface
    return buildAnnotatedString {
        append(before)
        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = ink)) { append(email) }
        append(after)
    }
}

/** The terms notice, wherever an account may be created. Full contrast on purpose: low-contrast terms are a legal risk. */
@Composable
private fun TermsNotice(container: AppContainer, centred: Boolean = false) {
    CustomerLegalLinksText(
        "By continuing you agree to our [Terms of Service](/legal/terms-of-service) and acknowledge " +
            "our [Privacy Policy](/legal/privacy-policy).",
        documents = container.legalDocuments,
        onOpenDocument = { container.navigator.push(CustomerNavKey.LegalDocument(it)) },
        onOpenList = { container.navigator.push(CustomerNavKey.LegalIndex) },
        color = MaterialTheme.colorScheme.onSurface,
        modifier = if (centred) Modifier.fillMaxWidth() else Modifier,
        style = if (centred) MaterialTheme.typography.bodySmall.copy(textAlign = TextAlign.Center) else MaterialTheme.typography.bodySmall,
    )
}

/** The resend control and its countdown, or the hourly ceiling (past twenty sends the platform answers but sends nothing). */
@Composable
private fun ResendControl(state: AuthUiState, onResend: () -> Unit) {
    when (resendVerdict(state.sendsThisFlow, state.resendRemaining, state.loading)) {
        ResendVerdict.Ceiling ->
            Text(
                "We can’t send another code to this address right now. Check your spam folder, or try again later.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        ResendVerdict.Cooldown ->
            Text(
                "Send a new code in ${state.resendRemaining}s",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        // `Busy` shows the same control, inert, so it does not vanish while a request is in flight.
        ResendVerdict.Allowed, ResendVerdict.Busy ->
            EffyInlineLink("Didn’t get it?", "Send a new code", onClick = onResend, enabled = !state.loading)
    }
}
