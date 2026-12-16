package com.effyshopping.customer.mobile.features.auth

import com.effyshopping.customer.mobile.core.auth.AuthDriver
import com.effyshopping.customer.mobile.core.auth.AuthError
import com.effyshopping.customer.mobile.core.auth.AuthStep
import com.effyshopping.customer.mobile.features.auth.domain.SignInProvider
import com.effyshopping.customer.mobile.core.auth.Session
import com.effyshopping.customer.mobile.features.auth.domain.ContinueWithEmail
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

/** The one email step: a new address starts an account, a known one gets a sign-in code, an unconfirmed one a fresh sign-up code. */
class ContinueWithEmailTest {
    private class Driver(
        val signUp: AuthStep,
        val signIn: AuthStep = AuthStep.Failed(AuthError.Unexpected),
    ) : AuthDriver {
        val calls = mutableListOf<String>()
        override val sessionChanges: Flow<Unit> = emptyFlow()
        override suspend fun currentSession(forceRefresh: Boolean): Session? = null
        override suspend fun signUpPasswordless(email: String): AuthStep = signUp.also { calls += "signUp $email" }
        override suspend fun confirmSignUp(email: String, code: String): AuthStep = error("not used")
        override suspend fun resendSignUpCode(email: String): AuthStep =
            AuthStep.NeedsSignUpConfirmation(email).also { calls += "resendSignUp $email" }
        override suspend fun signInWithPassword(email: String, password: String): AuthStep = error("not used")
        override suspend fun signInWithEmailOtp(email: String): AuthStep = signIn.also { calls += "signIn $email" }
        override suspend fun confirmOtp(code: String): AuthStep = error("not used")
        override suspend fun resendSignInCode(email: String): AuthStep = error("not used")
        override suspend fun startPasswordReset(email: String): AuthStep = error("not used")
        override suspend fun signInWithProvider(provider: SignInProvider): AuthStep = error("not used")
        override suspend fun signOut() = Unit
    }

    @Test
    fun aNewAddressStartsAnAccountAndNothingElse() = runTest {
        val driver = Driver(signUp = AuthStep.NeedsSignUpConfirmation("new@x.com"))
        assertEquals(AuthStep.NeedsSignUpConfirmation("new@x.com"), ContinueWithEmail(driver)(" new@x.com "))
        assertEquals(listOf("signUp new@x.com"), driver.calls)
    }

    @Test
    fun aKnownAddressGetsASignInCode() = runTest {
        val driver = Driver(signUp = AuthStep.Failed(AuthError.AccountExists), signIn = AuthStep.NeedsOtp("s•••@x.com"))
        assertEquals(AuthStep.NeedsOtp("s•••@x.com"), ContinueWithEmail(driver)("sam@x.com"))
        assertEquals(listOf("signUp sam@x.com", "signIn sam@x.com"), driver.calls)
    }

    @Test
    fun anAccountNeverConfirmedGetsAFreshSignUpCode() = runTest {
        for (signIn in listOf(AuthStep.Failed(AuthError.NotConfirmed), AuthStep.NeedsSignUpConfirmation("sam@x.com"))) {
            val driver = Driver(signUp = AuthStep.Failed(AuthError.AccountExists), signIn = signIn)
            assertEquals(AuthStep.NeedsSignUpConfirmation("sam@x.com"), ContinueWithEmail(driver)("sam@x.com"))
            assertEquals(listOf("signUp sam@x.com", "signIn sam@x.com", "resendSignUp sam@x.com"), driver.calls)
        }
    }

    @Test
    fun anyOtherRefusalIsPassedOnAsItIs() = runTest {
        val limited = AuthStep.Failed(AuthError.RateLimited())
        assertEquals(limited, ContinueWithEmail(Driver(signUp = limited))("sam@x.com"))
        val offline = AuthStep.Failed(AuthError.Network)
        assertEquals(offline, ContinueWithEmail(Driver(signUp = AuthStep.Failed(AuthError.AccountExists), signIn = offline))("sam@x.com"))
    }
}
