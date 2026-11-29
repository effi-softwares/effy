package com.effyshopping.customer.mobile.core.session

import com.effyshopping.customer.mobile.features.account.domain.ClosedAccount
import com.effyshopping.customer.mobile.features.account.domain.Customer

/**
 * The root state of the app. `Restoring` is not `Guest`, so the guest home never flashes before
 * signed-in; `Barred` is the answer to a valid credential, not a swallowed error.
 */
sealed interface SessionState {
    data object Restoring : SessionState
    data object Guest : SessionState
    data class Authenticated(val customer: Customer) : SessionState

    /**
     * Signed in, but the customer's record could not be read: the network, or the platform, is not
     * answering. Not [Guest], and the difference is the whole point: Guest sends a shopper to sign in, and
     * signing in cannot fix an outage. The session is untouched, so the app waits here until a retry
     * reads the record ([SessionManager.retry]).
     */
    data object Unreachable : SessionState

    /**
     * Signed in with a valid credential, but the platform record refuses access. The session is kept: its owner may
     * still delete the account (122), and that takes a token. Contact us, delete, sign out - and nothing else.
     */
    data object Barred : SessionState

    /**
     * The customer asked to be deleted and the window is running, or has just ended ([past]).
     *
     * A distinct state from [Barred]: barred is a sanction the platform imposed; closing is the customer's own decision
     * and offers them a way back. The session is kept, because restoring takes a token.
     */
    data class Closing(
        val givenName: String?,
        /** `YYYY-MM-DD` on Effy's clock, as [closesOn] (the reference for saying the year) is. */
        val eraseOn: String,
        val closesOn: String,
        val daysLeft: Int,
        val past: Boolean,
        val canRestore: Boolean,
    ) : SessionState

    /** The account has just been closed on this device. Signed out; stays until "Back to shopping". */
    data class Closed(val account: ClosedAccount) : SessionState

    /** The account has just been restored on this device. Stays until "Start shopping". */
    data class Restored(val customer: Customer) : SessionState
}

/**
 * The write side of the session, narrowed to what a feature ViewModel actually needs.
 *
 * Exists so a ViewModel depends on two methods rather than on the whole [SessionManager], which
 * drags in an `AuthDriver`, a `GetCustomer` use case and a coroutine scope. That is the difference
 * between a ViewModel test that constructs a fake in three lines and one that has to stand up the
 * entire auth stack - and a test that is expensive to write is a test that does not get written.
 */
interface SessionWriter {
    fun setAuthenticated(customer: Customer)

    /** A call was refused (403): ask the platform why, and show that. */
    suspend fun recheck()
}
