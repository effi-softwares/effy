package com.effyshopping.driver.mobile.core.phones

import com.effyshopping.driver.mobile.core.http.effyJson
import com.effyshopping.driver.mobile.core.offline.isOffline
import io.ktor.client.HttpClient
import io.ktor.client.request.headers
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.content.TextContent
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

@Serializable
data class RosterPerson(
    val driverId: String,
    val shortName: String,
    val initials: String,
    val line: String,
    val hasPin: Boolean,
    val pinLocked: Boolean,
    val group: String,
    /** The avatar they chose (125); null until they have. */
    val avatar: String? = null,
)

@Serializable
data class RosterPhone(val id: String, val name: String)

@Serializable
data class Roster(val phone: RosterPhone, val pausedUntil: String? = null, val people: List<RosterPerson> = emptyList())

@Serializable
data class SignInTicket(val username: String, val ticket: String)

@Serializable
data class StartedSession(val sessionId: String, val endsAt: String, val needsPin: String? = null)

@Serializable
private data class Registered(val phoneId: String, val name: String)

@Serializable
private data class Refusal(val type: String? = null, val detail: String? = null, val triesLeft: Int? = null, val until: String? = null, val problem: String? = null)

/** Every answer a phone or PIN call has. The server's word for a refusal decides it, never its status. */
sealed interface PhoneAnswer<out T> {
    data class Ok<T>(val value: T) : PhoneAnswer<T>
    data class PinWrong(val triesLeft: Int) : PhoneAnswer<Nothing>
    data object PinLocked : PhoneAnswer<Nothing>
    data class Paused(val until: String?) : PhoneAnswer<Nothing>
    data object PinNotSet : PhoneAnswer<Nothing>
    data class TooEasy(val problem: PinProblem?) : PhoneAnswer<Nothing>
    data object CurrentPinRequired : PhoneAnswer<Nothing>
    data object CodeInvalid : PhoneAnswer<Nothing>
    data object NameTaken : PhoneAnswer<Nothing>
    /** This phone was removed in back-office. */
    data object Removed : PhoneAnswer<Nothing>
    /** Not recognised: usually the phone's clock is wrong. Never a reason to forget the registration. */
    data object Unrecognised : PhoneAnswer<Nothing>
    /** The driver's sign-in is over. */
    data object SignedOut : PhoneAnswer<Nothing>
    /** Ending a session with bags on board (135): the route is finished first. */
    data class RouteUnfinished(val message: String) : PhoneAnswer<Nothing>
    data object Offline : PhoneAnswer<Nothing>
    data object Failed : PhoneAnswer<Nothing>
}

interface PhoneApi {
    suspend fun register(code: String, publicKey: ByteArray, about: PhoneFacts): PhoneAnswer<RegisteredPhone>
    suspend fun roster(phoneId: String): PhoneAnswer<Roster>
    suspend fun signIn(phoneId: String, driverId: String, pin: String): PhoneAnswer<SignInTicket>
    suspend fun startSession(phoneId: String, appVersion: String?): PhoneAnswer<StartedSession>
    suspend fun endSession(phoneId: String, sessionId: String, reason: String, fcmToken: String?): PhoneAnswer<Unit>
    suspend fun checkPin(phoneId: String, pin: String): PhoneAnswer<Unit>
    suspend fun writePin(next: String, current: String?): PhoneAnswer<Unit>
}

/** What the phone says about itself at set-up. Shown in back-office, never trusted. */
data class PhoneFacts(val platform: String, val model: String?, val osVersion: String?, val appVersion: String?)

/**
 * [plain] carries no token and no rejection hook: nobody is signed in when it is used. [signedIn] is the driver client.
 * A path goes out exactly as signed: the driver API is served at the root of its address.
 */
class HttpPhoneApi(private val plain: HttpClient, private val signedIn: HttpClient, private val signer: PhoneSigner) : PhoneApi {

    @OptIn(kotlin.io.encoding.ExperimentalEncodingApi::class)
    override suspend fun register(code: String, publicKey: ByteArray, about: PhoneFacts): PhoneAnswer<RegisteredPhone> {
        val body = effyJson.encodeToString(
            RegisterBody.serializer(),
            RegisterBody(code, kotlin.io.encoding.Base64.encode(publicKey), about.platform, about.model, about.osVersion, about.appVersion),
        )
        return call(plain, "POST", "/driver/v1/phone/register", body, NEW) { effyJson.decodeFromString(Registered.serializer(), it).let { r -> RegisteredPhone(r.phoneId, r.name) } }
    }

    override suspend fun roster(phoneId: String): PhoneAnswer<Roster> =
        call(plain, "GET", "/driver/v1/phone/roster", "", phoneId) { effyJson.decodeFromString(Roster.serializer(), it) }

    override suspend fun signIn(phoneId: String, driverId: String, pin: String): PhoneAnswer<SignInTicket> =
        call(plain, "POST", "/driver/v1/phone/sign-in", effyJson.encodeToString(SignInBody.serializer(), SignInBody(driverId, pin)), phoneId) {
            effyJson.decodeFromString(SignInTicket.serializer(), it)
        }

    override suspend fun startSession(phoneId: String, appVersion: String?): PhoneAnswer<StartedSession> =
        call(signedIn, "POST", "/driver/v1/phone/session", effyJson.encodeToString(StartBody.serializer(), StartBody(appVersion)), phoneId) {
            effyJson.decodeFromString(StartedSession.serializer(), it)
        }

    override suspend fun endSession(phoneId: String, sessionId: String, reason: String, fcmToken: String?): PhoneAnswer<Unit> =
        call(signedIn, "POST", "/driver/v1/phone/session/end", effyJson.encodeToString(EndBody.serializer(), EndBody(sessionId, reason, fcmToken)), phoneId) {}

    override suspend fun checkPin(phoneId: String, pin: String): PhoneAnswer<Unit> =
        call(signedIn, "POST", "/driver/v1/pin/check", effyJson.encodeToString(PinBody.serializer(), PinBody(pin)), phoneId) {}

    override suspend fun writePin(next: String, current: String?): PhoneAnswer<Unit> =
        call(signedIn, "PUT", "/driver/v1/pin", effyJson.encodeToString(WritePinBody.serializer(), WritePinBody(next, current)), null) {}

    private suspend fun <T> call(client: HttpClient, method: String, path: String, body: String, phoneId: String?, read: (String) -> T): PhoneAnswer<T> =
        try {
            val signed = phoneId?.let { signer.headers(it, method, path, body) ?: return PhoneAnswer.Unrecognised }
            val res = client.request(path.removePrefix("/")) {
                this.method = HttpMethod.parse(method)
                if (body.isNotEmpty()) setBody(TextContent(body, ContentType.Application.Json))
                headers { signed?.forEach { (k, v) -> append(k, v) } }
            }
            if (res.status.isSuccess()) PhoneAnswer.Ok(read(res.bodyAsText())) else refusal(res)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (e.isOffline()) PhoneAnswer.Offline else PhoneAnswer.Failed
        }

    private suspend fun refusal(res: HttpResponse): PhoneAnswer<Nothing> =
        phoneRefusal(res.status.value, res.bodyAsText())

    @Serializable private data class RegisterBody(val code: String, val publicKey: String, val platform: String, val model: String?, val osVersion: String?, val appVersion: String?)
    @Serializable private data class SignInBody(val driverId: String, val pin: String)
    @Serializable private data class StartBody(val appVersion: String?)
    @Serializable private data class EndBody(val sessionId: String, val reason: String, val fcmToken: String?)
    @Serializable private data class PinBody(val pin: String)
    @Serializable private data class WritePinBody(val next: String, val current: String?)

    private companion object {
        const val NEW = "new"
    }
}

/** The refusal rule with no transport in it, so it can be tested without a server. */
internal fun phoneRefusal(status: Int, body: String): PhoneAnswer<Nothing> {
    val r = runCatching { effyJson.decodeFromString(Refusal.serializer(), body) }.getOrNull()
    return when (r?.type?.substringAfterLast('/')?.replace('-', '_')) {
        "pin_wrong" -> PhoneAnswer.PinWrong(r.triesLeft ?: 1)
        "pin_locked" -> PhoneAnswer.PinLocked
        "phone_paused" -> PhoneAnswer.Paused(r.until)
        "pin_not_set" -> PhoneAnswer.PinNotSet
        "pin_too_easy" -> PhoneAnswer.TooEasy(PinProblem.entries.firstOrNull { it.wire == r.problem })
        "current_pin_required" -> PhoneAnswer.CurrentPinRequired
        "code_invalid" -> PhoneAnswer.CodeInvalid
        "phone_name_taken" -> PhoneAnswer.NameTaken
        "phone_removed" -> PhoneAnswer.Removed
        "phone_unrecognised" -> PhoneAnswer.Unrecognised
        "signed_out" -> PhoneAnswer.SignedOut
        "route_unfinished" -> PhoneAnswer.RouteUnfinished(r.detail ?: "Finish your route first")
        else -> when (status) {
            401, 403 -> PhoneAnswer.SignedOut
            else -> PhoneAnswer.Failed
        }
    }
}
