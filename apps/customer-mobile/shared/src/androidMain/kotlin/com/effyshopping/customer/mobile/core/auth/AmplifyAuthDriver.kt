package com.effyshopping.customer.mobile.core.auth

import android.app.Activity
import com.amplifyframework.auth.AuthException
import com.amplifyframework.auth.AuthProvider
import com.amplifyframework.auth.AuthUserAttribute
import com.amplifyframework.auth.AuthUserAttributeKey
import com.amplifyframework.auth.cognito.AWSCognitoAuthSession
import com.amplifyframework.auth.cognito.exceptions.invalidstate.SignedInException
import com.amplifyframework.auth.cognito.exceptions.service.UserCancelledException
import com.amplifyframework.auth.cognito.options.AWSCognitoAuthSignInOptions
import com.amplifyframework.auth.cognito.options.AuthFlowType
import com.amplifyframework.auth.exceptions.NotAuthorizedException
import com.amplifyframework.auth.exceptions.SessionExpiredException
import com.amplifyframework.auth.exceptions.SignedOutException
import com.amplifyframework.auth.options.AuthFetchSessionOptions
import com.amplifyframework.auth.options.AuthSignUpOptions
import com.amplifyframework.auth.result.AuthSignInResult
import com.amplifyframework.auth.result.step.AuthSignInStep
import com.amplifyframework.auth.AuthChannelEventName
import com.amplifyframework.hub.HubChannel
import com.amplifyframework.kotlin.core.Amplify
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.features.auth.domain.SignInProvider
import java.lang.ref.WeakReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch

/**
 * The Android implementation of [AuthDriver], over Amplify Android (Kotlin coroutines facade).
 *
 * Amplify must be configured before this is used (done at app startup from the in-code config string,
 * D12). Note the interface's deliberate absences: no password write, no global sign-out, no escape
 * hatch - those go to the backend, and the build guard forbids the escape hatch.
 */
class AmplifyAuthDriver : AuthDriver {

    private val _sessionChanges = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    override val sessionChanges: Flow<Unit> = _sessionChanges.asSharedFlow()

    // App-lifetime scope collecting Amplify's Hub, so an SDK-initiated session drop (session expiry, or
    // the Keystore-failure sign-out - D11) actually fires sessionChanges and SessionManager re-bootstraps.
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    init {
        scope.launch {
            Amplify.Hub.subscribe(HubChannel.AUTH).collect { event ->
                if (event.name == AuthChannelEventName.SESSION_EXPIRED.toString() ||
                    event.name == AuthChannelEventName.SIGNED_OUT.toString()
                ) {
                    _sessionChanges.tryEmit(Unit)
                }
            }
        }
    }

    /**
     * Reconciles, not merely reads (identical to the iOS bridge's `fetchSession`): a session Cognito has
     * refused (an expired or revoked refresh token) is signed out, or Amplify keeps a user the app shows as
     * a guest and every `signIn` fails with "There is already a user in signedIn state". The sign-out fires
     * the Hub event that moves [SessionManager][com.effyshopping.customer.mobile.core.session.SessionManager].
     *
     * Only a refusal: `isSignedIn` stays true with no tokens for a refresh that merely could not reach
     * Cognito too, and signing out then would end a good session over a network blip. That case throws
     * and keeps the session. [signInRecoveringFromStaleSession] covers a sign-out that failed.
     */
    override suspend fun currentSession(forceRefresh: Boolean): Session? {
        val session = try {
            val options = AuthFetchSessionOptions.builder().forceRefresh(forceRefresh).build()
            Amplify.Auth.fetchAuthSession(options) as AWSCognitoAuthSession
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw AppException(AppError.Network)
        }
        if (!session.isSignedIn) return null
        val tokens = session.userPoolTokensResult.value
        val sub = session.userSubResult.value
        if (tokens != null && sub != null) {
            return Session(
                sub = sub,
                idToken = tokens.idToken.orEmpty(),
                accessToken = tokens.accessToken.orEmpty(),
            )
        }
        if (!cognitoRefusedSession(session.userPoolTokensResult.error)) throw AppException(AppError.Network)
        runCatching { Amplify.Auth.signOut() }
        return null
    }

    /**
     * Amplify turns Cognito's `NotAuthorizedException` on a refresh into [SessionExpiredException]; a
     * network failure stays a service or unknown error. An unrecognised error is not a refusal.
     */
    private fun cognitoRefusedSession(error: AuthException?): Boolean =
        error is SessionExpiredException || error is NotAuthorizedException || error is SignedOutException

    override suspend fun signUpPasswordless(email: String): AuthStep =
        step {
            // No password parameter - Cognito creates a genuinely passwordless user.
            val result = Amplify.Auth.signUp(email, null, signUpOptions(email))
            if (result.isSignUpComplete) autoSignIn() else AuthStep.NeedsSignUpConfirmation(email)
        }

    override suspend fun confirmSignUp(email: String, code: String): AuthStep = step {
        val result = Amplify.Auth.confirmSignUp(email, code)
        if (result.isSignUpComplete) autoSignIn() else AuthStep.Failed(AuthError.Unexpected)
    }

    override suspend fun signInWithPassword(email: String, password: String): AuthStep = step {
        val options = AWSCognitoAuthSignInOptions.builder().authFlowType(AuthFlowType.USER_SRP_AUTH).build()
        mapSignIn(signInRecoveringFromStaleSession { Amplify.Auth.signIn(email, password, options) })
    }

    /** 132: the activity a Custom Tab opens over - `MainActivity` attaches itself in `onCreate` (weakly: it is recreated). */
    private var host: WeakReference<Activity>? = null

    fun attach(activity: Activity) {
        host = WeakReference(activity)
    }

    /**
     * 132: Google or Apple through the hosted domain in a Custom Tab (Amplify's web UI); the answer comes back on
     * `effy-customer://auth/callback` to Amplify's `HostedUIRedirectActivity` (manifest). The linking trigger refuses an
     * unverified email, which arrives here as an OAuth error carrying its reason.
     *
     * The first sign-in that LINKS a provider into an existing account is reported to fail once while still making the
     * link (aws-amplify#11565; the website retries the same way), so that one failure is retried exactly once.
     */
    override suspend fun signInWithProvider(provider: SignInProvider): AuthStep {
        val activity = host?.get() ?: return AuthStep.Failed(AuthError.Unexpected)
        val idp = if (provider == SignInProvider.Google) AuthProvider.google() else AuthProvider.apple()
        val attempt: suspend () -> AuthSignInResult = {
            signInRecoveringFromStaleSession { Amplify.Auth.signInWithSocialWebUI(idp, activity) }
        }
        return try {
            mapSignIn(
                try {
                    attempt()
                } catch (e: AuthException) {
                    if (!firstLinkFailure(e)) throw e
                    attempt()
                },
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            AuthStep.Failed(providerError(e))
        }
    }

    /** Cognito's words for the first federated sign-in after a link ("Already found an entry for username …"). */
    private fun firstLinkFailure(e: Throwable): Boolean =
        e::class.simpleName == "AliasExistsException" || messages(e).any { it.contains("Already found an entry", ignoreCase = true) }

    /**
     * Closing the tab is [AuthError.Cancelled]. The linking trigger's refusal (`account-linking.ts`: "…has not verified
     * ownership of the email address…") reaches the redirect as `error_description`, which Amplify keeps in the message.
     */
    private fun providerError(e: Throwable): AuthError = when {
        e is UserCancelledException -> AuthError.Cancelled
        messages(e).any { it.contains("not verified", ignoreCase = true) } -> AuthError.ProviderUnverified
        e::class.simpleName == "NetworkException" -> AuthError.Network
        else -> AuthError.Unavailable
    }

    private fun messages(e: Throwable): List<String> = generateSequence(e) { it.cause }.take(5).flatMap {
        listOfNotNull(it.message, (it as? AuthException)?.recoverySuggestion)
    }.toList()

    override suspend fun signInWithEmailOtp(email: String): AuthStep = step {
        // The platform's own SIX-digit code, not Cognito's managed eight-digit EMAIL_OTP
        // (whose length is not configurable by any setting on any object).
        // WITHOUT_SRP, never CUSTOM_AUTH_WITH_SRP: the WITH_SRP variant has a recorded history of
        // returning done from the first signIn - issuing tokens without presenting the challenge
        // (amplify-android #2331/#2566, fixed twice, reported recurring).
        // This is the code route only. The password route above keeps USER_SRP_AUTH - the customer
        // audience is the one audience that may hold a password (constitution v1.7.0).
        val options = AWSCognitoAuthSignInOptions.builder()
            .authFlowType(AuthFlowType.CUSTOM_AUTH_WITHOUT_SRP)
            .build()
        mapSignIn(signInRecoveringFromStaleSession { Amplify.Auth.signIn(email, null, options) })
    }

    override suspend fun confirmOtp(code: String): AuthStep = step {
        mapSignIn(Amplify.Auth.confirmSignIn(code))
    }

    override suspend fun resendSignUpCode(email: String): AuthStep = step {
        // Cognito's managed resend - a real API, unlike the sign-in code (see `resendSignInCode`).
        val details = Amplify.Auth.resendSignUpCode(email)
        AuthStep.NeedsSignUpConfirmation(details.destination ?: email)
    }

    /**
     * Not a resend - a fresh sign-in. See the note on `AuthDriver.resendSignInCode`: the custom
     * challenge has no resend API, `CreateAuthChallenge` reuses its envelope on a re-challenge and
     * sends no email, so only a brand-new `InitiateAuth` produces one.
     */
    override suspend fun resendSignInCode(email: String): AuthStep = signInWithEmailOtp(email)

    override suspend fun startPasswordReset(email: String): AuthStep = step {
        Amplify.Auth.resetPassword(email)
        AuthStep.NeedsOtp(email) // the code is emailed; recovery finishes at the backend, not the SDK
    }

    override suspend fun signOut() {
        // Local token purge. "Everywhere" is the backend's DELETE /sessions, never called from here.
        runCatching { Amplify.Auth.signOut() }
    }

    // helpers

    /**
     * Run a sign-in, and if Amplify refuses because a user is already signed in, clear that user and
     * try once more.
     *
     * This is Amplify's own documented recovery ("SignOut the user first before calling signIn"), and
     * it belongs at the driver rather than in a use case: a stale SDK session is an SDK concern. The
     * closed [AuthError] set has no member for it and should not grow one - the domain has no
     * decision to make here, and the customer certainly does not.
     *
     * Retried exactly once. A second failure is reported, so a genuine invalid-state bug surfaces
     * instead of spinning. `SignedInException` is matched by type, never by message text - and it is the
     * precise subtype, not its `InvalidStateException` parent, so unrelated invalid states are not
     * retried on the strength of sharing a base class.
     */
    private suspend fun signInRecoveringFromStaleSession(
        attempt: suspend () -> AuthSignInResult,
    ): AuthSignInResult = try {
        attempt()
    } catch (e: SignedInException) {
        runCatching { Amplify.Auth.signOut() }
        attempt()
    }

    /**
     * The name attributes are gone. They are optional on the pool (no `schema {}`
     * block), so registration is unaffected; the name is written after the account exists.
     */
    private fun signUpOptions(email: String): AuthSignUpOptions =
        AuthSignUpOptions.builder()
            .userAttributes(listOf(AuthUserAttribute(AuthUserAttributeKey.email(), email)))
            .build()

    /**
     * Routed through `mapSignIn`, like iOS: `autoSignIn` may return `CONFIRM_SIGN_IN_WITH_CUSTOM_CHALLENGE`
     * on this pool, which must render the code screen rather than fail.
     */
    private suspend fun autoSignIn(): AuthStep = mapSignIn(Amplify.Auth.autoSignIn())

    // The `else` below is a silent-failure hazard. Kotlin does not require this `when` to be
    // exhaustive once an `else` exists, so an unhandled Cognito step compiles cleanly and dies at
    // runtime as an "Unexpected" dead end - no build error, no test failure, just a shopper stuck.
    // Every step this app accepts is named explicitly.
    private suspend fun mapSignIn(result: AuthSignInResult): AuthStep = when (result.nextStep.signInStep) {
        AuthSignInStep.DONE -> sessionOrFail()
        // The platform's own 6-digit code.
        AuthSignInStep.CONFIRM_SIGN_IN_WITH_CUSTOM_CHALLENGE ->
            AuthStep.NeedsOtp(result.nextStep.codeDeliveryDetails?.destination ?: "your email")
        // Kept during rollout: both flows coexist on the pool, so a revert is a one-constant
        // change above and an in-flight managed-factor session still completes.
        AuthSignInStep.CONFIRM_SIGN_IN_WITH_OTP ->
            AuthStep.NeedsOtp(result.nextStep.codeDeliveryDetails?.destination ?: "your email")
        AuthSignInStep.CONFIRM_SIGN_UP ->
            AuthStep.NeedsSignUpConfirmation(result.nextStep.codeDeliveryDetails?.destination ?: "your email")
        else -> AuthStep.Failed(AuthError.Unexpected)
    }

    private suspend fun sessionOrFail(): AuthStep = try {
        currentSession()?.let { AuthStep.Done(it) } ?: AuthStep.Failed(AuthError.Unexpected)
    } catch (e: AppException) {
        AuthStep.Failed(AuthError.Network)
    }

    private inline fun step(block: () -> AuthStep): AuthStep =
        try {
            block()
        } catch (e: Throwable) {
            AuthStep.Failed(mapError(e))
        }

    /** Map Amplify exceptions to the closed [AuthError] - matching by simple name to avoid a fragile
     *  import of every subtype. `UserNotFound` and `NotAuthorized` collapse to one value; `AccountExists` and
     *  `NotConfirmed` only steer the one email step and are never shown. */
    private fun mapError(e: Throwable): AuthError = when (e::class.simpleName) {
        "UserNotFoundException", "NotAuthorizedException" -> AuthError.InvalidCredentials
        "UsernameExistsException" -> AuthError.AccountExists
        "UserNotConfirmedException" -> AuthError.NotConfirmed
        "CodeMismatchException" -> AuthError.CodeIncorrect
        "CodeExpiredException" -> AuthError.CodeExpired
        "LimitExceededException", "TooManyRequestsException", "TooManyFailedAttemptsException" -> AuthError.RateLimited()
        else -> AuthError.Unexpected
    }
}
