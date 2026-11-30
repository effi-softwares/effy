package com.effyshopping.driver.mobile.core.phones

import kotlinx.cinterop.BetaInteropApi
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.alloc
import kotlinx.cinterop.allocArray
import kotlinx.cinterop.get
import kotlinx.cinterop.memScoped
import kotlinx.cinterop.ptr
import kotlinx.cinterop.refTo
import kotlinx.cinterop.reinterpret
import kotlinx.cinterop.usePinned
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.convert
import kotlinx.cinterop.value
import platform.CoreCrypto.CCKeyDerivationPBKDF
import platform.CoreCrypto.kCCPBKDF2
import platform.CoreCrypto.kCCPRFHmacAlgSHA256
import platform.CoreCrypto.kCCSuccess
import platform.CoreFoundation.CFDataCreate
import platform.CoreFoundation.CFDataGetBytePtr
import platform.CoreFoundation.CFDataGetLength
import platform.CoreFoundation.CFDataRef
import platform.CoreFoundation.CFDictionaryCreateMutable
import platform.CoreFoundation.CFDictionarySetValue
import platform.CoreFoundation.CFMutableDictionaryRef
import platform.CoreFoundation.CFNumberCreate
import platform.CoreFoundation.CFRelease
import platform.CoreFoundation.CFStringCreateWithCString
import platform.CoreFoundation.CFTypeRef
import platform.CoreFoundation.CFTypeRefVar
import platform.CoreFoundation.kCFAllocatorDefault
import platform.CoreFoundation.kCFBooleanTrue
import platform.CoreFoundation.kCFNumberIntType
import platform.CoreFoundation.kCFStringEncodingUTF8
import platform.CoreFoundation.kCFTypeDictionaryKeyCallBacks
import platform.CoreFoundation.kCFTypeDictionaryValueCallBacks
import platform.Security.SecItemAdd
import platform.Security.SecItemCopyMatching
import platform.Security.SecItemDelete
import platform.Security.SecKeyCopyExternalRepresentation
import platform.Security.SecKeyCopyPublicKey
import platform.Security.SecKeyCreateRandomKey
import platform.Security.SecKeyCreateSignature
import platform.Security.SecKeyRef
import platform.Security.SecRandomCopyBytes
import platform.Security.errSecSuccess
import platform.Security.kSecAttrAccessible
import platform.Security.kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
import platform.Security.kSecAttrAccessibleWhenUnlockedThisDeviceOnly
import platform.Security.kSecAttrAccount
import platform.Security.kSecAttrApplicationTag
import platform.Security.kSecAttrIsPermanent
import platform.Security.kSecAttrKeySizeInBits
import platform.Security.kSecAttrKeyType
import platform.Security.kSecAttrKeyTypeECSECPrimeRandom
import platform.Security.kSecAttrService
import platform.Security.kSecAttrTokenID
import platform.Security.kSecAttrTokenIDSecureEnclave
import platform.Security.kSecClass
import platform.Security.kSecClassGenericPassword
import platform.Security.kSecClassKey
import platform.Security.kSecKeyAlgorithmECDSASignatureMessageX962SHA256
import platform.Security.kSecMatchLimit
import platform.Security.kSecMatchLimitOne
import platform.Security.kSecPrivateKeyAttrs
import platform.Security.kSecRandomDefault
import platform.Security.kSecReturnData
import platform.Security.kSecReturnRef
import platform.Security.kSecValueData

@OptIn(ExperimentalForeignApi::class)
private fun dict(): CFMutableDictionaryRef =
    CFDictionaryCreateMutable(kCFAllocatorDefault, 0, kCFTypeDictionaryKeyCallBacks.ptr, kCFTypeDictionaryValueCallBacks.ptr)!!

@OptIn(ExperimentalForeignApi::class)
private fun CFMutableDictionaryRef.put(key: CFTypeRef?, value: CFTypeRef?) = CFDictionarySetValue(this, key, value)

/** Puts a value this function made, and lets go of it: the dictionary keeps its own hold. */
@OptIn(ExperimentalForeignApi::class)
private fun CFMutableDictionaryRef.putOwned(key: CFTypeRef?, value: CFTypeRef?) {
    put(key, value)
    value?.let { CFRelease(it) }
}

@OptIn(ExperimentalForeignApi::class)
private fun cfString(s: String): CFTypeRef? = CFStringCreateWithCString(kCFAllocatorDefault, s, kCFStringEncodingUTF8)

@OptIn(ExperimentalForeignApi::class)
private fun cfData(b: ByteArray): CFDataRef? =
    if (b.isEmpty()) CFDataCreate(kCFAllocatorDefault, null, 0)
    else b.usePinned { CFDataCreate(kCFAllocatorDefault, it.addressOf(0).reinterpret(), b.size.convert()) }

@OptIn(ExperimentalForeignApi::class)
private fun bytesOf(data: CFDataRef): ByteArray {
    val n = CFDataGetLength(data).toInt()
    val p = CFDataGetBytePtr(data) ?: return ByteArray(0)
    return ByteArray(n) { p[it].toByte() }
}

/**
 * [PhoneKey] in the Secure Enclave: it never leaves the chip. The simulator has none that the app can always use, so
 * there - and only there, or on a device whose Enclave refuses - the key is kept in the Keychain for this device only.
 */
@OptIn(ExperimentalForeignApi::class, BetaInteropApi::class)
class IosPhoneKey : PhoneKey {
    override fun create(): ByteArray? {
        delete()
        val key = generate(enclave = true) ?: generate(enclave = false) ?: return null
        try {
            val public = SecKeyCopyPublicKey(key) ?: return null
            try {
                val raw = SecKeyCopyExternalRepresentation(public, null) ?: return null
                try {
                    // 0x04 || X || Y → SubjectPublicKeyInfo for P-256.
                    return (SPKI_P256 + bytesOf(raw)).takeIf { it.size == SPKI_P256.size + 65 }
                } finally {
                    CFRelease(raw)
                }
            } finally {
                CFRelease(public)
            }
        } finally {
            CFRelease(key)
        }
    }

    private fun generate(enclave: Boolean): SecKeyRef? = memScoped {
        val private = dict()
        private.put(kSecAttrIsPermanent, kCFBooleanTrue)
        private.putOwned(kSecAttrApplicationTag, cfData(TAG))
        // After the first unlock: an app opened from a notification can still say which phone it is.
        private.put(kSecAttrAccessible, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        val bits = alloc<kotlinx.cinterop.IntVar>().apply { value = 256 }
        val attrs = dict()
        attrs.put(kSecAttrKeyType, kSecAttrKeyTypeECSECPrimeRandom)
        attrs.putOwned(kSecAttrKeySizeInBits, CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType, bits.ptr))
        if (enclave) attrs.put(kSecAttrTokenID, kSecAttrTokenIDSecureEnclave)
        attrs.putOwned(kSecPrivateKeyAttrs, private)
        SecKeyCreateRandomKey(attrs, null).also { CFRelease(attrs) }
    }

    override fun sign(data: ByteArray): ByteArray? {
        val key = find() ?: return null
        try {
            val input = cfData(data) ?: return null
            try {
                val out = SecKeyCreateSignature(key, kSecKeyAlgorithmECDSASignatureMessageX962SHA256, input, null) ?: return null
                return bytesOf(out).also { CFRelease(out) } // DER
            } finally {
                CFRelease(input)
            }
        } finally {
            CFRelease(key)
        }
    }

    private fun find(): SecKeyRef? = memScoped {
        val q = dict()
        q.put(kSecClass, kSecClassKey)
        q.putOwned(kSecAttrApplicationTag, cfData(TAG))
        q.put(kSecAttrKeyType, kSecAttrKeyTypeECSECPrimeRandom)
        q.put(kSecReturnRef, kCFBooleanTrue)
        q.put(kSecMatchLimit, kSecMatchLimitOne)
        val out = alloc<CFTypeRefVar>()
        val status = SecItemCopyMatching(q, out.ptr)
        CFRelease(q)
        @Suppress("UNCHECKED_CAST")
        if (status == errSecSuccess) out.value as SecKeyRef? else null
    }

    override fun delete() {
        val q = dict()
        q.put(kSecClass, kSecClassKey)
        q.putOwned(kSecAttrApplicationTag, cfData(TAG))
        SecItemDelete(q)
        CFRelease(q)
    }

    private companion object {
        val TAG = "com.effyshopping.driver.phone.key".encodeToByteArray()

        /** The fixed DER header of a P-256 SubjectPublicKeyInfo, before its 65-byte point. */
        val SPKI_P256 = intArrayOf(
            0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
            0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
        ).map { it.toByte() }.toByteArray()
    }
}

/**
 * [PinVerifier]: a slow hash of the PIN in the Keychain, readable only while this phone is unlocked and never in a
 * backup. For one sign-in, deleted with it.
 */
@OptIn(ExperimentalForeignApi::class)
class IosPinVerifier : PinVerifier {
    override fun remember(pin: String) {
        forget()
        val salt = ByteArray(SALT)
        if (salt.usePinned { SecRandomCopyBytes(kSecRandomDefault, SALT.convert(), it.addressOf(0)) } != errSecSuccess) return
        val hash = derive(pin, salt) ?: return
        val item = query()
        item.putOwned(kSecValueData, cfData(salt + hash))
        item.put(kSecAttrAccessible, kSecAttrAccessibleWhenUnlockedThisDeviceOnly)
        SecItemAdd(item, null)
        CFRelease(item)
    }

    override fun matches(pin: String): Boolean? {
        val kept = read() ?: return null
        if (kept.size != SALT + HASH) return null
        val offered = derive(pin, kept.copyOfRange(0, SALT)) ?: return null
        // Every byte is compared, whichever is wrong.
        var diff = 0
        for (i in 0 until HASH) diff = diff or (kept[SALT + i].toInt() xor offered[i].toInt())
        return diff == 0
    }

    override fun forget() {
        val q = query()
        SecItemDelete(q)
        CFRelease(q)
    }

    private fun read(): ByteArray? = memScoped {
        val q = query()
        q.put(kSecReturnData, kCFBooleanTrue)
        q.put(kSecMatchLimit, kSecMatchLimitOne)
        val out = alloc<CFTypeRefVar>()
        val status = SecItemCopyMatching(q, out.ptr)
        CFRelease(q)
        if (status != errSecSuccess) return null
        @Suppress("UNCHECKED_CAST")
        val data = out.value as CFDataRef? ?: return null
        bytesOf(data).also { CFRelease(data) }
    }

    private fun query(): CFMutableDictionaryRef = dict().apply {
        put(kSecClass, kSecClassGenericPassword)
        putOwned(kSecAttrService, cfString("com.effyshopping.driver.phone.pin"))
        putOwned(kSecAttrAccount, cfString("pin"))
    }

    private fun derive(pin: String, salt: ByteArray): ByteArray? {
        val out = ByteArray(HASH)
        val status = salt.usePinned { s ->
            out.usePinned { o ->
                CCKeyDerivationPBKDF(
                    kCCPBKDF2, pin, pin.length.convert(), s.addressOf(0).reinterpret(), salt.size.convert(),
                    kCCPRFHmacAlgSHA256, ROUNDS.convert(), o.addressOf(0).reinterpret(), HASH.convert(),
                )
            }
        }
        return if (status == kCCSuccess) out else null
    }

    private companion object {
        const val SALT = 16
        const val HASH = 32
        const val ROUNDS = 210_000
    }
}
