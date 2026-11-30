package com.effyshopping.driver.mobile.core.phones

/**
 * The key that says which phone this is (124): P-256, made on the phone and never leaving it - Android Keystore, iOS
 * Secure Enclave. Only an Effy phone has one.
 */
interface PhoneKey {
    /** Makes a new key, replacing any old one; its public half as SPKI DER. Null: this phone cannot make one. */
    fun create(): ByteArray?

    /** ECDSA-SHA256 over [data], DER. Null: there is no key here. */
    fun sign(data: ByteArray): ByteArray?

    fun delete()
}

/** No key: tests, previews, and a platform that has not been wired. The phone then stays a personal one. */
object NoPhoneKey : PhoneKey {
    override fun create(): ByteArray? = null
    override fun sign(data: ByteArray): ByteArray? = null
    override fun delete() {}
}

/**
 * Remembers the signed-in driver's PIN well enough to check it with no signal, and nothing more. For one sign-in only:
 * [forget] on every way out. Never the PIN itself.
 */
interface PinVerifier {
    fun remember(pin: String)

    /** Null: nothing is remembered, so only the server can say. */
    fun matches(pin: String): Boolean?

    fun forget()
}

object NoPinVerifier : PinVerifier {
    override fun remember(pin: String) {}
    override fun matches(pin: String): Boolean? = null
    override fun forget() {}
}

/** Signs a request as this phone (`signature.ts` verifies it; both sides are tested on one fixture). */
class PhoneSigner(
    private val key: PhoneKey,
    private val nowSeconds: () -> Long,
    private val nonce: () -> String,
) {
    /** The four headers, or null when this phone holds no key. [path] starts with "/". */
    @OptIn(kotlin.io.encoding.ExperimentalEncodingApi::class)
    fun headers(phoneId: String, method: String, path: String, body: String): Map<String, String>? {
        val time = nowSeconds().toString()
        val once = nonce()
        val signature = key.sign(canonical(method, path, time, once, body).encodeToByteArray()) ?: return null
        return mapOf(
            "X-Effy-Phone" to phoneId,
            "X-Effy-Time" to time,
            "X-Effy-Nonce" to once,
            "X-Effy-Signature" to kotlin.io.encoding.Base64.encode(signature),
        )
    }

    companion object {
        fun canonical(method: String, path: String, time: String, nonce: String, body: String): String =
            listOf("effy-phone-v1", method.uppercase(), path, time, nonce, Sha256.hex(body.encodeToByteArray())).joinToString("\n")
    }
}
