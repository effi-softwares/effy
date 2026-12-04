package com.effyshopping.customer.mobile.features.auth.domain

/**
 * Help on the email step, as pure functions: whether an address is worth sending a code to, the likely typo to offer
 * putting right, and the domains offered as the shopper types the name before the @.
 */

/** Something, @, something, a dot, then letters. Not validation - the code itself proves the address - just a sanity bar. */
fun looksLikeEmail(address: String): Boolean = EMAIL_SHAPE.matches(address.trim())

private val EMAIL_SHAPE = Regex("^[^@\\s]+@[^@\\s]+\\.[A-Za-z]{2,}$")

/** The domains offered while the shopper types before the @ - the big Australian mailboxes. */
val EMAIL_DOMAINS: List<String> = listOf("gmail.com", "outlook.com", "icloud.com", "hotmail.com", "bigpond.com", "yahoo.com")

/** The address with its domain put right when it is a known slip ("gmial.com"), or null when there is nothing to offer. */
fun emailTypoFix(address: String): String? {
    val at = address.lastIndexOf('@')
    if (at <= 0 || at == address.lastIndex) return null
    val fixed = DOMAIN_TYPOS[address.substring(at + 1).lowercase()] ?: return null
    return address.substring(0, at + 1) + fixed
}

private val DOMAIN_TYPOS: Map<String, String> = mapOf(
    "gmial.com" to "gmail.com", "gmai.com" to "gmail.com", "gmal.com" to "gmail.com", "gamil.com" to "gmail.com",
    "gmail.co" to "gmail.com", "gmail.con" to "gmail.com", "gmail.cm" to "gmail.com", "gnail.com" to "gmail.com",
    "hotmial.com" to "hotmail.com", "hotmal.com" to "hotmail.com", "hotmail.co" to "hotmail.com",
    "outlok.com" to "outlook.com", "outloo.com" to "outlook.com", "outlook.co" to "outlook.com",
    "icloud.co" to "icloud.com", "iclod.com" to "icloud.com", "icoud.com" to "icloud.com",
    "yaho.com" to "yahoo.com", "yahoo.co" to "yahoo.com",
    "bigpond.co" to "bigpond.com", "bigpnd.com" to "bigpond.com",
)
