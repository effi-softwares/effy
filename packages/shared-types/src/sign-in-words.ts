// 132 (constitution v4.7.0): the words of Google and Apple sign-in on every customer surface, and the one rule for which
// buttons an app shows. Kotlin twin: the customer app's `SignInWords.kt`, pinned to sign-in-words.fixtures.json.

export type SignInProvider = "google" | "apple";

export const SIGN_IN_WORDS = {
  continueWithGoogle: "Continue with Google",
  continueWithApple: "Continue with Apple",
  /** The provider's email isn't verified: nothing was linked or made. */
  googleUnverified: "That Google account's email isn't verified. Sign in with your email instead.",
  appleUnverified: "That Apple account's email isn't verified. Sign in with your email instead.",
  /** The provider failed or couldn't be reached. Cancelling says nothing at all. */
  googleUnavailable: "Google isn't answering right now. Continue with your email instead.",
  appleUnavailable: "Sign in with Apple didn't work. Continue with your email instead.",
} as const;

/**
 * Which sign-in buttons a surface draws. Apple's App Review Guideline 4.8: an iPhone app that offers Google must offer
 * Sign in with Apple too - so on an iPhone, Google needs Apple. A route that is off draws no button.
 */
export function offeredProviders(switches: { google: boolean; apple: boolean }, platform: "web" | "android" | "ios"): SignInProvider[] {
  const out: SignInProvider[] = [];
  if (switches.google && (platform !== "ios" || switches.apple)) out.push("google");
  if (switches.apple) out.push("apple");
  return out;
}
