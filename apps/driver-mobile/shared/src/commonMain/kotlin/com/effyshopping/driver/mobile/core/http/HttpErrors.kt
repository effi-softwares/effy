package com.effyshopping.driver.mobile.core.http

import com.effyshopping.driver.mobile.contract.ProblemJSON
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.isSuccess

/**
 * Map a non-2xx response to a closed [AppError] (014 contracts/edge-api-shop.contract.md § Errors):
 * 401 → re-auth · 403 → denied/refused · 429 → wait · 503 → degraded+retry. Surfaces **no internal
 * detail** and never says which internal check failed. Transport failures → [AppError.Network] (repo).
 */
suspend fun HttpResponse.toAppException(): AppException {
    val problem = runCatching { effyJson.decodeFromString(ProblemJSON.serializer(), bodyAsText()) }.getOrNull()
    return AppException(appErrorFor(status.value, problem))
}

/**
 * The status-and-problem → [AppError] rule, with no transport in it - so the mappings that depend on the body can be
 * tested without a server.
 */
internal fun appErrorFor(status: Int, problem: ProblemJSON?): AppError = when (status) {
    401 -> AppError.Unauthenticated
    403 -> AppError.Forbidden
    404 -> AppError.NotFound
    409 -> when {
        problem?.type == ROUTE_UNFINISHED -> AppError.RouteUnfinished(problem.detail ?: problem.title)
        // Out of turn: the server's sentence says what to do first.
        problem?.type in OUT_OF_TURN -> AppError.OutOfTurn(problem?.title ?: "Do the step before this one first.")
        else -> AppError.Conflict
    }
    429 -> AppError.RateLimited()
    in 500..599 -> AppError.Unavailable
    // The proof, presign and fail routes answer 422 with a sentence written for the driver.
    400, 422 -> AppError.Validation(problem?.detail ?: problem?.title ?: "That didn't work - please try again.")
    else -> AppError.Unexpected
}

/** The refusal to end a shift, or hand the phone on, with bags on board (135). */
private const val ROUTE_UNFINISHED = "route_unfinished"

/** The order-of-work refusals (the route's step writers). Their title says what to do first. */
private val OUT_OF_TURN = setOf("pickups_first", "parcels_unaccounted")

/** Throw the mapped [AppException] if this response is not 2xx; otherwise return it. */
suspend fun HttpResponse.ensureSuccess(): HttpResponse {
    if (!status.isSuccess()) throw toAppException()
    return this
}
