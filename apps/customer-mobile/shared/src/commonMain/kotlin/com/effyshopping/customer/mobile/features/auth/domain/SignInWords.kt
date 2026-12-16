package com.effyshopping.customer.mobile.features.auth.domain

/** 132: a federated way in - Google, or Sign in with Apple. */
enum class SignInProvider { Google, Apple }

/**
 * 132 (constitution v4.7.0): the words of Google and Apple sign-in, the website's own. The Kotlin twin of
 * `packages/shared-types/src/sign-in-words.ts`, pinned to `sign-in-words.fixtures.json` (`SignInWordsTest` here,
 * `sign-in-words.test.ts` there).
 */
object SignInWords {
    const val CONTINUE_WITH_GOOGLE = "Continue with Google"
    const val CONTINUE_WITH_APPLE = "Continue with Apple"

    /** The provider's email isn't verified: nothing was linked or made. */
    const val GOOGLE_UNVERIFIED = "That Google account's email isn't verified. Sign in with your email instead."
    const val APPLE_UNVERIFIED = "That Apple account's email isn't verified. Sign in with your email instead."

    /** The provider failed or couldn't be reached. Cancelling says nothing at all. */
    const val GOOGLE_UNAVAILABLE = "Google isn't answering right now. Continue with your email instead."
    const val APPLE_UNAVAILABLE = "Sign in with Apple didn't work. Continue with your email instead."

    fun unverified(provider: SignInProvider): String =
        if (provider == SignInProvider.Google) GOOGLE_UNVERIFIED else APPLE_UNVERIFIED

    fun unavailable(provider: SignInProvider): String =
        if (provider == SignInProvider.Google) GOOGLE_UNAVAILABLE else APPLE_UNAVAILABLE
}

/**
 * Which sign-in buttons the app draws - `offeredProviders` in shared-types. Apple's App Review Guideline 4.8: an iPhone
 * app that offers Google must offer Sign in with Apple too, so on an iPhone Google needs Apple. A route that is off draws
 * no button. [platform] is `platformTag()`: `"ios"` or `"android"` (`"web"` only in the fixtures).
 */
fun offeredProviders(google: Boolean, apple: Boolean, platform: String): List<SignInProvider> = buildList {
    if (google && (platform != "ios" || apple)) add(SignInProvider.Google)
    if (apple) add(SignInProvider.Apple)
}
