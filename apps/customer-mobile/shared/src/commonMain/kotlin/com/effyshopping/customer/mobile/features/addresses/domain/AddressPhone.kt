package com.effyshopping.customer.mobile.features.addresses.domain

/**
 * The phone on a delivery address is required: the driver calls it when they can't find the door or get in. The
 * twin of `packages/shared-types/src/address-phone.ts`, pinned to `address-phone.fixtures.json` by `AddressPhoneTest`
 * (the rule) and by `address-phone.test.ts` (the words). Change the TypeScript first, then copy it here.
 */
object AddressPhone {
    /** Sent by checkout when the delivery address has no phone a driver can call (422). */
    const val CODE = "phone_required"

    const val LABEL = "Phone"
    const val HINT = "Your driver calls this number if they can't find you."
    const val MISSING = "Enter a phone number so your driver can reach you."
    const val INVALID = "Enter a phone number, like 0412 345 678."
    const val NEEDED = "Add a phone number to this address so your driver can reach you."
    const val ADD = "Add phone number"
    const val SHORT = "Phone number needed"

    enum class Problem { MISSING, INVALID }

    private val SEPARATORS = Regex("[\\s\\-().]")
    private val AU_NATIONAL = Regex("^0[23478]\\d{8}$")
    private val AU_INTERNATIONAL = Regex("^\\+61[23478]\\d{8}$")
    private val OTHER_INTERNATIONAL = Regex("^\\+(?!61)[1-9]\\d{7,14}$")

    /** What is wrong with a phone, or null when it is a number a driver can call. */
    fun problem(raw: String?): Problem? {
        val text = raw.orEmpty().trim()
        if (text.isEmpty()) return Problem.MISSING
        val dialled = text.replace(SEPARATORS, "")
        if (AU_NATIONAL.matches(dialled) || AU_INTERNATIONAL.matches(dialled) || OTHER_INTERNATIONAL.matches(dialled)) return null
        return Problem.INVALID
    }

    /** True when a driver can call this number. */
    fun callable(raw: String?): Boolean = problem(raw) == null

    /** The sentence for a problem, for a form field. */
    fun words(problem: Problem): String = if (problem == Problem.MISSING) MISSING else INVALID
}
