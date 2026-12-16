package com.effyshopping.customer.mobile.features.auth.domain

import com.effyshopping.customer.mobile.core.auth.AuthDriver
import com.effyshopping.customer.mobile.core.auth.AuthError
import com.effyshopping.customer.mobile.core.auth.AuthStep
import com.effyshopping.customer.mobile.features.account.domain.CustomerRepository

/**
 * The auth domain layer. One class per use case, over the domain [AuthDriver] boundary - the
 * ViewModel depends on these, not the driver. Each owns input normalization (trim email + names; never
 * a password - leading/trailing characters can be significant) so the rule lives in one place.
 *
 * The customer audience is the only one with registration + password + recovery (Principle IV, per-audience).
 */

/**
 * The one email step, for everyone. Effy never asks "sign in or create an account?": it tries to start an account, and
 * when the address already has one it emails a sign-in code instead (an account whose code was never confirmed gets a
 * fresh sign-up code). Every outcome is the same "Check your email" to the shopper, so the screen says nothing about
 * who has an account; what the step is FOR travels as [AuthStep.NeedsOtp] (sign in) or
 * [AuthStep.NeedsSignUpConfirmation] (a new account).
 */
class ContinueWithEmail(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String): AuthStep {
        val address = email.trim()
        val joined = authDriver.signUpPasswordless(address)
        if (joined !is AuthStep.Failed || joined.error != AuthError.AccountExists) return joined
        return when (val signIn = authDriver.signInWithEmailOtp(address)) {
            is AuthStep.NeedsSignUpConfirmation -> authDriver.resendSignUpCode(address)
            is AuthStep.Failed -> if (signIn.error == AuthError.NotConfirmed) authDriver.resendSignUpCode(address) else signIn
            else -> signIn
        }
    }
}

/** 132: Google or Apple - one account per verified email, whichever way in (the linking trigger decides). */
class SignInWithProvider(private val authDriver: AuthDriver) {
    suspend operator fun invoke(provider: SignInProvider): AuthStep = authDriver.signInWithProvider(provider)
}

/** Confirm a registration's emailed code. [email] is the route's stored (already-normalized) address. */
class ConfirmSignUp(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String, code: String): AuthStep =
        authDriver.confirmSignUp(email, code.trim())
}

/** Sign in with email + password. */
class SignInWithPassword(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String, password: String): AuthStep =
        authDriver.signInWithPassword(email.trim(), password)
}

/**
 * Send another sign-in code.
 *
 * Named for what it does. There is no resend API for a custom challenge - this re-runs sign-in,
 * which resets the attempt counter and consumes one of twenty hourly sends. See [AuthDriver].
 */
class ResendSignInCode(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String): AuthStep = authDriver.resendSignInCode(email.trim())
}

/** Send the sign-UP confirmation code again - Cognito's managed resend, a genuinely different call. */
class ResendSignUpCode(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String): AuthStep = authDriver.resendSignUpCode(email.trim())
}

/** Confirm a sign-in one-time code. */
class ConfirmOtp(private val authDriver: AuthDriver) {
    suspend operator fun invoke(code: String): AuthStep = authDriver.confirmOtp(code.trim())
}

/** Begin account recovery - email a reset code. Recovery finishes at the backend (never the SDK). */
class StartPasswordReset(private val authDriver: AuthDriver) {
    suspend operator fun invoke(email: String): AuthStep = authDriver.startPasswordReset(email.trim())
}

/**
 * Finish recovery via the backend - not the SDK, which would corrupt `has_password`. Lives on
 * [CustomerRepository], not the driver, which is exactly why recovery converges on one profile.
 */
class ConfirmPasswordReset(private val customers: CustomerRepository) {
    suspend operator fun invoke(email: String, code: String, newPassword: String) =
        customers.confirmPasswordReset(email.trim(), code.trim(), newPassword)
}
