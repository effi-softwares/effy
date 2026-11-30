package com.effyshopping.driver.mobile.core.phones

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** 124: the phone says, refuses, shortens, reads and signs exactly what the platform does. */
class SharedPhoneWordsTest {
    @Serializable private data class Pin(val pin: String, val phone: String? = null, val problem: String? = null)
    @Serializable private data class Name(val name: String, val others: List<String>, val short: String, val initials: String)
    @Serializable private data class Code(val input: String, val code: String? = null)
    @Serializable private data class Canonical(val method: String, val path: String, val time: String, val nonce: String, val body: String, val expected: String)
    @Serializable private data class Fixture(val words: Map<String, String>, val pins: List<Pin>, val names: List<Name>, val codes: List<Code>, val canonical: List<Canonical>)

    private val f = Json.decodeFromString(Fixture.serializer(), SHARED_PHONES_FIXTURE)

    @Test fun every_word_is_the_platforms() = assertEquals(f.words, SharedPhoneWords.WORDS)

    @Test fun every_pin_is_judged_as_the_platform_judges_it() =
        f.pins.forEach { assertEquals(it.problem, pinProblem(it.pin, it.phone)?.wire, "${it.pin} / ${it.phone}") }

    @Test fun every_name_is_shortened_the_same() = f.names.forEach {
        assertEquals(it.short, shortName(it.name, it.others))
        assertEquals(it.initials, initialsOf(it.name))
    }

    @Test fun every_code_is_read_the_same() = f.codes.forEach { assertEquals(it.code, PhoneCode.parse(it.input), it.input) }

    @Test fun the_string_a_phone_signs_is_the_one_the_platform_checks() =
        f.canonical.forEach { assertEquals(it.expected, PhoneSigner.canonical(it.method, it.path, it.time, it.nonce, it.body)) }

    @Test fun sha256_matches_the_published_vectors() {
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", Sha256.hex(ByteArray(0)))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Sha256.hex("abc".encodeToByteArray()))
        assertEquals(
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            Sha256.hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq".encodeToByteArray()),
        )
        assertEquals("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0", Sha256.hex(ByteArray(1_000_000) { 'a'.code.toByte() }))
    }

    @Test fun the_camera_takes_the_qr_code_and_no_other_nine_characters() {
        assertEquals("K7P4QX2MN", PhoneCode.scanned("effy-phone:1:K7P4QX2MN"))
        assertNull(PhoneCode.scanned("K7P4QX2MN"))
        assertNull(PhoneCode.scanned("EFY1:ABCDEF"))
    }

    @Test fun words_are_filled_and_counted() {
        assertEquals("That PIN isn't right. 1 try left.", SharedPhoneWords.triesLeft(1))
        assertEquals("That PIN isn't right. 3 tries left.", SharedPhoneWords.triesLeft(3))
        assertEquals("1 step is waiting to be sent", SharedPhoneWords.waiting(1))
        assertEquals(
            "You'll be signed out of Van 3 phone. The next driver signs in with their own PIN.",
            SharedPhoneWords.of("endShift.text", "phone" to "Van 3 phone"),
        )
    }

    @Test fun a_signature_names_the_phone_and_covers_the_request() {
        val signed = mutableListOf<ByteArray>()
        val key = object : PhoneKey {
            override fun create(): ByteArray? = null
            override fun sign(data: ByteArray): ByteArray { signed += data; return byteArrayOf(1, 2, 3) }
            override fun delete() {}
        }
        val h = PhoneSigner(key, { 1_796_025_600 }, { "n".repeat(32) }).headers("p1", "POST", "/driver/v1/phone/sign-in", "{}")!!
        assertEquals(mapOf("X-Effy-Phone" to "p1", "X-Effy-Time" to "1796025600", "X-Effy-Nonce" to "n".repeat(32), "X-Effy-Signature" to "AQID"), h)
        assertContentEquals(PhoneSigner.canonical("POST", "/driver/v1/phone/sign-in", "1796025600", "n".repeat(32), "{}").encodeToByteArray(), signed.single())
        assertNull(PhoneSigner(NoPhoneKey, { 0 }, { "n" }).headers("p1", "GET", "/", ""))
    }
}
