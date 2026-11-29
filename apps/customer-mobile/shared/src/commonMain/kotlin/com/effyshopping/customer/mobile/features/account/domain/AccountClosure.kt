package com.effyshopping.customer.mobile.features.account.domain

/**
 * Account closure - the domain shapes behind in-app account deletion.
 *
 * The word is DELETE, everywhere and always. Nothing here offers to deactivate, disable, freeze or
 * pause an account, and no such state is reachable: both documented App Review rejections in this
 * area were deactivation flows with a support agent in the loop, and that is the specific shape that
 * fails. Erasure runs automatically once requested.
 */

/**
 * Why closure is blocked. Only conditions the platform actually models may appear. An unpaid checkout no longer
 * blocks (113): deleting the account closes it.
 */
enum class ClosureBlockerKind {
    /** Paid, goods plausibly still in transit. Clears on fulfilment or after a short bound. */
    ORDER_IN_TRANSIT,
}

/** What the refusals say, word for word with @effy/shared-types and the website. */
object ClosureRefusalWords {
    const val WRONG_CODE = "That code isn't right or has expired. Check it, or send another one."

    fun paymentInProgress(orderNumber: String) =
        "A payment for order $orderNumber is going through. Try again in a few minutes."

    fun closureFinal(date: String) =
        "The restore date was $date, so it can't be brought back. You can create a new account with the same email from tomorrow."
}

/**
 * One obligation standing between the shopper and deletion. [clearsOn] (`YYYY-MM-DD`, the latest it can block) is
 * non-null by construction: a blocker that cannot say when it ends is unrepresentable.
 */
data class ClosureBlocker(
    val kind: ClosureBlockerKind,
    val reference: String,
    val orderId: String,
    val clearsOn: String,
)

/** What is erased, and what is kept with its reason - carried as data so every surface says the same. */
data class ErasedItem(val key: String, val label: String)
data class KeptItem(val key: String, val title: String, val reason: String)

/** A closure already asked for. Dates are `YYYY-MM-DD` on Effy's clock. */
data class ActiveClosure(
    val closedOn: String,
    val eraseOn: String,
    /** 0 on the last day. */
    val daysLeft: Int,
    /** The date the customer was told has passed. */
    val past: Boolean,
    /** False once past, or for a barred account. */
    val canRestore: Boolean,
)

/** Everything the shopper must see before any irreversible step; and why a refused account was refused. */
data class ClosurePreview(
    val blockers: List<ClosureBlocker>,
    val erased: List<ErasedItem>,
    val kept: List<KeptItem>,
    val closesOn: String,
    val eraseOn: String,
    val activeRequest: ActiveClosure?,
    val givenName: String? = null,
    /** Points the customer would lose, and their value. Null when there are none. */
    val pointsHeld: Long? = null,
    val pointsValueAmount: String? = null,
) {
    val canProceed: Boolean get() = blockers.isEmpty() && activeRequest == null
}

/** The account is closed: the date it is erased on, and where the email went. */
data class ClosedAccount(val closedOn: String, val eraseOn: String, val maskedEmail: String)

/** The screen is out of date (an order is on its way, or it is already closing): read the preview again. */
class ClosureChanged : Exception("the closure preview is out of date")

/** The account-closure operations. */
interface ClosureRepository {
    /** Read-only and side-effect free. Answers open, closing and barred customers. */
    suspend fun preview(): ClosurePreview

    /** Email the step-up code closure costs. Returns the masked destination. Throws [ClosureChanged]. */
    suspend fun requestCode(): String

    /** Verify the code and close. Every session ends. Throws [ClosureChanged]. */
    suspend fun close(code: String): ClosedAccount

    /** Cancel a pending deletion during the grace window. */
    suspend fun restore()
}

// Use cases

class PreviewAccountClosure(private val closures: ClosureRepository) {
    suspend operator fun invoke(): ClosurePreview = closures.preview()
}

class RequestClosureCode(private val closures: ClosureRepository) {
    suspend operator fun invoke(): String = closures.requestCode()
}

class CloseAccount(private val closures: ClosureRepository) {
    suspend operator fun invoke(code: String): ClosedAccount = closures.close(code.trim())
}

class RestoreAccount(private val closures: ClosureRepository) {
    suspend operator fun invoke() = closures.restore()
}
