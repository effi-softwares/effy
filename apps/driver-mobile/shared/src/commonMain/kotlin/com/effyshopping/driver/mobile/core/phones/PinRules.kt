package com.effyshopping.driver.mobile.core.phones

const val PIN_LENGTH = 6

/** Why a chosen PIN is refused; [wire] is the server's word for it. */
enum class PinProblem(val wire: String) { LENGTH("length"), REPEATED("repeated"), SEQUENCE("sequence"), PHONE("phone") }

/** The same rule the server applies to every PIN (`pinProblem`, shared-phones.ts). */
fun pinProblem(pin: String, contactPhone: String? = null): PinProblem? {
    if (pin.length != PIN_LENGTH || !pin.all { it in '0'..'9' }) return PinProblem.LENGTH
    val d = pin.map { it - '0' }
    if (d.all { it == d[0] }) return PinProblem.REPEATED
    val steps = d.zipWithNext { a, b -> b - a }
    if (steps.all { it == 1 } || steps.all { it == -1 }) return PinProblem.SEQUENCE
    val digits = contactPhone.orEmpty().filter { it in '0'..'9' }
    if (digits.length >= PIN_LENGTH && digits.takeLast(PIN_LENGTH) == pin) return PinProblem.PHONE
    return null
}

private fun nameWords(name: String): List<String> = name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }

private fun short(name: String): String {
    val w = nameWords(name)
    return if (w.size <= 1) w.firstOrNull().orEmpty() else "${w.first()} ${w.last().first().uppercase()}."
}

/** "Priya Sharma" → "Priya S."; the full name when another listed person shortens to the same. */
fun shortName(name: String, others: List<String> = emptyList()): String {
    val mine = short(name)
    val clash = others.any { it.trim() != name.trim() && short(it) == mine }
    return if (clash) nameWords(name).joinToString(" ") else mine
}

fun initialsOf(name: String): String {
    val w = nameWords(name)
    return when (w.size) {
        0 -> ""
        1 -> w[0].first().uppercase()
        else -> "${w.first().first()}${w.last().first()}".uppercase()
    }
}

/** The registration code in what was scanned or typed, or null. Spaces and case are forgiven; nothing else is. */
object PhoneCode {
    const val QR_PREFIX = "effy-phone:1:"
    const val LENGTH = 9
    const val ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"

    fun parse(input: String): String? {
        val code = input.removePrefix(QR_PREFIX).filterNot { it.isWhitespace() }.uppercase()
        return code.takeIf { it.length == LENGTH && it.all { c -> c in ALPHABET } }
    }

    /** What the camera may read: the QR code only, so a stray nine-character label is never taken for one. */
    fun scanned(raw: String): String? = if (raw.trim().startsWith(QR_PREFIX)) parse(raw.trim()) else null
}
