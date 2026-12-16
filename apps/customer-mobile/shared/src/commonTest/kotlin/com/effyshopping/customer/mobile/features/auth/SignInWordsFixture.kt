package com.effyshopping.customer.mobile.features.auth

/**
 * A copy of `packages/shared-types/src/sign-in-words.fixtures.json`, embedded because `commonTest` cannot read a file
 * outside the app. Do not edit by hand: `packages/shared-types/src/sign-in-words.test.ts` reads this file and fails if
 * it differs. Change the source first, then copy it here.
 */
internal const val SIGN_IN_WORDS_FIXTURE = """
{
  "words": {
    "continueWithGoogle": "Continue with Google",
    "continueWithApple": "Continue with Apple",
    "googleUnverified": "That Google account's email isn't verified. Sign in with your email instead.",
    "appleUnverified": "That Apple account's email isn't verified. Sign in with your email instead.",
    "googleUnavailable": "Google isn't answering right now. Continue with your email instead.",
    "appleUnavailable": "Sign in with Apple didn't work. Continue with your email instead."
  },
  "offered": [
    { "google": true, "apple": false, "platform": "web", "providers": ["google"] },
    { "google": true, "apple": false, "platform": "android", "providers": ["google"] },
    { "google": true, "apple": false, "platform": "ios", "providers": [] },
    { "google": true, "apple": true, "platform": "ios", "providers": ["google", "apple"] },
    { "google": false, "apple": true, "platform": "ios", "providers": ["apple"] },
    { "google": false, "apple": false, "platform": "web", "providers": [] }
  ]
}
"""
