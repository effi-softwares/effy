package com.effyshopping.customer.mobile.features.account.data

import com.effyshopping.customer.mobile.contract.ClosureBlockerDTO
import com.effyshopping.customer.mobile.contract.ClosureBlockerKind as ClosureBlockerKindDTO
import com.effyshopping.customer.mobile.contract.ClosureChallengeResultDTO
import com.effyshopping.customer.mobile.contract.ClosurePreviewDTO
import com.effyshopping.customer.mobile.contract.ClosureRequestDTO
import com.effyshopping.customer.mobile.contract.ClosureResultDTO
import com.effyshopping.customer.mobile.contract.ProblemJSON
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.http.effyJson
import com.effyshopping.customer.mobile.core.http.ensureSuccess
import com.effyshopping.customer.mobile.features.account.domain.ClosureRefusalWords
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import com.effyshopping.customer.mobile.features.account.domain.ActiveClosure
import com.effyshopping.customer.mobile.features.account.domain.ClosedAccount
import com.effyshopping.customer.mobile.features.account.domain.ClosureBlocker
import com.effyshopping.customer.mobile.features.account.domain.ClosureBlockerKind
import com.effyshopping.customer.mobile.features.account.domain.ClosureChanged
import com.effyshopping.customer.mobile.features.account.domain.ClosurePreview
import com.effyshopping.customer.mobile.features.account.domain.ClosureRepository
import com.effyshopping.customer.mobile.features.account.domain.ErasedItem
import com.effyshopping.customer.mobile.features.account.domain.KeptItem
import com.effyshopping.customer.mobile.features.account.domain.deletionDate
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.util.network.UnresolvedAddressException
import kotlinx.coroutines.CancellationException
import kotlinx.io.IOException

/**
 * Account closure over the edge API.
 *
 * The DTO never escapes this layer (Principle VI) - the domain gets [ClosurePreview], which
 * deliberately makes a blocker's `clearsAt` non-null so a block with no stated end cannot be built.
 */
class HttpClosureRepository(private val edge: HttpClient) : ClosureRepository {

    override suspend fun preview(): ClosurePreview = request {
        edge.get("customer/v1/closure").ensureSuccess().body<ClosurePreviewDTO>().toDomain()
    }

    override suspend fun requestCode(): String = request {
        edge.post("customer/v1/closure/challenge").refusing()
            .ensureSuccess().body<ClosureChallengeResultDTO>().maskedDestination
    }

    override suspend fun close(code: String): ClosedAccount = request {
        edge.post("customer/v1/closure") { setBody(ClosureRequestDTO(code = code)) }
            .refusing()
            .also { if (it.status.value == 400) throw AppException(AppError.Validation(ClosureRefusalWords.WRONG_CODE)) }
            .ensureSuccess().body<ClosureResultDTO>()
            .let { ClosedAccount(it.closedOn, it.eraseOn, it.maskedDestination) }
    }

    override suspend fun restore(): Unit = request {
        edge.post("customer/v1/closure/restore").refusing().ensureSuccess()
    }

    /**
     * A 409 says which refusal it was in its problem type. The ones with words become an [AppError.Validation] carrying
     * them (the generic 409 mapping means something else); the ones that mean "look again" become [ClosureChanged].
     */
    private suspend fun HttpResponse.refusing(): HttpResponse {
        if (status.value != 409) return this
        val problem = runCatching { effyJson.decodeFromString(ProblemJSON.serializer(), bodyAsText()) }.getOrNull()
        fun field(name: String) = problem?.errors?.firstOrNull { it.field == name }?.message.orEmpty()
        when (problem?.type?.substringAfterLast('/')) {
            "closure-blocked", "closure-requested" -> throw ClosureChanged()
            "payment-in-progress" -> throw AppException(AppError.Validation(ClosureRefusalWords.paymentInProgress(field("orderNumber"))))
            "closure-final" -> {
                val on = field("eraseOn")
                throw AppException(AppError.Validation(ClosureRefusalWords.closureFinal(deletionDate(on, on))))
            }
            else -> return this
        }
    }

    private suspend inline fun <T> request(block: () -> T): T = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: AppException) {
        throw e
    } catch (e: UnresolvedAddressException) {
        throw AppException(AppError.Network)
    } catch (e: IOException) {
        throw AppException(AppError.Network)
    }
}

private fun ClosurePreviewDTO.toDomain() = ClosurePreview(
    blockers = blockers.map { it.toDomain() },
    erased = erased.map { ErasedItem(it.key, it.label) },
    kept = retained.map { KeptItem(it.key, it.title, it.reason) },
    closesOn = closesOn,
    eraseOn = eraseOn,
    activeRequest = activeRequest?.let {
        ActiveClosure(it.closedOn, it.eraseOn, it.daysLeft.toInt(), it.past, it.canRestore)
    },
    givenName = givenName,
    pointsHeld = pointsHeld?.takeIf { it > 0 },
    pointsValueAmount = pointsValueAmount,
)

private fun ClosureBlockerDTO.toDomain() = ClosureBlocker(
    kind = when (kind) {
        ClosureBlockerKindDTO.OrderInTransit -> ClosureBlockerKind.ORDER_IN_TRANSIT
    },
    reference = reference,
    // Mobile routes on `target`, web on `href` - mobile has no URL router, which is why the closed
    // vocabulary exists. The backend sets both from one order id and a test pins that they agree.
    orderId = target.id,
    clearsOn = clearsOn,
)
