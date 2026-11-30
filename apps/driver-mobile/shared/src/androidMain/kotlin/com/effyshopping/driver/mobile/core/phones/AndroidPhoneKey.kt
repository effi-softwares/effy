package com.effyshopping.driver.mobile.core.phones

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

private const val KEYSTORE = "AndroidKeyStore"

private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

/** [PhoneKey] in the Android Keystore: in the phone's secure chip (StrongBox) where it has one, never exportable. */
class AndroidPhoneKey : PhoneKey {
    override fun create(): ByteArray? = runCatching {
        delete()
        // StrongBox first; a phone without it makes the key in its trusted environment instead.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                return@runCatching generate(strongBox = true)
            } catch (_: StrongBoxUnavailableException) {
                delete()
            }
        }
        generate(strongBox = false)
    }.getOrNull()

    private fun generate(strongBox: Boolean): ByteArray {
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
        val pair = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE).apply { initialize(spec.build()) }.generateKeyPair()
        return pair.public.encoded // X.509 SubjectPublicKeyInfo
    }

    override fun sign(data: ByteArray): ByteArray? = runCatching {
        val key = keyStore().getKey(ALIAS, null) as? PrivateKey ?: return null
        Signature.getInstance("SHA256withECDSA").run {
            initSign(key)
            update(data)
            sign() // DER
        }
    }.getOrNull()

    override fun delete() {
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    private companion object {
        const val ALIAS = "effy.phone.key"
    }
}

/**
 * [PinVerifier]: an HMAC of the PIN under a Keystore key that never leaves the phone. What is written down is useless
 * without the phone's own chip, and the key is made for one sign-in and deleted with it.
 */
class AndroidPinVerifier(context: Context) : PinVerifier {
    private val prefs: SharedPreferences = context.getSharedPreferences("effy.phone.pin", Context.MODE_PRIVATE)

    override fun remember(pin: String) {
        runCatching {
            forget()
            val key = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, KEYSTORE).apply {
                init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN).setDigests(KeyProperties.DIGEST_SHA256).build())
            }.generateKey()
            val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
            prefs.edit().putString(SALT, encode(salt)).putString(TAG, encode(tag(key, salt, pin))).apply()
        }
    }

    override fun matches(pin: String): Boolean? = runCatching {
        val key = keyStore().getKey(ALIAS, null) as? SecretKey ?: return null
        val salt = prefs.getString(SALT, null) ?: return null
        val kept = prefs.getString(TAG, null) ?: return null
        MessageDigest.isEqual(tag(key, decode(salt), pin), decode(kept))
    }.getOrNull()

    override fun forget() {
        prefs.edit().clear().apply()
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    private fun tag(key: SecretKey, salt: ByteArray, pin: String): ByteArray =
        Mac.getInstance("HmacSHA256").run {
            init(key)
            update(salt)
            doFinal(pin.encodeToByteArray())
        }

    private fun encode(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
    private fun decode(s: String) = Base64.decode(s, Base64.NO_WRAP)

    private companion object {
        const val ALIAS = "effy.phone.pin"
        const val SALT = "salt"
        const val TAG = "tag"
    }
}
